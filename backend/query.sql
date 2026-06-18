-- ==========================================================
-- query.sql  —  ConvoCore Chat App
-- Contains:
--   1. Trigger functions
--   2. Views (with names joined in)
--   3. Sample data — 50 rows (5 unnormalized in raw_chat_log,
--      45+ normalized across all other tables)
--   4. Anomaly demonstrations (INSERT / UPDATE / DELETE)
--   5. Sample SELECT queries 
-- ==========================================================

-- ============================================================
-- SECTION 1 — TRIGGER FUNCTIONS
-- ============================================================

-- Auto-update messages.updated_at on every UPDATE
CREATE OR REPLACE FUNCTION public.update_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS messages_updated_at ON public.messages;
CREATE TRIGGER messages_updated_at
  BEFORE UPDATE ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();


-- Increment unread_count for all participants except the sender
CREATE OR REPLACE FUNCTION public.increment_unread()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE public.chat_participants
  SET unread_count = unread_count + 1
  WHERE chat_id = NEW.chat_id
    AND user_id  != NEW.sender_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_new_message_unread ON public.messages;
CREATE TRIGGER on_new_message_unread
  AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.increment_unread();


-- Auto-fill contact alias from the contact's username if left blank
CREATE OR REPLACE FUNCTION public.fill_contact_alias()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.alias IS NULL OR btrim(NEW.alias) = '' THEN
    SELECT p.username INTO NEW.alias
    FROM public.profiles p
    WHERE p.id = NEW.contact_user_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS contacts_fill_alias_before_ins_upd ON public.contacts;
CREATE TRIGGER contacts_fill_alias_before_ins_upd
  BEFORE INSERT OR UPDATE ON public.contacts
  FOR EACH ROW EXECUTE FUNCTION public.fill_contact_alias();


-- ============================================================
-- SECTION 2 — VIEWS  (names joined in, so IDs are human-readable)
-- ============================================================

-- Contacts with sender & contact names shown
CREATE OR REPLACE VIEW public.contacts_with_names AS
SELECT
  c.id,
  c.user_id,
  u.username                                    AS user_name,
  c.contact_user_id,
  cu.username                                   AS contact_name,
  COALESCE(NULLIF(c.alias,''), cu.username)     AS display_name,
  c.alias,
  c.created_at
FROM public.contacts c
LEFT JOIN public.profiles u  ON u.id  = c.user_id
LEFT JOIN public.profiles cu ON cu.id = c.contact_user_id;


-- Chat participants with username and chat name shown
CREATE OR REPLACE VIEW public.chat_participants_with_names AS
SELECT
  cp.id,
  cp.chat_id,
  ch.name      AS chat_name,
  cp.user_id,
  p.username   AS user_name,
  cp.role,
  cp.is_pinned,
  cp.is_archived,
  cp.is_blocked,
  cp.unread_count,
  cp.joined_at
FROM public.chat_participants cp
LEFT JOIN public.chats    ch ON ch.id = cp.chat_id
LEFT JOIN public.profiles p  ON p.id  = cp.user_id;


-- Messages with sender name and chat name shown
CREATE OR REPLACE VIEW public.messages_with_names AS
SELECT
  m.id,
  m.chat_id,
  ch.name      AS chat_name,
  ch.type      AS chat_type,
  m.sender_id,
  p.username   AS sender_name,
  m.text,
  m.reply_to_id,
  m.is_edited,
  m.is_deleted_for_everyone,
  m.is_forwarded,
  m.is_starred,
  m.status,
  m.created_at,
  m.updated_at
FROM public.messages m
LEFT JOIN public.chats    ch ON ch.id = m.chat_id
LEFT JOIN public.profiles p  ON p.id  = m.sender_id;


-- Messages with BOTH sender and receiver names (individual chats only)
CREATE OR REPLACE VIEW public.messages_with_sender_receiver AS
SELECT
  m.id,
  m.chat_id,
  ch.name       AS chat_name,
  ch.type       AS chat_type,
  m.sender_id,
  sp.username   AS sender_name,
  r.user_id     AS receiver_id,
  rp.username   AS receiver_name,
  m.text,
  m.status,
  m.created_at,
  m.updated_at
FROM public.messages m
LEFT JOIN public.chats ch ON ch.id = m.chat_id
LEFT JOIN public.profiles sp ON sp.id = m.sender_id
LEFT JOIN LATERAL (
  SELECT cp.user_id
  FROM public.chat_participants cp
  WHERE cp.chat_id = m.chat_id
    AND cp.user_id <> m.sender_id
  ORDER BY cp.joined_at
  LIMIT 1
) r ON ch.type = 'individual'
LEFT JOIN public.profiles rp ON rp.id = r.user_id;


-- Message reactions with user and chat names
CREATE OR REPLACE VIEW public.message_reactions_with_names AS
SELECT
  mr.id,
  mr.message_id,
  m.text        AS message_text,
  m.chat_id,
  ch.name       AS chat_name,
  mr.user_id,
  p.username    AS user_name,
  mr.emoji,
  mr.created_at
FROM public.message_reactions mr
LEFT JOIN public.messages m ON m.id  = mr.message_id
LEFT JOIN public.chats   ch ON ch.id = m.chat_id
LEFT JOIN public.profiles p ON p.id  = mr.user_id;


-- Message deletions with user and chat names
CREATE OR REPLACE VIEW public.message_deletions_with_names AS
SELECT
  md.id,
  md.message_id,
  m.text        AS message_text,
  m.chat_id,
  ch.name       AS chat_name,
  md.user_id,
  p.username    AS user_name,
  md.created_at
FROM public.message_deletions md
LEFT JOIN public.messages m ON m.id  = md.message_id
LEFT JOIN public.chats   ch ON ch.id = m.chat_id
LEFT JOIN public.profiles p ON p.id  = md.user_id;


-- Chats with creator name and comma-separated member list
CREATE OR REPLACE VIEW public.chats_with_members AS
SELECT
  c.id,
  c.type,
  c.name,
  c.description,
  c.is_archived,
  c.created_by,
  p.username                                                         AS created_by_name,
  COALESCE(string_agg(pm.username, ', ' ORDER BY pm.username), '')  AS member_names,
  c.created_at
FROM public.chats c
LEFT JOIN public.profiles p  ON p.id   = c.created_by
LEFT JOIN public.chat_participants cp ON cp.chat_id = c.id
LEFT JOIN public.profiles pm ON pm.id  = cp.user_id
GROUP BY c.id, p.username;


-- ============================================================
-- SECTION 3 — SAMPLE DATA
-- ============================================================

-- ---- 3a. UNNORMALIZED ROWS in raw_chat_log (5 rows) --------
-- These 5 rows show the exact anomalies your teacher asked for.
-- The sender_email is repeated, chat_name is baked in per row,
-- and reactions is a comma-separated string (not atomic → 1NF fail).

INSERT INTO public.raw_chat_log
  (sender_id, sender_username, sender_email,
   chat_id,   chat_type,       chat_name,
   message_text, message_status, reactions, sent_at)
VALUES
  -- Row 1: Ali sends a message in a group chat
  ('00000000-0000-0000-0000-000000000001',
   'ali_raza', 'ali@example.com',
   'aaaaaaaa-0000-0000-0000-000000000001',
   'group', 'CS Friends',
   'Guys, did anyone finish the DBMS assignment?',
   'seen', '👍,😂', now() - interval '5 days'),

  -- Row 2: Same user Ali sends ANOTHER message → email repeated (UPDATE ANOMALY)
  ('00000000-0000-0000-0000-000000000001',
   'ali_raza', 'ali@example.com',
   'aaaaaaaa-0000-0000-0000-000000000001',
   'group', 'CS Friends',
   'I struggled with normalization part.',
   'delivered', NULL, now() - interval '4 days'),

  -- Row 3: Sara replies in same group
  ('00000000-0000-0000-0000-000000000002',
   'sara_k', 'sara@example.com',
   'aaaaaaaa-0000-0000-0000-000000000001',
   'group', 'CS Friends',
   'Yes done! It was the BCNF part that was tricky.',
   'seen', '❤️', now() - interval '4 days'),

  -- Row 4: An individual chat (chat_name is NULL, but still stored)
  -- This is the DELETE ANOMALY row — if you delete it, you lose
  -- the only record that chat bbbbbbbb existed at all.
  ('00000000-0000-0000-0000-000000000003',
   'usman_t', 'usman@example.com',
   'bbbbbbbb-0000-0000-0000-000000000001',
   'individual', NULL,
   'Hey Sara, can you share your notes?',
   'sent', NULL, now() - interval '3 days'),

  -- Row 5: INSERT ANOMALY demo row
  -- We want to record a new chat 'DevOps Squad' exists
  -- but there's no message yet → we're forced to put a dummy message.
  ('00000000-0000-0000-0000-000000000001',
   'ali_raza', 'ali@example.com',
   'cccccccc-0000-0000-0000-000000000001',
   'group', 'DevOps Squad',
   '(dummy message to create chat — INSERT ANOMALY)',
   'sent', NULL, now() - interval '1 day');


-- ---- 3b. NORMALIZED DATA (45+ rows) ------------------------

-- 10 users
INSERT INTO public.profiles
  (id, username, email, phone, password_hash, avatar_url, about, is_online)
VALUES
  ('00000000-0000-0000-0000-000000000001',
   'ali_raza',   'ali@example.com',   '03001234567',
   crypt('pass1', gen_salt('bf')), '', 'DBMS lover', true),

  ('00000000-0000-0000-0000-000000000002',
   'sara_k',     'sara@example.com',  '03007654321',
   crypt('pass2', gen_salt('bf')), '', 'Coffee + Code', false),

  ('00000000-0000-0000-0000-000000000003',
   'usman_t',    'usman@example.com', '03011112222',
   crypt('pass3', gen_salt('bf')), '', 'Backend dev', true),

  ('00000000-0000-0000-0000-000000000004',
   'zara_m',     'zara@example.com',  '03023334444',
   crypt('pass4', gen_salt('bf')), '', 'UI designer', false),

  ('00000000-0000-0000-0000-000000000005',
   'hamza_q',    'hamza@example.com', '03035556666',
   crypt('pass5', gen_salt('bf')), '', 'ML enthusiast', true),

  ('00000000-0000-0000-0000-000000000006',
   'fatima_n',   'fatima@example.com','03047778888',
   crypt('pass6', gen_salt('bf')), '', 'DevOps ninja', false),

  ('00000000-0000-0000-0000-000000000007',
   'bilal_s',    'bilal@example.com', '03059990000',
   crypt('pass7', gen_salt('bf')), '', 'Gamer 🎮', true),

  ('00000000-0000-0000-0000-000000000008',
   'ayesha_r',   'ayesha@example.com','03061231234',
   crypt('pass8', gen_salt('bf')), '', 'Reading & code', false),

  ('00000000-0000-0000-0000-000000000009',
   'danish_h',   'danish@example.com','03074564567',
   crypt('pass9', gen_salt('bf')), '', 'Full-stack dev', true),

  ('00000000-0000-0000-0000-000000000010',
   'nadia_j',    'nadia@example.com', '03087897890',
   crypt('pass10',gen_salt('bf')), '', 'Data analyst', false);


-- 5 chats (2 individual, 3 group)
INSERT INTO public.chats (id, type, name, description, created_by) VALUES
  ('11111111-0000-0000-0000-000000000001',
   'individual', NULL, NULL,
   '00000000-0000-0000-0000-000000000001'),

  ('11111111-0000-0000-0000-000000000002',
   'individual', NULL, NULL,
   '00000000-0000-0000-0000-000000000003'),

  ('11111111-0000-0000-0000-000000000003',
   'group', 'CS Friends', 'BSCS batch 2024',
   '00000000-0000-0000-0000-000000000001'),

  ('11111111-0000-0000-0000-000000000004',
   'group', 'DevOps Squad', 'CI/CD everything',
   '00000000-0000-0000-0000-000000000006'),

  ('11111111-0000-0000-0000-000000000005',
   'group', 'Project Alpha', 'Final year project chat',
   '00000000-0000-0000-0000-000000000009');


-- Participants
INSERT INTO public.chat_participants (chat_id, user_id, role) VALUES
  -- Individual chat 1: ali ↔ sara
  ('11111111-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','admin'),
  ('11111111-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','member'),
  -- Individual chat 2: usman ↔ zara
  ('11111111-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003','admin'),
  ('11111111-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000004','member'),
  -- Group: CS Friends
  ('11111111-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','admin'),
  ('11111111-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002','member'),
  ('11111111-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000003','member'),
  ('11111111-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000005','member'),
  ('11111111-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000007','member'),
  -- Group: DevOps Squad
  ('11111111-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000006','admin'),
  ('11111111-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000003','member'),
  ('11111111-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000009','member'),
  ('11111111-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000010','member'),
  -- Group: Project Alpha
  ('11111111-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000009','admin'),
  ('11111111-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001','member'),
  ('11111111-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000008','member'),
  ('11111111-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000004','member');


-- Contacts (10 pairs)
INSERT INTO public.contacts (user_id, contact_user_id, alias) VALUES
  ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002', NULL),
  ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003', NULL),
  ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001', 'Ali Bhai'),
  ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004', NULL),
  ('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000005', NULL),
  ('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000006', NULL),
  ('00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000007', NULL),
  ('00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000008', NULL),
  ('00000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000009', NULL),
  ('00000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000010', NULL);


-- Messages (20 rows across chats)
-- Store IDs so we can reference them for replies, reactions, deletions
INSERT INTO public.messages
  (id, chat_id, sender_id, text, status, created_at)
VALUES
  -- Individual chat ali ↔ sara (5 msgs)
  ('22222222-0000-0000-0000-000000000001',
   '11111111-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-000000000001',
   'Hey Sara! You free to study tonight?', 'seen',
   now() - interval '6 days'),

  ('22222222-0000-0000-0000-000000000002',
   '11111111-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-000000000002',
   'Sure! Library at 7?', 'seen',
   now() - interval '6 days' + interval '5 min'),

  ('22222222-0000-0000-0000-000000000003',
   '11111111-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-000000000001',
   'Perfect. Bringing my DBMS notes.', 'seen',
   now() - interval '6 days' + interval '10 min'),

  ('22222222-0000-0000-0000-000000000004',
   '11111111-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-000000000002',
   'Great! See you there.', 'seen',
   now() - interval '6 days' + interval '12 min'),

  ('22222222-0000-0000-0000-000000000005',
   '11111111-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-000000000001',
   'Running 5 mins late, sorry!', 'delivered',
   now() - interval '1 hour'),

  -- Individual chat usman ↔ zara (3 msgs)
  ('22222222-0000-0000-0000-000000000006',
   '11111111-0000-0000-0000-000000000002',
   '00000000-0000-0000-0000-000000000003',
   'Zara, can you review the UI mockup?', 'seen',
   now() - interval '3 days'),

  ('22222222-0000-0000-0000-000000000007',
   '11111111-0000-0000-0000-000000000002',
   '00000000-0000-0000-0000-000000000004',
   'Yeah I will check it after class.', 'seen',
   now() - interval '3 days' + interval '20 min'),

  ('22222222-0000-0000-0000-000000000008',
   '11111111-0000-0000-0000-000000000002',
   '00000000-0000-0000-0000-000000000003',
   'No rush, thanks!', 'delivered',
   now() - interval '3 days' + interval '25 min'),

  -- Group: CS Friends (5 msgs)
  ('22222222-0000-0000-0000-000000000009',
   '11111111-0000-0000-0000-000000000003',
   '00000000-0000-0000-0000-000000000001',
   'Guys, viva is next Monday!', 'seen',
   now() - interval '2 days'),

  ('22222222-0000-0000-0000-000000000010',
   '11111111-0000-0000-0000-000000000003',
   '00000000-0000-0000-0000-000000000002',
   'Oh no, I haven''t finished my report.', 'seen',
   now() - interval '2 days' + interval '3 min'),

  ('22222222-0000-0000-0000-000000000011',
   '11111111-0000-0000-0000-000000000003',
   '00000000-0000-0000-0000-000000000003',
   'Same, I need to redo normalization section.', 'seen',
   now() - interval '2 days' + interval '5 min'),

  ('22222222-0000-0000-0000-000000000012',
   '11111111-0000-0000-0000-000000000003',
   '00000000-0000-0000-0000-000000000005',
   'I can share my FD table if it helps.', 'delivered',
   now() - interval '1 day'),

  ('22222222-0000-0000-0000-000000000013',
   '11111111-0000-0000-0000-000000000003',
   '00000000-0000-0000-0000-000000000001',
   'Please do Hamza, that would help a lot!', 'sent',
   now() - interval '1 day' + interval '2 min'),

  -- Group: DevOps Squad (4 msgs)
  ('22222222-0000-0000-0000-000000000014',
   '11111111-0000-0000-0000-000000000004',
   '00000000-0000-0000-0000-000000000006',
   'Pipeline is broken again on staging.', 'seen',
   now() - interval '4 days'),

  ('22222222-0000-0000-0000-000000000015',
   '11111111-0000-0000-0000-000000000004',
   '00000000-0000-0000-0000-000000000003',
   'Checking logs now.', 'seen',
   now() - interval '4 days' + interval '1 min'),

  ('22222222-0000-0000-0000-000000000016',
   '11111111-0000-0000-0000-000000000004',
   '00000000-0000-0000-0000-000000000009',
   'It was a missing env var. Fixed!', 'delivered',
   now() - interval '4 days' + interval '15 min'),

  ('22222222-0000-0000-0000-000000000017',
   '11111111-0000-0000-0000-000000000004',
   '00000000-0000-0000-0000-000000000006',
   'Good catch Usman. Adding to runbook.', 'sent',
   now() - interval '4 days' + interval '20 min'),

  -- Group: Project Alpha (3 msgs)
  ('22222222-0000-0000-0000-000000000018',
   '11111111-0000-0000-0000-000000000005',
   '00000000-0000-0000-0000-000000000009',
   'Sprint review is Thursday at 3pm.', 'seen',
   now() - interval '1 day'),

  ('22222222-0000-0000-0000-000000000019',
   '11111111-0000-0000-0000-000000000005',
   '00000000-0000-0000-0000-000000000001',
   'I''ll have the DB schema ready by then.', 'delivered',
   now() - interval '1 day' + interval '5 min'),

  ('22222222-0000-0000-0000-000000000020',
   '11111111-0000-0000-0000-000000000005',
   '00000000-0000-0000-0000-000000000008',
   'And I''ll finish the API endpoints.', 'sent',
   now() - interval '1 day' + interval '7 min');


-- Message reactions (8 rows)
INSERT INTO public.message_reactions (message_id, user_id, emoji) VALUES
  ('22222222-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','👍'),
  ('22222222-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000002','😱'),
  ('22222222-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000003','😱'),
  ('22222222-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000001','❤️'),
  ('22222222-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000002','🙏'),
  ('22222222-0000-0000-0000-000000000016','00000000-0000-0000-0000-000000000006','🎉'),
  ('22222222-0000-0000-0000-000000000018','00000000-0000-0000-0000-000000000001','👍'),
  ('22222222-0000-0000-0000-000000000018','00000000-0000-0000-0000-000000000008','👍');


-- Message deletions (for-me only) — 4 rows
INSERT INTO public.message_deletions (message_id, user_id) VALUES
  ('22222222-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000002'),
  ('22222222-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000003'),
  ('22222222-0000-0000-0000-000000000014','00000000-0000-0000-0000-000000000010'),
  ('22222222-0000-0000-0000-000000000017','00000000-0000-0000-0000-000000000003');


-- ============================================================
-- SECTION 4 — ANOMALY DEMONSTRATIONS
-- Run these one at a time and observe the problem.
-- ============================================================

-- ────────────────────────────────────────────────────────────
-- 4a. INSERT ANOMALY (in raw_chat_log)
-- You want to record a new chat 'ML Study Group' exists,
-- but no one has sent a message yet.
-- You are FORCED to insert a dummy/fake message row.
-- There is no way to store just the chat without a message.
-- ────────────────────────────────────────────────────────────
INSERT INTO public.raw_chat_log
  (sender_id, sender_username, sender_email,
   chat_id, chat_type, chat_name, message_text, message_status)
VALUES
  ('00000000-0000-0000-0000-000000000005',
   'hamza_q', 'hamza@example.com',
   'dddddddd-0000-0000-0000-000000000001',
   'group', 'ML Study Group',
   '(placeholder — forced dummy message)', 'sent');
-- ^ This is the INSERT ANOMALY: you can't add the chat
--   without adding a meaningless message row.

-- Error:
INSERT INTO public.raw_chat_log
  (sender_id, sender_username, sender_email,
   chat_id, chat_type, chat_name,message_status)
VALUES
  ('00000000-0000-0000-0000-000000000005',
   'hamza_q', 'hamza@example.com',
   'dddddddd-0000-0000-0000-000000000001',
   'group', 'ML Study Group', 'sent'); ---> message text doesn't exist, so this fails with NOT NULL constraint violation.

-- ────────────────────────────────────────────────────────────
-- 4b. UPDATE ANOMALY (in raw_chat_log)
-- Ali's email changes from ali@example.com to aliraza@gmail.com.
-- Because email is stored in EVERY message row, you must
-- update ALL rows — miss one and the DB is inconsistent.
-- ────────────────────────────────────────────────────────────
UPDATE public.raw_chat_log
  SET sender_email = 'aliraza@gmail.com'
WHERE sender_id = '00000000-0000-0000-0000-000000000001';
-- ^ In the normalized profiles table this is just ONE row:
--   UPDATE public.profiles SET email='aliraza@gmail.com'
--   WHERE id = '00000000-0000-0000-0000-000000000001';


-- ────────────────────────────────────────────────────────────
-- 4c. DELETE ANOMALY (in raw_chat_log)
-- The only message in the 'bbbbbbbb' individual chat is row 4.
-- If we delete that message (because the user deleted it),
-- we also lose ALL knowledge that that chat ever existed —
-- its type, name, participants — everything gone.
-- ────────────────────────────────────────────────────────────
-- First check what would be lost:
SELECT chat_id, chat_type, chat_name
  FROM public.raw_chat_log
 WHERE chat_id = 'bbbbbbbb-0000-0000-0000-000000000001';
-- Then delete — notice the chat disappears from the DB entirely:
DELETE FROM public.raw_chat_log
 WHERE chat_id = 'bbbbbbbb-0000-0000-0000-000000000001';
-- ^ In the normalized schema, deleting a message never
--   removes the chat — chats and messages are separate tables.


-- ────────────────────────────────────────────────────────────
-- 4d. Showing that anomalies DO NOT happen in normalized tables
-- ────────────────────────────────────────────────────────────

-- Email update: only ONE row needs to change, consistency guaranteed
UPDATE public.profiles
   SET email = 'aliraza@gmail.com'
 WHERE id = '00000000-0000-0000-0000-000000000001';

-- Deleting a message: chat record is safe in public.chats
DELETE FROM public.messages
 WHERE id = '22222222-0000-0000-0000-000000000020';
-- Chat '11111111-0000-0000-0000-000000000005' still exists:
SELECT * FROM public.chats
 WHERE id = '11111111-0000-0000-0000-000000000005';


-- ============================================================
-- SECTION 5 — SAMPLE SELECT QUERIES (for viva )
-- ============================================================

-- Q1. Show all messages with sender name and chat name
SELECT sender_name, chat_name, chat_type, text, status, created_at
  FROM public.messages_with_names
 ORDER BY created_at DESC;

-- Q2. Show all messages in the 'CS Friends' group with sender
SELECT sender_name, chat_name, text, status, created_at
  FROM public.messages_with_names
 WHERE chat_name = 'CS Friends'
 ORDER BY created_at;

-- Q3. Count messages per chat (most active chats first)
SELECT ch.name, ch.type, COUNT(m.id) AS total_messages
  FROM public.chats ch
  LEFT JOIN public.messages m ON m.chat_id = ch.id
 GROUP BY ch.id, ch.name, ch.type
 ORDER BY total_messages DESC;

-- Q4. Unread message counts per user per chat
SELECT user_name, chat_name, unread_count
  FROM public.chat_participants_with_names
 WHERE unread_count > 0
 ORDER BY unread_count DESC;

-- Q5. All reactions with who reacted on which message
SELECT user_name, emoji, message_text, chat_name
  FROM public.message_reactions_with_names
 ORDER BY created_at DESC;

-- Q6. All contacts with their display names
SELECT user_name, contact_name, display_name, alias
  FROM public.contacts_with_names
 ORDER BY user_name;

-- Q7. Group chats with member list
SELECT name, type, created_by_name, member_names
  FROM public.chats_with_members
 WHERE type = 'group';

-- Q8. Messages deleted for specific users (soft delete)
SELECT user_name, message_text, chat_name
  FROM public.message_deletions_with_names
 ORDER BY created_at DESC;

-- Q9. Online users
SELECT username, email, last_seen_at
  FROM public.profiles
 WHERE is_online = true
 ORDER BY last_seen_at DESC;

-- Q10. Raw unnormalized log — showing redundancy & multi-value reactions
SELECT sender_username, sender_email, chat_name,
       chat_type, message_text, reactions, sent_at
  FROM public.raw_chat_log
 ORDER BY sent_at;
 
 -- CCP TRIGGER: Prevent users on 'Free' plan from joining more than 3 groups
CREATE OR REPLACE FUNCTION public.check_user_group_limit()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    user_plan TEXT;
    max_group_limit INTEGER;
    new_chat_type TEXT;
    groups_created_this_month INTEGER;
BEGIN
    SELECT type INTO new_chat_type
      FROM public.chats
     WHERE id = NEW.chat_id;

    -- Limit applies only to group chats.
    IF new_chat_type IS DISTINCT FROM 'group' THEN
      RETURN NEW;
    END IF;

    SELECT current_plan INTO user_plan FROM public.profiles WHERE id = NEW.user_id;
    SELECT sp.max_group_limit
      INTO max_group_limit
      FROM public.subscription_plans sp
     WHERE sp.plan_name = COALESCE(user_plan, 'Free');

    -- Enforce monthly group creation limit only for the group creator/admin row.
    IF COALESCE(NEW.role, 'member') <> 'admin' THEN
      RETURN NEW;
    END IF;

    SELECT COUNT(*)
      INTO groups_created_this_month
      FROM public.chats ch
     WHERE ch.type = 'group'
       AND ch.created_by = NEW.user_id
       AND date_trunc('month', ch.created_at) = date_trunc('month', now());

    IF max_group_limit IS NULL THEN
        max_group_limit := 3;
    END IF;

    IF groups_created_this_month > max_group_limit THEN
        RAISE EXCEPTION 'CCP Violation: plan % allows max % groups per month.', COALESCE(user_plan, 'Free'), max_group_limit;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_limit_groups ON public.chat_participants;
CREATE TRIGGER trigger_limit_groups
    BEFORE INSERT ON public.chat_participants
    FOR EACH ROW EXECUTE FUNCTION public.check_user_group_limit();