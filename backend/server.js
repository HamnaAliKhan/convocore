import express from "express";
import http from "http";
import cors from "cors";
import dotenv from "dotenv";
import { Pool } from "pg";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { Server as SocketIOServer } from "socket.io";

dotenv.config();

const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET || "super-secret-convocore";

const pool = new Pool({
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USER || "postgres",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "Convocore",
});

const app = express();
const server = http.createServer(app);
// Socket.IO shares the same HTTP server so REST + realtime work together.
const io = new SocketIOServer(server, {
  cors: { origin: "*", methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"], allowedHeaders: ["Content-Type", "Authorization"], credentials: true },
  // Faster presence updates
  pingInterval: 15000,
  pingTimeout: 5000,
});

app.use(cors({ origin: true, methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"], allowedHeaders: ["Content-Type", "Authorization"], credentials: true }));
app.options("*", cors({ origin: true, methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"], allowedHeaders: ["Content-Type", "Authorization"], credentials: true }));
app.use(express.json());

async function ensureRuntimeColumns() {
  // Runtime-safe migrations:
  // This keeps local/prod DBs compatible even if schema.sql was not rerun.
  await pool.query("ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS message_permission TEXT NOT NULL DEFAULT 'everyone'");
  await pool.query("ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS member_management TEXT NOT NULL DEFAULT 'admins_only'");
  await pool.query("ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false");
  await pool.query("ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT false");
  await pool.query("ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL");
  await pool.query("ALTER TABLE public.chat_participants ADD COLUMN IF NOT EXISTS left_at TIMESTAMPTZ");
  // Enforce unique phone numbers while still allowing empty '' for legacy rows.
  // Partial unique index: only applies when phone is not empty.
  await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_phone_unique ON public.profiles(phone) WHERE phone <> ''");
}

async function runDemoBadQueries() {
  const results = [];

  async function attempt(label, sql, params = []) {
    try {
      await pool.query(sql, params);
      results.push({ label, ok: true });
    } catch (err) {
      results.push({
        label,
        ok: false,
        error: {
          message: err?.message || String(err),
          code: err?.code,
          detail: err?.detail,
          constraint: err?.constraint,
        },
      });
    }
  }

  // 1) FK violation: message references missing chat/user
  await attempt(
    "fk_violation_insert_message_orphan",
    "INSERT INTO public.messages (chat_id, sender_id, text) VALUES ($1,$2,$3)",
    ["00000000-0000-0000-0000-000000000000", "11111111-1111-1111-1111-111111111111", "This should fail"]
  );

  // 2) UNIQUE violation: duplicate username in profiles
  await attempt(
    "unique_violation_profiles_username_first",
    "INSERT INTO public.profiles (username, email, phone, password_hash) VALUES ($1,$2,$3,$4)",
    ["demo_dup_user", "dup1@example.com", "03000000000", "hash"]
  );
  await attempt(
    "unique_violation_profiles_username_second",
    "INSERT INTO public.profiles (username, email, phone, password_hash) VALUES ($1,$2,$3,$4)",
    ["demo_dup_user", "dup2@example.com", "03000000000", "hash"]
  );

  // 3) CHECK violation: invalid chat type
  await attempt("check_violation_chat_type", "INSERT INTO public.chats (type, name) VALUES ($1,$2)", ["grp", "Bad Type Chat"]);

  // 4) CHECK violation: invalid message status (needs valid FK chat/user)
  // Create a minimal valid user + chat for this specific check.
  let okUserId = null;
  let okChatId = null;
  try {
    const u = await pool.query(
      "INSERT INTO public.profiles (username, email, phone, password_hash) VALUES ($1,$2,$3,$4) ON CONFLICT (username) DO UPDATE SET email = EXCLUDED.email RETURNING id",
      ["demo_status_user", "status@example.com", "03001112222", "hash"]
    );
    okUserId = u.rows[0]?.id;
    const c = await pool.query("INSERT INTO public.chats (type, created_by) VALUES ('individual', $1) RETURNING id", [okUserId]);
    okChatId = c.rows[0]?.id;
  } catch {
    // ignore
  }
  if (okUserId && okChatId) {
    await attempt(
      "check_violation_message_status",
      "INSERT INTO public.messages (chat_id, sender_id, text, status) VALUES ($1,$2,$3,$4)",
      [okChatId, okUserId, "Bad status", "DONE"]
    );
  } else {
    results.push({ label: "check_violation_message_status", ok: false, error: { message: "Could not create temp FK rows for status check" } });
  }

  return results;
}

function createToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: "7d" });
}

function authMiddleware(req, res, next) {
  // All protected APIs expect "Authorization: Bearer <jwt>".
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return res.status(401).json({ error: "Not authenticated" });
  const token = authHeader.replace("Bearer ", "");
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    next();
  } catch (err) {
    return res.status(401).json({ error: "Invalid token" });
  }
}

async function getProfileById(id) {
  const { rows } = await pool.query(
    "SELECT id, username, email, phone, avatar_url, about, is_online, last_seen_at, created_at, current_plan FROM public.profiles WHERE id = $1",
    [id]
  );
  return rows[0];
}

async function getGroupCreationUsageForCurrentMonth(userId) {
  const { rows } = await pool.query(
    `
    SELECT
      p.current_plan,
      COALESCE(sp.max_group_limit, 3) AS max_group_limit,
      (
        SELECT COUNT(*)
        FROM public.chats ch
        WHERE ch.type = 'group'
          AND ch.created_by = p.id
          AND date_trunc('month', ch.created_at) = date_trunc('month', now())
      )::int AS groups_created_this_month
    FROM public.profiles p
    LEFT JOIN public.subscription_plans sp ON sp.plan_name = p.current_plan
    WHERE p.id = $1
    `,
    [userId]
  );
  return rows[0] || null;
}

async function enforceGroupCreationLimit(userId) {
  const usage = await getGroupCreationUsageForCurrentMonth(userId);
  if (!usage) {
    throw new Error("Profile not found");
  }
  if (Number(usage.groups_created_this_month) >= Number(usage.max_group_limit)) {
    const err = new Error(
      `Monthly group creation limit reached for plan ${usage.current_plan || "Free"} (${usage.max_group_limit}/month).`
    );
    err.statusCode = 403;
    throw err;
  }
}

async function getMessageWithReactions(messageId) {
  const { rows } = await pool.query(
    `
    SELECT m.*, COALESCE(
      json_agg(json_build_object('id', r.id, 'user_id', r.user_id, 'emoji', r.emoji))
      FILTER (WHERE r.id IS NOT NULL),
      '[]'
    ) AS message_reactions
    FROM public.messages m
    LEFT JOIN public.message_reactions r ON r.message_id = m.id
    WHERE m.id = $1
    GROUP BY m.id
    `,
    [messageId]
  );
  return rows[0];
}

app.post("/api/auth/signup", async (req, res) => {
  const { username, email, password, phone } = req.body;
  if (!username || !email || !password) return res.status(400).json({ error: "username, email and password are required" });
  try {
    // Normalize once so DB uniqueness checks and saved values are consistent.
    const normalizedPhone = String(phone || "").trim();

    if (normalizedPhone) {
      const existingByPhone = await pool.query("SELECT id FROM public.profiles WHERE phone = $1", [normalizedPhone]);
      if (existingByPhone.rows.length > 0) return res.status(409).json({ error: "Phone number already exists" });
    }

    const existing = await pool.query("SELECT id FROM public.profiles WHERE email = $1 OR username = $2", [email, username]);
    if (existing.rows.length > 0) return res.status(409).json({ error: "Email or username already exists" });
    // Never store plain passwords; bcrypt hash is what goes to DB.
    const passHash = await bcrypt.hash(password, 12);
    const r = await pool.query(
      `INSERT INTO public.profiles (username, email, phone, password_hash, avatar_url, about, is_online, last_seen_at)
       VALUES ($1,$2,$3,$4,'', 'Hey there! I''m using ConvoCore', true, now())
       RETURNING id, username, email, phone, avatar_url, about, is_online, last_seen_at, created_at`,
      [username, email, normalizedPhone, passHash]
    );
    const user = r.rows[0];
    const token = createToken({ id: user.id });
    io.emit("user:online", { id: user.id, is_online: true });
    io.to(`user:${user.id}`).emit("user:updated", user);
    return res.json({ user, token });
  } catch (err) {
    console.error(err);
    // Unique violation (Postgres): 23505
    if (err?.code === "23505") {
      if (String(err?.constraint || "").includes("idx_profiles_phone_unique")) {
        return res.status(409).json({ error: "Phone number already exists" });
      }
      if (String(err?.constraint || "").includes("profiles_email_key") || String(err?.constraint || "").includes("idx_profiles_email_unique")) {
        return res.status(409).json({ error: "Email already exists" });
      }
      if (String(err?.constraint || "").includes("profiles_username_key")) {
        return res.status(409).json({ error: "Username already exists" });
      }
      return res.status(409).json({ error: "Account already exists" });
    }
    return res.status(500).json({ error: "Signup failed" });
  }
});

app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: "email and password required" });
  try {
    const { rows } = await pool.query("SELECT * FROM public.profiles WHERE email = $1", [email]);
    if (rows.length === 0) return res.status(400).json({ error: "Invalid credentials" });
    const user = rows[0];
    // Compare plain password with stored hash.
    const valid = await bcrypt.compare(password, user.password_hash || "");
    if (!valid) return res.status(400).json({ error: "Invalid credentials" });
    await pool.query("UPDATE public.profiles SET is_online = true, last_seen_at = now() WHERE id = $1", [user.id]);
    const profile = await getProfileById(user.id);
    const token = createToken({ id: user.id });
    // Broadcast presence so other users can update their UI immediately.
    io.emit("user:online", { id: user.id, is_online: true });
    res.json({ user: profile, token });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Login failed" });
  }
});

app.get("/api/auth/me", authMiddleware, async (req, res) => {
  const userId = req.user.id;
  try {
    const user = await getProfileById(userId);
    if (!user) return res.status(404).json({ error: "Not found" });
    res.json({ user });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed" });
  }
});

app.post("/api/auth/delete", authMiddleware, async (req, res) => {
  const userId = req.user.id;
  try {
    await pool.query("DELETE FROM public.chat_participants WHERE user_id = $1", [userId]);
    await pool.query("DELETE FROM public.contacts WHERE user_id = $1 OR contact_user_id = $1", [userId]);
    await pool.query("DELETE FROM public.messages WHERE sender_id = $1", [userId]);
    await pool.query("DELETE FROM public.profiles WHERE id = $1", [userId]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed delete account" });
  }
});

app.post("/api/auth/logout", authMiddleware, async (req, res) => {
  const userId = req.user.id;
  try {
    await pool.query("UPDATE public.profiles SET is_online = false, last_seen_at = now() WHERE id = $1", [userId]);
    io.emit("user:offline", { id: userId });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Logout failed" });
  }
});

app.get("/api/subscription/plans", authMiddleware, async (req, res) => {
  const userId = req.user.id;
  try {
    const usage = await getGroupCreationUsageForCurrentMonth(userId);
    const { rows: plans } = await pool.query(
      "SELECT plan_name, monthly_price, max_group_limit FROM public.subscription_plans ORDER BY monthly_price ASC"
    );
    res.json({
      currentPlan: usage?.current_plan || "Free",
      monthlyGroupsCreated: usage?.groups_created_this_month || 0,
      maxMonthlyGroups: usage?.max_group_limit || 3,
      plans,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to load subscription plans" });
  }
});

app.post("/api/subscription/upgrade", authMiddleware, async (req, res) => {
  const userId = req.user.id;
  const { plan_name } = req.body;
  if (!plan_name) return res.status(400).json({ error: "plan_name is required" });
  try {
    const { rows: existingPlan } = await pool.query(
      "SELECT plan_name FROM public.subscription_plans WHERE plan_name = $1",
      [plan_name]
    );
    if (!existingPlan[0]) return res.status(404).json({ error: "Plan not found" });
    await pool.query("UPDATE public.profiles SET current_plan = $1 WHERE id = $2", [plan_name, userId]);
    const profile = await getProfileById(userId);
    io.to(`user:${userId}`).emit("profile:updated", profile);
    const usage = await getGroupCreationUsageForCurrentMonth(userId);
    res.json({
      ok: true,
      currentPlan: usage?.current_plan || plan_name,
      monthlyGroupsCreated: usage?.groups_created_this_month || 0,
      maxMonthlyGroups: usage?.max_group_limit || 3,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to update subscription" });
  }
});

app.get("/api/dashboard", authMiddleware, async (req, res) => {
  const userId = req.user.id;
  try {
    const profile = await getProfileById(userId);
    const { rows: contacts } = await pool.query("SELECT * FROM public.contacts WHERE user_id = $1", [userId]);
    const { rows: myParts } = await pool.query("SELECT chat_id FROM public.chat_participants WHERE user_id = $1", [userId]);
    const chatIds = myParts.map((r) => r.chat_id);

    let chats = [];
    let users = [];
    if (chatIds.length > 0) {
      // Dashboard is denormalized for frontend convenience:
      // chat info + participant info + last message preview in one response.
      const { rows: chatsRows } = await pool.query("SELECT * FROM public.chats WHERE id = ANY($1::uuid[])", [chatIds]);
      const { rows: partsRows } = await pool.query("SELECT * FROM public.chat_participants WHERE chat_id = ANY($1::uuid[])", [chatIds]);
      const participantIds = [...new Set(partsRows.map((p) => p.user_id))];
      const { rows: profilesRows } = await pool.query("SELECT id, username, email, phone, avatar_url, about, is_online, last_seen_at, created_at FROM public.profiles WHERE id = ANY($1::uuid[])", [participantIds]);
      users = profilesRows;

      const lastMessages = await pool.query(`
        SELECT m.*, COALESCE(json_agg(json_build_object('id', r.id, 'user_id', r.user_id, 'emoji', r.emoji)) FILTER (WHERE r.id IS NOT NULL), '[]') AS reactions
        FROM public.messages m
        LEFT JOIN public.message_reactions r ON r.message_id = m.id
        WHERE m.chat_id = ANY($1::uuid[]) AND m.is_deleted_for_everyone = false
        GROUP BY m.id
        ORDER BY m.created_at DESC
      `, [chatIds]);
      const lastByChat = {};
      for (const row of lastMessages.rows) {
        if (!lastByChat[row.chat_id]) lastByChat[row.chat_id] = row;
      }

      chats = chatsRows.map((c) => {
        const chatParts = partsRows.filter((p) => p.chat_id === c.id);
        const myPart = chatParts.find((p) => p.user_id === userId);
        return {
          ...c,
          participants: chatParts.map((p) => p.user_id),
          pinnedBy: myPart?.is_pinned ? [userId] : [],
          blockedBy: myPart?.is_blocked ? [userId] : [],
          archived: myPart?.is_archived || false,
          unreadCount: myPart?.unread_count || 0,
          lastMessage: lastByChat[c.id] || null,
          groupAdmin: chatParts.find((p) => p.role === "admin")?.user_id || null,
          aliases: {},
        };
      });
    }

    return res.json({ profile, contacts, chats, users });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Dashboard failed" });
  }
});

app.get("/api/chats/:chatId/messages", authMiddleware, async (req, res) => {
  const { chatId } = req.params;
  try {
    const { rows } = await pool.query(`
      SELECT m.*, COALESCE(json_agg(json_build_object('id', r.id, 'user_id', r.user_id, 'emoji', r.emoji)) FILTER (WHERE r.id IS NOT NULL), '[]') AS message_reactions
      FROM public.messages m
      LEFT JOIN public.message_reactions r ON r.message_id = m.id
      WHERE m.chat_id = $1 AND m.is_deleted_for_everyone = false
      GROUP BY m.id
      ORDER BY m.created_at ASC
    `, [chatId]);
    res.json({ messages: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to load messages" });
  }
});

app.post("/api/chats/:chatId/messages", authMiddleware, async (req, res) => {
  const { chatId } = req.params;
  const senderId = req.user.id;
  const { text, reply_to_id } = req.body;
  if (!text) return res.status(400).json({ error: "Message text required" });
  try {
    const { rows } = await pool.query(`
      INSERT INTO public.messages (chat_id, sender_id, text, reply_to_id, status)
      VALUES ($1,$2,$3,$4,'sent')
      RETURNING *
    `, [chatId, senderId, text, reply_to_id || null]);
    const message = rows[0];

    const enriched = {
      ...message,
      message_reactions: [],
    };
    io.to(`chat:${chatId}`).emit("message:new", enriched);
    io.to(`user:${senderId}`).emit("message:sent", enriched);

    res.json({ message: enriched });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to send message" });
  }
});

app.patch("/api/messages/:messageId", authMiddleware, async (req, res) => {
  const { messageId } = req.params;
  const userId = req.user.id;
  const updates = req.body;
  const allowed = ["text", "is_edited", "is_deleted_for_everyone", "status", "is_starred", "is_forwarded"];
  const setClauses = [];
  const values = [];
  Object.entries(updates).forEach(([k, v], idx) => {
    if (allowed.includes(k)) {
      setClauses.push(`${k} = $${idx + 1}`);
      values.push(v);
    }
  });
  if (setClauses.length === 0) return res.status(400).json({ error: "No valid fields to update" });
  try {
    const fetchMessage = await pool.query("SELECT chat_id, sender_id FROM public.messages WHERE id = $1", [messageId]);
    if (fetchMessage.rows.length === 0) return res.status(404).json({ error: "Message not found" });
    const message = fetchMessage.rows[0];
    if (message.sender_id !== userId) return res.status(403).json({ error: "Not authorized" });

    const q = `UPDATE public.messages SET ${setClauses.join(", ")}, updated_at = now() WHERE id = $${values.length + 1} RETURNING *`;
    const { rows } = await pool.query(q, [...values, messageId]);
    const updated = rows[0];
    const enriched = await getMessageWithReactions(updated.id);
    io.to(`chat:${message.chat_id}`).emit("message:updated", enriched || updated);
    res.json({ message: enriched || updated });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to update message" });
  }
});

app.post("/api/messages/:messageId/delete-for-me", authMiddleware, async (req, res) => {
  const { messageId } = req.params;
  const userId = req.user.id;
  try {
    await pool.query(`INSERT INTO public.message_deletions (message_id, user_id) VALUES ($1,$2) ON CONFLICT (message_id,user_id) DO NOTHING`, [messageId, userId]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to delete message for me" });
  }
});

app.post("/api/contacts", authMiddleware, async (req, res) => {
  const userId = req.user.id;
  const { username, phone, contact_user_id, alias } = req.body;
  try {
    let contactUserId = contact_user_id;
    if (!contactUserId) {
      if (!username && !phone) return res.status(400).json({ error: "username or phone required" });
      const where = username ? "username=$1" : "phone=$1";
      const val = username || phone;
      const { rows } = await pool.query(`SELECT id FROM public.profiles WHERE ${where}`, [val]);
      if (!rows[0]) return res.status(404).json({ error: "User not found" });
      contactUserId = rows[0].id;
    }
    if (contactUserId === userId) return res.status(400).json({ error: "Can not add self" });

    let finalAlias = String(alias || "").trim();
    if (!finalAlias) {
      const { rows: cp } = await pool.query("SELECT username FROM public.profiles WHERE id = $1", [contactUserId]);
      finalAlias = cp[0]?.username || null;
    }
    await pool.query(
      "INSERT INTO public.contacts (user_id, contact_user_id, alias) VALUES ($1,$2,$3) ON CONFLICT (user_id, contact_user_id) DO UPDATE SET alias = COALESCE(EXCLUDED.alias, public.contacts.alias)",
      [userId, contactUserId, finalAlias]
    );

    const { rows: existingChat } = await pool.query(`SELECT c.id FROM public.chats c JOIN public.chat_participants p ON c.id = p.chat_id WHERE c.type='individual' AND p.user_id = $1 AND c.id IN (SELECT chat_id FROM public.chat_participants WHERE user_id = $2)`, [userId, contactUserId]);
    let chatId;
    if (existingChat.length > 0) {
      chatId = existingChat[0].id;
    } else {
      const { rows: chatRows } = await pool.query("INSERT INTO public.chats (type, created_by) VALUES ('individual', $1) RETURNING *", [userId]);
      chatId = chatRows[0].id;
      await pool.query("INSERT INTO public.chat_participants (chat_id, user_id) VALUES ($1,$2),($1,$3)", [chatId, userId, contactUserId]);
    }

    const contact = (await pool.query("SELECT * FROM public.contacts WHERE user_id=$1 AND contact_user_id=$2", [userId, contactUserId])).rows[0];
    io.to(`user:${userId}`).emit("contact:added", contact);
    io.to(`user:${contactUserId}`).emit("contact:added", contact);
    res.json({ contact, chatId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to add contact" });
  }
});

app.delete("/api/contacts/:contactUserId", authMiddleware, async (req, res) => {
  const userId = req.user.id;
  const contactUserId = req.params.contactUserId;
  try {
    await pool.query("DELETE FROM public.contacts WHERE user_id=$1 AND contact_user_id=$2", [userId, contactUserId]);
    io.to(`user:${userId}`).emit("contact:removed", { contactUserId });
    io.to(`user:${contactUserId}`).emit("contact:removed", { contactUserId: userId });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to delete contact" });
  }
});

app.post("/api/chats", authMiddleware, async (req, res) => {
  const userId = req.user.id;
  const { type, name, description, memberIds } = req.body;
  if (!type || (type !== "individual" && type !== "group")) return res.status(400).json({ error: "Type required" });
  try {
    if (type === "group") {
      await enforceGroupCreationLimit(userId);
    }
    const { rows } = await pool.query("INSERT INTO public.chats (type, name, description, created_by) VALUES ($1,$2,$3,$4) RETURNING *", [type, name || null, description || null, userId]);
    const chat = rows[0];
    const participantIds = type === "group" ? [userId, ...(memberIds || [])] : [userId];
    const values = participantIds.map((id) => `('${chat.id}','${id}', '${id===userId?'admin':'member'}', false, false, false, 0)`).join(",");
    await pool.query(`INSERT INTO public.chat_participants (chat_id,user_id,role,is_pinned,is_archived,is_blocked,unread_count) VALUES ${values}`);
    io.to(`chat:${chat.id}`).emit("chat:created", chat);
    res.json({ chat });
  } catch (err) {
    console.error(err);
    res.status(err.statusCode || 500).json({ error: err.message || "Failed to create chat" });
  }
});

app.put("/api/chats/:chatId", authMiddleware, async (req, res) => {
  const chatId = req.params.chatId;
  const { name, description } = req.body;
  try {
    const { rows } = await pool.query("UPDATE public.chats SET name=$1, description=$2 WHERE id=$3 RETURNING *", [name || null, description || null, chatId]);
    const chat = rows[0];
    io.to(`chat:${chatId}`).emit("chat:updated", chat);
    res.json({ chat });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to update chat" });
  }
});

app.post("/api/chat-participants", authMiddleware, async (req, res) => {
  const { chatId, userId } = req.body;
  if (!chatId || !userId) return res.status(400).json({ error: "chatId and userId required" });
  try {
    await pool.query("INSERT INTO public.chat_participants (chat_id, user_id, role) VALUES ($1,$2,'member') ON CONFLICT(chat_id,user_id) DO NOTHING", [chatId, userId]);
    io.to(`chat:${chatId}`).emit("participant:added", { chatId, userId });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed add member" });
  }
});

app.post("/api/chat-participants/leave", authMiddleware, async (req, res) => {
  const userId = req.user.id;
  const { chatId } = req.body;
  if (!chatId) return res.status(400).json({ error: "chatId required" });
  try {
    await pool.query("DELETE FROM public.chat_participants WHERE chat_id=$1 AND user_id=$2", [chatId, userId]);
    io.to(`chat:${chatId}`).emit("participant:left", { chatId, userId });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed leave chat" });
  }
});

app.post("/api/profile", authMiddleware, async (req, res) => {
  const userId = req.user.id;
  const updates = req.body;
  const fields = [];
  const values = [];
  let i = 1;
  if (updates.username) { fields.push(`username=$${i++}`); values.push(updates.username); }
  if (updates.phone) { fields.push(`phone=$${i++}`); values.push(updates.phone); }
  if (updates.avatar_url) { fields.push(`avatar_url=$${i++}`); values.push(updates.avatar_url); }
  if (updates.about) { fields.push(`about=$${i++}`); values.push(updates.about); }
  if (fields.length === 0) return res.status(400).json({ error: "No valid profile fields" });
  try {
    const { rows } = await pool.query(`UPDATE public.profiles SET ${fields.join(",")} WHERE id = $${i} RETURNING id, username, email, phone, avatar_url, about, is_online, last_seen_at, created_at`, [...values, userId]);
    const profile = rows[0];
    io.to(`user:${userId}`).emit("profile:updated", profile);
    res.json({ profile });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed update profile" });
  }
});

app.get("/api/raw/:table", authMiddleware, async (req, res) => {
  // A generic table endpoint used by the lightweight "supabase-like" frontend client.
  // It supports select/filter/order/limit and special joins for UX-friendly results.
  const table = req.params.table;
  const select = req.query.select || "*";
  const limit = req.query.limit;
  const order = req.query.order;
  const baseAliasByTable = {
    contacts: "c",
    chat_participants: "cp",
    messages: "m",
    message_reactions: "mr",
    message_deletions: "md",
    chats: "c",
  };
  const baseAlias = baseAliasByTable[table] || null;
  const withAlias = (field) => (baseAlias ? `${baseAlias}.${field}` : field);

  let sql = "";
  if (table === "messages" && String(select).includes("message_reactions")) {
    sql = `SELECT m.*, COALESCE(json_agg(json_build_object('id', r.id, 'user_id', r.user_id, 'emoji', r.emoji)) FILTER (WHERE r.id IS NOT NULL), '[]') AS message_reactions FROM public.messages m LEFT JOIN public.message_reactions r ON r.message_id = m.id`;
  } else if (table === "contacts") {
    sql = `
      SELECT c.*,
             u.username AS user_name,
             cu.username AS contact_name
      FROM public.contacts c
      LEFT JOIN public.profiles u ON u.id = c.user_id
      LEFT JOIN public.profiles cu ON cu.id = c.contact_user_id
    `;
  } else if (table === "chat_participants") {
    sql = `
      SELECT cp.*,
             p.username AS user_name,
             ch.name AS chat_name
      FROM public.chat_participants cp
      LEFT JOIN public.profiles p ON p.id = cp.user_id
      LEFT JOIN public.chats ch ON ch.id = cp.chat_id
    `;
  } else if (table === "messages") {
    sql = `
      SELECT m.*,
             p.username AS sender_name,
             ch.name AS chat_name
      FROM public.messages m
      LEFT JOIN public.profiles p ON p.id = m.sender_id
      LEFT JOIN public.chats ch ON ch.id = m.chat_id
    `;
  } else if (table === "message_reactions") {
    sql = `
      SELECT mr.*,
             p.username AS user_name,
             m.chat_id,
             m.text AS message_text
      FROM public.message_reactions mr
      LEFT JOIN public.profiles p ON p.id = mr.user_id
      LEFT JOIN public.messages m ON m.id = mr.message_id
    `;
  } else if (table === "message_deletions") {
    sql = `
      SELECT md.*,
             p.username AS user_name,
             m.chat_id,
             m.text AS message_text
      FROM public.message_deletions md
      LEFT JOIN public.profiles p ON p.id = md.user_id
      LEFT JOIN public.messages m ON m.id = md.message_id
    `;
  } else if (table === "chats") {
    sql = `
      SELECT c.*,
             p.username AS created_by_name
      FROM public.chats c
      LEFT JOIN public.profiles p ON p.id = c.created_by
    `;
  } else {
    sql = `SELECT ${select} FROM public.${table}`;
  }

  const conditions = [];
  const values = [];
  let idx = 1;
  const eqs = [].concat(req.query.eq || []);
  const ins = [].concat(req.query.in || []);
  const ilikes = [].concat(req.query.ilike || []);

  eqs.forEach((e) => {
    const [field, value] = String(e).split(":");
    conditions.push(`${withAlias(field)} = $${idx++}`);
    values.push(value);
  });

  ins.forEach((e) => {
    const [field, raw] = String(e).split(":");
    const list = raw.split(",").map((v) => v.trim());
    conditions.push(`${withAlias(field)} = ANY($${idx++}::uuid[])`);
    values.push(list);
  });

  ilikes.forEach((e) => {
    const [field, val] = String(e).split(":");
    const pattern = val.includes("%") ? val : `%${val}%`;
    conditions.push(`${withAlias(field)} ILIKE $${idx++}`);
    values.push(pattern);
  });

  if (conditions.length) sql += ` WHERE ${conditions.join(" AND ")}`;
  if (table === "messages" && String(select).includes("message_reactions")) sql += " GROUP BY m.id";
  if (order) {
    const [field, dir] = String(order).split(".");
    sql += ` ORDER BY ${field} ${dir === "desc" ? "DESC" : "ASC"}`;
  }
  if (limit) sql += ` LIMIT ${Number(limit)}`;

  try {
    const { rows } = await pool.query(sql, values);
    res.json({ data: rows });
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: "Raw query failed" });
  }
});

app.post("/api/raw/:table", authMiddleware, async (req, res) => {
  const table = req.params.table;
  const payload = req.body;
  const rawRows = Array.isArray(payload) ? payload : [payload];
  const rows = rawRows.map((row) => ({ ...(row || {}) }));
  if (rows.length === 0) return res.json({ data: [] });
  if (rows[0] === null || typeof rows[0] !== "object") return res.status(400).json({ error: "Invalid payload" });

  const cols = Object.keys(rows[0]);
  if (cols.length === 0) return res.status(400).json({ error: "No columns to insert" });
  const placeholders = rows
    .map((_, rowIndex) => {
      const offset = rowIndex * cols.length;
      return `(${cols.map((_, ci) => `$${offset + ci + 1}`).join(",")})`;
    })
    .join(",");
  const vals = rows.flatMap((row) => cols.map((c) => row[c]));
  try {
    if (table === "messages") {
      for (const m of rows) {
        const { rows: chatRows } = await pool.query("SELECT id, type, is_deleted, message_permission FROM public.chats WHERE id = $1", [m.chat_id]);
        const chat = chatRows[0];
        if (!chat) return res.status(404).json({ error: "Chat not found" });
        if (chat.is_deleted) return res.status(403).json({ error: "Group was deleted by admin" });
        const actorId = req.user.id;
        const { rows: partRows } = await pool.query("SELECT role, left_at FROM public.chat_participants WHERE chat_id = $1 AND user_id = $2", [m.chat_id, actorId]);
        if (!partRows[0]) return res.status(403).json({ error: "Not a participant" });
        if (partRows[0].left_at) return res.status(403).json({ error: "You left this group" });
        if (chat.type === "group" && chat.message_permission === "admins_only" && partRows[0].role !== "admin") {
          return res.status(403).json({ error: "Only admins can send messages in this group" });
        }
      }
    }

    if (table === "chats") {
      const actorId = req.user.id;
      for (const row of rows) {
        if (row.type === "group") {
          row.created_by = row.created_by || actorId;
          await enforceGroupCreationLimit(actorId);
        }
      }
    }

    if (table === "contacts") {
      // Keep alias meaningful in DB: if alias is missing, default to contact's username.
      for (const row of rows) {
        const contactUserId = row.contact_user_id;
        const aliasText = String(row.alias || "").trim();
        if (!contactUserId) continue;
        if (!aliasText) {
          const { rows: profileRows } = await pool.query("SELECT username FROM public.profiles WHERE id = $1", [contactUserId]);
          row.alias = profileRows[0]?.username || null;
        } else {
          row.alias = aliasText;
        }
      }
    }

    if (table === "chat_participants") {
      const actorId = req.user.id;
      // Allow group creation bootstrap: first insert can include actor as admin.
      // Otherwise enforce "only admin can add members".
      const chatIds = [...new Set(rows.map((r) => r.chat_id).filter(Boolean))];
      for (const chatId of chatIds) {
        const { rows: chatRows } = await pool.query("SELECT type FROM public.chats WHERE id = $1", [chatId]);
        if (chatRows[0]?.type !== "group") continue;

        const isBootstrapInsert = rows.some(
          (r) => r.chat_id === chatId && r.user_id === actorId && String(r.role || "").toLowerCase() === "admin"
        );
        if (isBootstrapInsert) continue;

        const { rows: roleRows } = await pool.query(
          "SELECT role FROM public.chat_participants WHERE chat_id = $1 AND user_id = $2",
          [chatId, actorId]
        );
        if (!roleRows[0] || roleRows[0].role !== "admin") {
          return res.status(403).json({ error: "Only admin can add members" });
        }
      }
    }

    // Generic insert entry point. Extra rule checks above protect critical tables.
    const query = `INSERT INTO public.${table} (${cols.join(",")}) VALUES ${placeholders} RETURNING *`;
    const result = await pool.query(query, vals);
    const inserted = result.rows || [];

    // Emit socket events for important realtime tables.
    // This is needed because the frontend uses /api/raw/:table for inserts.
    if (table === "chat_participants") {
      const userIds = [...new Set(inserted.map((r) => r.user_id))];
      // Tell clients to reload their chat list.
      for (const uid of userIds) {
        io.to(`user:${uid}`).emit("participant:changed", { chatId: null });
      }
    }

    if (table === "messages") {
      for (const m of inserted) {
        const chatId = m.chat_id;
        const senderId = m.sender_id;

        // Send realtime message event to all sockets joined for this chat.
        io.to(`chat:${chatId}`).emit("message:new", { ...m, message_reactions: [] });
      }
    }

    if (table === "message_reactions") {
      // Prevent reactions in deleted/left chats (WhatsApp-like).
      for (const r of rows) {
        const actorId = req.user.id;
        const { rows: msgRows } = await pool.query("SELECT chat_id FROM public.messages WHERE id = $1", [r.message_id]);
        const chatId = msgRows[0]?.chat_id;
        if (!chatId) return res.status(404).json({ error: "Message not found" });
        const { rows: chatRows } = await pool.query("SELECT type, is_deleted FROM public.chats WHERE id = $1", [chatId]);
        const chat = chatRows[0];
        if (chat?.type === "group" && chat.is_deleted) return res.status(403).json({ error: "Group was deleted by admin" });
        const { rows: partRows } = await pool.query("SELECT left_at FROM public.chat_participants WHERE chat_id = $1 AND user_id = $2", [chatId, actorId]);
        if (!partRows[0]) return res.status(403).json({ error: "Not a participant" });
        if (partRows[0].left_at) return res.status(403).json({ error: "You left this group" });
      }
      // After a reaction change, broadcast an updated message (with aggregated reactions)
      // so other clients see it instantly without reopening the chat.
      const messageIds = [...new Set(inserted.map((r) => r.message_id).filter(Boolean))];
      for (const messageId of messageIds) {
        const enriched = await getMessageWithReactions(messageId);
        if (enriched?.chat_id) io.to(`chat:${enriched.chat_id}`).emit("message:updated", enriched);
      }
    }

    res.json({ data: inserted });
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: "Insert failed" });
  }
});

app.post("/api/raw/:table/upsert", authMiddleware, async (req, res) => {
  const table = req.params.table;
  const payload = req.body;
  const onConflict = req.query.onConflict;
  if (!onConflict) return res.status(400).json({ error: "onConflict is required for upsert" });

  const rows = Array.isArray(payload) ? payload : [payload];
  if (rows.length === 0) return res.json({ data: [] });

  try {
    const firstCols = Object.keys(rows[0]);
    const colsList = firstCols.join(",");
    const updateAssignments = firstCols.map((c) => `${c} = EXCLUDED.${c}`).join(",");

    const valuePlaceholders = rows.map((row, rowIndex) => {
      const idxOffset = rowIndex * firstCols.length;
      return `(${firstCols.map((_, ci) => `$${idxOffset + ci + 1}`).join(",")})`;
    }).join(",");

    const values = rows.flatMap((row) => firstCols.map((c) => row[c]));
    const query = `INSERT INTO public.${table} (${colsList}) VALUES ${valuePlaceholders} ON CONFLICT (${onConflict}) DO UPDATE SET ${updateAssignments} RETURNING *`;
    const result = await pool.query(query, values);
    res.json({ data: result.rows });
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: "Upsert failed" });
  }
});

app.patch("/api/raw/:table", authMiddleware, async (req, res) => {
  const table = req.params.table;
  const payload = req.body;
  const set = [];
  const values = [];
  let idx = 1;
  for (const [k, v] of Object.entries(payload)) {
    set.push(`${k}=$${idx++}`);
    values.push(v);
  }
  let sql = `UPDATE public.${table} SET ${set.join(",")}`;

  const eqs = [].concat(req.query.eq || []);
  if (eqs.length) {
    const cond = [];
    eqs.forEach((e) => {
      const [field, value] = String(e).split(":");
      cond.push(`${field}=$${idx++}`);
      values.push(value);
    });
    sql += ` WHERE ${cond.join(" AND ")}`;
  }
  try {
    console.log("PATCH /api/raw/ request", table, payload, req.query);
    if (table === "chats") {
      const actorId = req.user.id;
      const chatIdEq = eqs.map(String).find((e) => e.startsWith("id:"));
      const chatId = chatIdEq ? chatIdEq.split(":")[1] : null;
      if (chatId && ["is_deleted", "message_permission", "member_management", "deleted_by"].some((k) => Object.prototype.hasOwnProperty.call(payload, k))) {
        const { rows: partRows } = await pool.query("SELECT role FROM public.chat_participants WHERE chat_id = $1 AND user_id = $2", [chatId, actorId]);
        if (!partRows[0] || partRows[0].role !== "admin") return res.status(403).json({ error: "Only admin can change these group settings" });
      }
    }

    const { rows } = await pool.query(`${sql} RETURNING *`, values);
    console.log("PATCH /api/raw/", table, "payload", payload, "eq", eqs, "rows", rows.length);

    if (table === "chats" && rows.length > 0) {
      for (const c of rows) {
        io.to(`chat:${c.id}`).emit("participant:changed", { chatId: c.id });
      }
    }

    // Emit realtime updates for messages.
    if (table === "messages" && rows.length > 0) {
      for (const updated of rows) {
        console.log("message updated broadcast", updated.id, updated.chat_id);
        if (updated.chat_id) io.to(`chat:${updated.chat_id}`).emit("message:updated", updated);
      }
    }

    res.json({ data: rows });
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: "Update failed" });
  }
});

app.delete("/api/raw/:table", authMiddleware, async (req, res) => {
  const table = req.params.table;
  const eqs = [].concat(req.query.eq || []);
  if (!eqs.length) return res.status(400).json({ error: "No filter" });
  const cond = [];
  const values = [];
  let idx = 1;
  eqs.forEach((e) => {
    const [field, value] = String(e).split(":");
    cond.push(`${field}=$${idx++}`);
    values.push(value);
  });
  try {
    if (table === "chat_participants") {
      const actorId = req.user.id;
      const chatEq = eqs.map(String).find((e) => e.startsWith("chat_id:"));
      const userEq = eqs.map(String).find((e) => e.startsWith("user_id:"));
      const chatId = chatEq ? chatEq.split(":")[1] : null;
      const targetUserId = userEq ? userEq.split(":")[1] : null;
      if (chatId && targetUserId && targetUserId !== actorId) {
        const { rows: chatRows } = await pool.query("SELECT member_management FROM public.chats WHERE id = $1", [chatId]);
        const management = chatRows[0]?.member_management || "admins_only";
        if (management === "admins_only") {
          const { rows: roleRows } = await pool.query("SELECT role FROM public.chat_participants WHERE chat_id = $1 AND user_id = $2", [chatId, actorId]);
          if (!roleRows[0] || roleRows[0].role !== "admin") {
            return res.status(403).json({ error: "Only admin can remove members" });
          }
        }
      }
    }

    const deletedResult = await pool.query(`DELETE FROM public.${table} WHERE ${cond.join(" AND ")} RETURNING *`, values);
    const deletedRows = deletedResult.rows || [];

    if (table === "message_reactions") {
      // If the delete was scoped to a specific message_id, broadcast updated reactions.
      const msgEq = eqs.map(String).find((e) => e.startsWith("message_id:"));
      const messageId = msgEq ? msgEq.split(":")[1] : null;
      if (messageId) {
        const enriched = await getMessageWithReactions(messageId);
        if (enriched?.chat_id) io.to(`chat:${enriched.chat_id}`).emit("message:updated", enriched);
      }
    }

    if (table === "chat_participants" && deletedRows.length > 0) {
      const affectedChatIds = [...new Set(deletedRows.map((r) => r.chat_id).filter(Boolean))];
      for (const chatId of affectedChatIds) {
        // Notify all active chat members to reload participants and member count.
        io.to(`chat:${chatId}`).emit("participant:changed", { chatId });
      }
      // Also ping specific users from deleted rows for safety.
      const affectedUsers = [...new Set(deletedRows.map((r) => r.user_id).filter(Boolean))];
      for (const uid of affectedUsers) {
        io.to(`user:${uid}`).emit("participant:changed", { chatId: null });
      }
    }

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: "Delete failed" });
  }
});

app.post("/api/rpc/delete_user_account", authMiddleware, async (req, res) => {
  const userId = req.user.id;
  try {
    await pool.query("DELETE FROM public.chat_participants WHERE user_id=$1", [userId]);
    await pool.query("DELETE FROM public.contacts WHERE user_id=$1 OR contact_user_id=$1", [userId]);
    await pool.query("DELETE FROM public.messages WHERE sender_id=$1", [userId]);
    await pool.query("DELETE FROM public.profiles WHERE id=$1", [userId]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed delete account" });
  }
});

// Demo endpoint: returns DB error messages showing normalized constraints rejecting bad/flat data.
// Use this for screenshots in your normalization/anomalies section.
app.post("/api/demo/normalized-constraints", async (req, res) => {
  try {
    const results = await runDemoBadQueries();
    res.json({ results });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Demo failed" });
  }
});

io.use((socket, next) => {
  // Socket auth is JWT-based, same identity model as REST APIs.
  const token = socket.handshake.auth.token;
  if (!token) return next(new Error("Auth token required"));
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    socket.user = payload;
    next();
  } catch {
    next(new Error("Invalid token"));
  }
});

io.on("connection", (socket) => {
  const userId = socket.user.id;
  socket.join(`user:${userId}`);
  // Mark online when at least one socket is connected.
  pool.query("UPDATE public.profiles SET is_online=true, last_seen_at=now() WHERE id=$1", [userId]).catch(() => {});
  io.emit("user:online", { id: userId, is_online: true });

  socket.on("joinChat", (chatId) => {
    socket.join(`chat:${chatId}`);
  });

  socket.on("leaveChat", (chatId) => {
    socket.leave(`chat:${chatId}`);
  });

  socket.on("typing", ({ chatId }) => {
    socket.to(`chat:${chatId}`).emit("typing", { userId });
  });

  socket.on("message:status", async ({ messageId, status }) => {
    try {
      if (!messageId || !status) return;
      // Status updates are restricted to delivered/seen to keep state machine simple.
      const allowed = ["delivered", "seen"];
      if (!allowed.includes(status)) return;

      const { rows } = await pool.query(
        "UPDATE public.messages SET status = $1, updated_at = now() WHERE id = $2 AND status <> $1 RETURNING *",
        [status, messageId]
      );
      if (rows.length === 0) {
        // If no row was changed, still try to load the message for consistency.
        const message = await getMessageWithReactions(messageId);
        if (!message) return;
        io.to(`chat:${message.chat_id}`).emit("message:updated", message);
        return;
      }

      const updated = await getMessageWithReactions(messageId);
      if (!updated) return;
      io.to(`chat:${updated.chat_id}`).emit("message:updated", updated);
    } catch (err) {
      console.error("Failed to update/broadcast message status", err);
    }
  });

  socket.on("disconnect", async () => {
    socket.leave(`user:${userId}`);
    try {
      // If user still has other active sockets (another tab/device), keep them online.
      // Use fetchSockets with a delay to avoid race conditions during disconnect.
      await new Promise((resolve) => setTimeout(resolve, 500));
      const sockets = await io.in(`user:${userId}`).fetchSockets();
      const hasAnySession = sockets.length > 0;
      if (!hasAnySession) {
        await pool.query("UPDATE public.profiles SET is_online=false, last_seen_at=now() WHERE id=$1", [userId]);
        io.emit("user:offline", { id: userId });
      }
    } catch (err) {
      console.error(err);
    }
  });
});

ensureRuntimeColumns()
  .then(async () => {
    // Prevent stale "online" flags after backend restarts/crashes.
    await pool.query("UPDATE public.profiles SET is_online=false WHERE is_online=true");
    server.listen(PORT, () => {
      console.log(`Convocore backend listening on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error("Failed runtime schema ensure:", err);
    process.exit(1);
  });
