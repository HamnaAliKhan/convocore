import React, { createContext, useContext, useState, useCallback, useEffect, useRef, ReactNode } from "react";
import { User, Chat, Message, Contact } from "@/types/chat";
import { supabase, connectRealtime, disconnectRealtime, apiRequest } from "@/lib/api";
import { toast } from "sonner";

interface ChatContextType {
  currentUser: User | null;
  users: User[];
  chats: Chat[];
  messages: Message[];
  contacts: Contact[];
  darkMode: boolean;
  notificationsEnabled: boolean;
  soundEnabled: boolean;
  loading: boolean;
  typingUsers: Record<string, string[]>;
  currentPlan: string;
  monthlyGroupsCreated: number;
  maxMonthlyGroups: number;
  availablePlans: { plan_name: string; monthly_price: number; max_group_limit: number }[];
  login: (email: string, password: string) => Promise<boolean>;
  signup: (email: string, password: string, username: string, phone: string) => Promise<boolean>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  setDarkMode: (v: boolean) => void;
  setNotificationsEnabled: (v: boolean) => void;
  setSoundEnabled: (v: boolean) => void;
  sendMessage: (chatId: string, text: string, replyTo?: string) => Promise<void>;
  editMessage: (messageId: string, newText: string) => Promise<void>;
  deleteMessageForMe: (messageId: string) => Promise<void>;
  deleteMessageForEveryone: (messageId: string) => Promise<void>;
  togglePinChat: (chatId: string) => Promise<void>;
  toggleBlockChat: (chatId: string) => Promise<void>;
  clearChat: (chatId: string) => Promise<void>;
  deleteChat: (chatId: string) => Promise<void>;
  archiveChat: (chatId: string) => Promise<void>;
  renameContact: (chatId: string, alias: string) => Promise<void>;
  toggleStarMessage: (messageId: string) => Promise<void>;
  addReaction: (messageId: string, emoji: string) => Promise<void>;
  createGroup: (name: string, description: string, memberIds: string[]) => Promise<void>;
  changePlan: (planName: string) => Promise<void>;
  addContact: (username: string, phone: string) => Promise<void>;
  addContactByUserId: (contactUserId: string, alias?: string) => Promise<void>;
  deleteContact: (contactUserId: string) => Promise<void>;
  // Ensures an individual chat exists (even when the user added the contact earlier
  // and the chat_participants row was missing).
  startIndividualChat: (otherUserId: string) => Promise<void>;
  addGroupMember: (chatId: string, userId: string) => Promise<void>;
  removeGroupMember: (chatId: string, userId: string) => Promise<void>;
  leaveGroup: (chatId: string) => Promise<void>;
  updateGroupInfo: (chatId: string, name: string, description: string) => Promise<void>;
  updateGroupSettings: (chatId: string, messagePermission: "everyone" | "admins_only", memberManagement: "admins_only" | "everyone") => Promise<void>;
  markChatRead: (chatId: string) => Promise<void>;
  updateProfile: (updates: Partial<User>) => Promise<void>;
  activeChatId: string | null;
  setActiveChatId: (id: string | null) => void;
  getOtherUser: (chat: Chat) => User | undefined;
  getChatName: (chat: Chat) => string;
  getChatAvatar: (chat: Chat) => string;
  getChatMessages: (chatId: string) => Message[];
  sendTypingIndicator: (chatId: string) => void;
}

const ChatContext = createContext<ChatContextType | null>(null);

export const useChatContext = () => {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error("useChatContext must be used within ChatProvider");
  return ctx;
};

// === Transform Helpers ===
const dbToUser = (p: any): User => ({
  id: p.id,
  username: p.username || "User",
  email: p.email,
  currentPlan: p.current_plan || "Free",
  phone: p.phone || "",
  avatar: p.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(p.username || "U")}`,
  about: p.about || "Hey there! I'm using ConvoCore",
  online: p.is_online || false,
  lastSeen: new Date(p.last_seen_at || Date.now()),
});

const transformReactions = (reactions: any[]): Record<string, string[]> => {
  const result: Record<string, string[]> = {};
  (reactions || []).forEach((r: any) => {
    if (!result[r.emoji]) result[r.emoji] = [];
    result[r.emoji].push(r.user_id);
  });
  return result;
};

const toFriendlyGroupCreationError = (message?: string) => {
  const raw = String(message || "").toLowerCase();
  if (raw.includes("ccp violation") || (raw.includes("max") && raw.includes("group"))) {
    return "Free plan limit reached: you can create up to 3 groups per month. Upgrade your plan to create more.";
  }
  return message || "Failed to create group";
};

const dbToMessage = (m: any): Message => ({
  id: m.id,
  chatId: m.chat_id,
  senderId: m.sender_id,
  text: m.text,
  timestamp: new Date(m.created_at),
  status: m.status || "sent",
  edited: m.is_edited || false,
  deletedForMe: false,
  deletedForEveryone: m.is_deleted_for_everyone || false,
  replyTo: m.reply_to_id || undefined,
  reactions: transformReactions(m.message_reactions || []),
  starred: m.is_starred || false,
  forwarded: m.is_forwarded || false,
});

export const ChatProvider = ({ children }: { children: ReactNode }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [chats, setChats] = useState<Chat[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [activeChatId, setActiveChatIdState] = useState<string | null>(null);
  const [darkMode, setDarkModeState] = useState(() => localStorage.getItem("cc_dark") !== "false");
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [typingUsers, setTypingUsers] = useState<Record<string, string[]>>({});
  const [currentPlan, setCurrentPlan] = useState("Free");
  const [monthlyGroupsCreated, setMonthlyGroupsCreated] = useState(0);
  const [maxMonthlyGroups, setMaxMonthlyGroups] = useState(3);
  const [availablePlans, setAvailablePlans] = useState<{ plan_name: string; monthly_price: number; max_group_limit: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const activeChatRef = useRef<string | null>(null);
  const currentUserRef = useRef<User | null>(null);
  const joinedChatIdsRef = useRef<Set<string>>(new Set());

  const setActiveChatId = useCallback((id: string | null) => {
    setActiveChatIdState(id);
    activeChatRef.current = id;
  }, []);

  // Dark mode
  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    localStorage.setItem("cc_dark", String(darkMode));
  }, [darkMode]);

  const loadSubscriptionInfo = useCallback(async () => {
    const data = await apiRequest("/api/subscription/plans");
    if (data?.error) return;
    setCurrentPlan(data.currentPlan || "Free");
    setMonthlyGroupsCreated(data.monthlyGroupsCreated || 0);
    setMaxMonthlyGroups(data.maxMonthlyGroups || 3);
    setAvailablePlans(data.plans || []);
  }, []);

  // === DATA LOADING ===
  const loadUserData = useCallback(async (userId: string) => {
    try {
      setLoading(true);

      const { data: profile } = await supabase.from("profiles").select("*").eq("id", userId).single();
      if (!profile) { await supabase.auth.signOut(); setLoading(false); return; }

      const user = dbToUser(profile);
      setCurrentUser(user);
      currentUserRef.current = user;
      setCurrentPlan(user.currentPlan || "Free");

      const { data: contactsData } = await supabase.from("contacts").select("*").eq("user_id", userId);
      setContacts(contactsData || []);

      const { data: myParts } = await supabase.from("chat_participants").select("*").eq("user_id", userId);
      const chatIds = (myParts || []).map((p: any) => p.chat_id);

      if (chatIds.length === 0) {
        setChats([]);
        // Even without any chats yet, load users referenced by contacts so
        // the Contacts/Groups tabs can work immediately after adding one.
        const contactUserIds = (contactsData || []).map((c) => c.contact_user_id);
        if (contactUserIds.length > 0) {
          const { data: contactProfiles } = await supabase
            .from("profiles")
            .select("*")
            .in("id", contactUserIds);

          const contactUsers = (contactProfiles || []).map(dbToUser);
          const merged = [user, ...contactUsers].reduce<User[]>((acc, u) => {
            if (!acc.find(x => x.id === u.id)) acc.push(u);
            return acc;
          }, []);
          setUsers(merged);
        } else {
          setUsers([user]);
        }
        setLoading(false);
        return;
      }

      const { data: chatsData } = await supabase.from("chats").select("*").in("id", chatIds);
      const { data: allParts } = await supabase.from("chat_participants").select("*").in("chat_id", chatIds);
      const allUserIds = [...new Set((allParts || []).map((p: any) => p.user_id))];
      const { data: profilesData } = await supabase.from("profiles").select("*").in("id", allUserIds);
      // Also merge in contact profiles even if they don't have a chat yet.
      const contactUserIds = (contactsData || []).map((c) => c.contact_user_id);
      const { data: contactProfiles } = contactUserIds.length > 0
        ? await supabase.from("profiles").select("*").in("id", contactUserIds)
        : { data: [] };

      const chatUsers = (profilesData || []).map(dbToUser);
      const contactUsers = (contactProfiles || []).map(dbToUser);
      const merged = [...chatUsers];
      for (const u of contactUsers) {
        if (!merged.find(x => x.id === u.id)) merged.push(u);
      }
      setUsers(merged);

      // Load last messages
      const lastMsgPromises = chatIds.map((cid: string) =>
        supabase.from("messages").select("*, message_reactions(id, user_id, emoji)")
          .eq("chat_id", cid).eq("is_deleted_for_everyone", false)
          .order("created_at", { ascending: false }).limit(1).maybeSingle()
      );
      const lastMsgResults = await Promise.all(lastMsgPromises);

      const enrichedChats: Chat[] = (chatsData || []).map((c: any) => {
        const chatParts = (allParts || []).filter((p: any) => p.chat_id === c.id);
        const myPart = chatParts.find((p: any) => p.user_id === userId);
        const participantIds = chatParts.map((p: any) => p.user_id);
        const lastMsgResult = lastMsgResults.find((r: any) => r.data?.chat_id === c.id);
        const lastMsg = lastMsgResult?.data;

        const otherUserId = c.type === "individual" ? participantIds.find((id: string) => id !== userId) : null;
        const contactAlias = otherUserId ? (contactsData || []).find((ct: any) => ct.contact_user_id === otherUserId)?.alias : null;
        const aliases: Record<string, string> = {};
        if (contactAlias) aliases[userId] = contactAlias;

        const adminPart = chatParts.find((p: any) => p.role === "admin");

        return {
          id: c.id,
          type: c.type as "individual" | "group",
          participants: participantIds,
          name: c.name || undefined,
          description: c.description || undefined,
          avatar: c.avatar_url || undefined,
          pinnedBy: myPart?.is_pinned ? [userId] : [],
          blockedBy: myPart?.is_blocked ? [userId] : [],
          archived: myPart?.is_archived || false,
          unreadCount: 0,
          lastMessage: lastMsg ? dbToMessage(lastMsg) : undefined,
          createdAt: new Date(c.created_at),
          aliases,
          groupAdmin: adminPart?.user_id,
          messagePermission: (c.message_permission || "everyone") as "everyone" | "admins_only",
          memberManagement: (c.member_management || "admins_only") as "admins_only" | "everyone",
          isDeleted: !!c.is_deleted,
          deletedBy: c.deleted_by || null,
          leftAt: myPart?.left_at ? new Date(myPart.left_at) : null,
        };
      });

      setChats(enrichedChats);
      await loadSubscriptionInfo();
      setLoading(false);
    } catch (err) {
      console.error("Error loading data:", err);
      setLoading(false);
    }
  }, [loadSubscriptionInfo]);

  const loadChatMessages = useCallback(async (chatId: string) => {
    const { data: msgs } = await supabase
      .from("messages")
      .select("*, message_reactions(id, user_id, emoji)")
      .eq("chat_id", chatId)
      .eq("is_deleted_for_everyone", false)
      .order("created_at", { ascending: true });

    const userId = currentUserRef.current?.id;
    if (userId) {
      const { data: deletions } = await supabase
        .from("message_deletions")
        .select("message_id")
        .eq("user_id", userId);
      const deletedIds = new Set((deletions || []).map((d: any) => d.message_id));
      setMessages((msgs || []).filter((m: any) => !deletedIds.has(m.id)).map(dbToMessage));
    } else {
      setMessages((msgs || []).map(dbToMessage));
    }
  }, []);

  // === AUTH STATE ===
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (session?.user) {
        await loadUserData(session.user.id);
        connectRealtime();
      } else {
        disconnectRealtime();
        setCurrentUser(null);
        currentUserRef.current = null;
        setUsers([]);
        setChats([]);
        setMessages([]);
        setContacts([]);
        joinedChatIdsRef.current = new Set();
        setLoading(false);
      }
    });

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        loadUserData(session.user.id);
        connectRealtime();
      } else {
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, [loadUserData]);

  // === REALTIME SUBSCRIPTIONS (Socket.IO) ===
  useEffect(() => {
    if (!currentUserRef.current) return;
    const socket = connectRealtime();

    const handleNewMessage = async (data: any) => {
      // Realtime receive flow:
      // 1) map DB payload -> UI model
      // 2) if incoming, push delivered/seen acknowledgement
      // 3) update chat preview + unread counter
      const newMsg = dbToMessage(data);
      const isIncoming = newMsg.senderId !== currentUserRef.current?.id;
      const isActiveChat = newMsg.chatId === activeChatRef.current;
      if (newMsg.chatId === activeChatRef.current && newMsg.senderId !== currentUserRef.current?.id) {
        setMessages(prev => prev.find(m => m.id === newMsg.id) ? prev : [...prev, newMsg]);
      }
      // If I am a receiver, mark delivered/seen in DB so sender gets double ticks.
      if (isIncoming) {
        const nextStatus = isActiveChat ? "seen" : "delivered";
        await supabase.from("messages")
          .update({ status: nextStatus })
          .eq("id", newMsg.id)
          .eq("status", "sent");
        // Notify server so the sender can update the UI in realtime.
        socket.emit("message:status", { messageId: newMsg.id, status: nextStatus });
        // If user is currently viewing this chat, clear unread in DB immediately.
        if (isActiveChat && currentUserRef.current?.id) {
          await supabase
            .from("chat_participants")
            .update({ unread_count: 0 })
            .eq("chat_id", newMsg.chatId)
            .eq("user_id", currentUserRef.current.id);
        }
      }
      setChats(prev => prev.map(c => {
        if (c.id !== newMsg.chatId) return c;
        const nextUnread = (isIncoming && !isActiveChat) ? c.unreadCount + 1 : 0;
        return {
          ...c,
          lastMessage: newMsg,
          unreadCount: nextUnread,
        };
      }));
    };

    const handleUpdatedMessage = (updated: any) => {
      if (updated.is_deleted_for_everyone) {
        setMessages(prev => prev.filter(m => m.id !== updated.id));
      } else {
        const updatedMsg = dbToMessage(updated);
        setMessages(prev => prev.map(m => {
          if (m.id !== updated.id) return m;
          // Keep reactions if update payload did not include them.
          if (!updated?.message_reactions) {
            return { ...updatedMsg, reactions: m.reactions };
          }
          return updatedMsg;
        }));
        // Also update chat list preview so the last message status (seen/delivered) stays in sync.
        setChats(prev => prev.map(c => c.id !== updatedMsg.chatId ? c : { ...c, lastMessage: updatedMsg }));
      }
    };

    const handleProfileUpdated = (updated: any) => {
      setUsers(prev => prev.map(u => u.id !== updated.id ? u : dbToUser(updated)));
    };

    const handleParticipantUpdate = () => {
      if (currentUserRef.current) loadUserData(currentUserRef.current.id);
    };

    const handleUserOnline = async (payload: { id: string }) => {
      const userId = payload?.id;
      if (!userId) return;
      const { data: profile } = await supabase.from("profiles").select("*").eq("id", userId).single();
      if (!profile) return;
      setUsers((prev) => prev.map((u) => (u.id === userId ? dbToUser(profile) : u)));
      if (currentUserRef.current?.id === userId) {
        const updated = dbToUser(profile);
        setCurrentUser(updated);
        currentUserRef.current = updated;
      }
    };

    const handleUserOffline = async (payload: { id: string }) => {
      const userId = payload?.id;
      if (!userId) return;
      const { data: profile } = await supabase.from("profiles").select("*").eq("id", userId).single();
      if (!profile) return;
      setUsers((prev) => prev.map((u) => (u.id === userId ? dbToUser(profile) : u)));
      if (currentUserRef.current?.id === userId) {
        const updated = dbToUser(profile);
        setCurrentUser(updated);
        currentUserRef.current = updated;
      }
    };

    socket.on("message:new", handleNewMessage);
    socket.on("message:updated", handleUpdatedMessage);
    socket.on("profile:updated", handleProfileUpdated);
    socket.on("participant:changed", handleParticipantUpdate);
    socket.on("user:online", handleUserOnline);
    socket.on("user:offline", handleUserOffline);
    socket.on("typing", ({ userId }) => {
      if (!activeChatRef.current || !currentUserRef.current) return;
      setTypingUsers(prev => ({
        ...prev,
        [activeChatRef.current]: [...new Set([...(prev[activeChatRef.current] || []), userId])],
      }));
      setTimeout(() => {
        setTypingUsers(prev => ({
          ...prev,
          [activeChatRef.current]: (prev[activeChatRef.current] || []).filter((id: string) => id !== userId),
        }));
      }, 3000);
    });

    return () => {
      socket.off("message:new", handleNewMessage);
      socket.off("message:updated", handleUpdatedMessage);
      socket.off("profile:updated", handleProfileUpdated);
      socket.off("participant:changed", handleParticipantUpdate);
      socket.off("user:online", handleUserOnline);
      socket.off("user:offline", handleUserOffline);
      socket.off("typing");
    };
  }, [currentUser?.id, activeChatId, loadUserData]);

  // Join all chat rooms the user participates in so they receive real-time events
  // even when they're not currently viewing the chat.
  useEffect(() => {
    if (!currentUserRef.current) return;
    const socket = connectRealtime();

    const desired = new Set(chats.map((c) => c.id));
    // Join missing rooms
    for (const chatId of desired) {
      if (!joinedChatIdsRef.current.has(chatId)) {
        socket.emit("joinChat", chatId);
        joinedChatIdsRef.current.add(chatId);
      }
    }
    // Leave removed rooms
    for (const chatId of Array.from(joinedChatIdsRef.current)) {
      if (!desired.has(chatId)) {
        socket.emit("leaveChat", chatId);
        joinedChatIdsRef.current.delete(chatId);
      }
    }
  }, [chats]);

  // Load messages when chat selected
  useEffect(() => {
    if (activeChatId) loadChatMessages(activeChatId);
    else setMessages([]);
  }, [activeChatId, loadChatMessages]);

  // === Offline on close ===
  useEffect(() => {
    // Presence is managed by backend socket connect/disconnect.
    return () => {};
  }, []);

  // === AUTH ACTIONS ===
  const login = useCallback(async (email: string, password: string): Promise<boolean> => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) { toast.error(error.message); return false; }
    return true;
  }, []);

  const signup = useCallback(async (email: string, password: string, username: string, phone: string): Promise<boolean> => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { username, phone } },
    });
    if (error) {
      const msg = String((error as { message?: string }).message || "");
      const status = (error as { status?: number }).status;
      const isPhoneTaken =
        (status === 409 && /phone/i.test(msg)) || /phone number already exists/i.test(msg);
      if (isPhoneTaken) {
        // Explicit alert requested by project requirement for duplicate phone.
        window.alert("Phone number already exists");
        return false;
      }
      toast.error(msg || "Something went wrong");
      return false;
    }
    if (data.user) return true;
    return false;
  }, []);

  const logout = useCallback(async () => {
    disconnectRealtime();
    await supabase.auth.signOut();
    setCurrentUser(null);
    currentUserRef.current = null;
    setActiveChatId(null);
  }, [setActiveChatId]);

  const deleteAccount = useCallback(async () => {
    if (!currentUserRef.current) return;
    try {
      await supabase.rpc("delete_user_account");
      disconnectRealtime();
      await supabase.auth.signOut();
      setCurrentUser(null);
      currentUserRef.current = null;
      toast.success("Account deleted");
    } catch { toast.error("Failed to delete account"); }
  }, []);

  // === SETTINGS ===
  const setDarkMode = useCallback((v: boolean) => setDarkModeState(v), []);

  // === MESSAGE ACTIONS ===
  const sendMessage = useCallback(async (chatId: string, text: string, replyTo?: string) => {
    // Insert through backend raw endpoint and optimistically update local state.
    if (!currentUserRef.current || !text.trim()) return;
    const { data: msg, error } = await supabase.from("messages").insert({
      chat_id: chatId,
      sender_id: currentUserRef.current.id,
      text: text.trim(),
      reply_to_id: replyTo || null,
    }).select("*, message_reactions(id, user_id, emoji)").single();

    if (error) { toast.error("Failed to send"); return; }

    const newMsg = dbToMessage(msg);
    setMessages(prev => [...prev, newMsg]);
    setChats(prev => prev.map(c => c.id === chatId ? { ...c, lastMessage: newMsg, unreadCount: 0 } : c));
  }, []);

  const editMessage = useCallback(async (messageId: string, newText: string) => {
    try {
      const result = await apiRequest(`/api/messages/${messageId}`, {
        method: "PATCH",
        body: JSON.stringify({ text: newText, is_edited: true }),
      });
      if (!result || result.error) {
        toast.error(`Failed to edit message: ${result?.error || "unknown error"}`);
        return false;
      }
      const updated = result.message || result.data || result;
      const updatedMsg = dbToMessage(Array.isArray(updated) ? updated[0] : updated);
      setMessages(prev => prev.map(m => m.id === messageId ? updatedMsg : m));
      setChats(prev => prev.map(c => {
        if (c.lastMessage?.id !== messageId) return c;
        return { ...c, lastMessage: updatedMsg };
      }));
      return true;
    } catch (err) {
      console.error("editMessage error", err);
      toast.error("Failed to edit message: unexpected error");
      return false;
    }
  }, []);

  const deleteMessageForMe = useCallback(async (messageId: string) => {
    if (!currentUserRef.current) return;
    await supabase.from("message_deletions").insert({ message_id: messageId, user_id: currentUserRef.current.id });
    setMessages(prev => prev.filter(m => m.id !== messageId));
  }, []);

  const deleteMessageForEveryone = useCallback(async (messageId: string) => {
    await supabase.from("messages").update({ is_deleted_for_everyone: true }).eq("id", messageId);
    setMessages(prev => prev.filter(m => m.id !== messageId));
  }, []);

  const toggleStarMessage = useCallback(async (messageId: string) => {
    const msg = messages.find(m => m.id === messageId);
    if (!msg) return;
    await supabase.from("messages").update({ is_starred: !msg.starred }).eq("id", messageId);
    setMessages(prev => prev.map(m => m.id === messageId ? { ...m, starred: !m.starred } : m));
  }, [messages]);

  const addReaction = useCallback(async (messageId: string, emoji: string) => {
    if (!currentUserRef.current) return;
    const msg = messages.find(m => m.id === messageId);
    if (!msg) return;
    const userId = currentUserRef.current.id;
    const alreadyOnSameEmoji = msg.reactions[emoji]?.includes(userId);

    // One-reaction-only rule in UI:
    // user can keep a single active emoji per message.
    await supabase.from("message_reactions").delete().eq("message_id", messageId).eq("user_id", userId);

    // Toggle behavior: if user tapped the same emoji they already had, keep no reaction.
    if (!alreadyOnSameEmoji) {
      await supabase.from("message_reactions").insert({ message_id: messageId, user_id: userId, emoji });
    }

    // Optimistic local update while realtime event arrives.
    setMessages(prev => prev.map(m => {
      if (m.id !== messageId) return m;
      const cleaned: Record<string, string[]> = {};
      Object.entries(m.reactions).forEach(([em, ids]) => {
        const next = ids.filter(id => id !== userId);
        if (next.length > 0) cleaned[em] = next;
      });
      if (!alreadyOnSameEmoji) {
        cleaned[emoji] = [...(cleaned[emoji] || []), userId];
      }
      return { ...m, reactions: cleaned };
    }));
  }, [messages]);

  // === CHAT ACTIONS ===
  const togglePinChat = useCallback(async (chatId: string) => {
    if (!currentUserRef.current) return;
    const chat = chats.find(c => c.id === chatId);
    if (!chat) return;
    const isPinned = chat.pinnedBy.includes(currentUserRef.current.id);
    await supabase.from("chat_participants").update({ is_pinned: !isPinned })
      .eq("chat_id", chatId).eq("user_id", currentUserRef.current.id);
    setChats(prev => prev.map(c => {
      if (c.id !== chatId || !currentUserRef.current) return c;
      return { ...c, pinnedBy: isPinned ? c.pinnedBy.filter(id => id !== currentUserRef.current!.id) : [...c.pinnedBy, currentUserRef.current.id] };
    }));
  }, [chats]);

  const toggleBlockChat = useCallback(async (chatId: string) => {
    if (!currentUserRef.current) return;
    const chat = chats.find(c => c.id === chatId);
    if (!chat) return;
    const isBlocked = chat.blockedBy.includes(currentUserRef.current.id);
    await supabase.from("chat_participants").update({ is_blocked: !isBlocked })
      .eq("chat_id", chatId).eq("user_id", currentUserRef.current.id);
    setChats(prev => prev.map(c => {
      if (c.id !== chatId || !currentUserRef.current) return c;
      return { ...c, blockedBy: isBlocked ? c.blockedBy.filter(id => id !== currentUserRef.current!.id) : [...c.blockedBy, currentUserRef.current.id] };
    }));
  }, [chats]);

  const clearChat = useCallback(async (chatId: string) => {
    if (!currentUserRef.current) return;
    const chatMsgs = messages.filter(m => m.chatId === chatId);
    const insertions = chatMsgs.map(m => ({ message_id: m.id, user_id: currentUserRef.current!.id }));
    if (insertions.length > 0) {
      await supabase.from("message_deletions").upsert(insertions, { onConflict: "message_id,user_id" });
    }
    setMessages(prev => prev.filter(m => m.chatId !== chatId));
    setChats(prev => prev.map(c => c.id === chatId ? { ...c, lastMessage: undefined, unreadCount: 0 } : c));
  }, [messages]);

  const deleteChat = useCallback(async (chatId: string) => {
    if (!currentUserRef.current) return;
    const chat = chats.find(c => c.id === chatId);
    if (!chat) return;
    if (chat.type === "group") {
      // If group is already deleted, any remaining member can remove it from their own sidebar.
      if (chat.isDeleted) {
        await supabase.from("chat_participants").delete().eq("chat_id", chatId).eq("user_id", currentUserRef.current.id);
        setChats(prev => prev.filter(c => c.id !== chatId));
        setMessages(prev => prev.filter(m => m.chatId !== chatId));
        if (activeChatRef.current === chatId) setActiveChatId(null);
        return;
      }

      if (chat.groupAdmin !== currentUserRef.current.id) {
        toast.error("Only admin can delete group");
        return;
      }
      const text = `__SYS_GROUP_DELETED__:${currentUserRef.current.id}`;
      await supabase.from("messages").insert({ chat_id: chatId, sender_id: currentUserRef.current.id, text });
      await supabase.from("chats").update({
        is_deleted: true,
        deleted_by: currentUserRef.current.id,
      }).eq("id", chatId);
      // Keep deleted group visible until user explicitly removes it.
      setChats(prev => prev.map(c => c.id === chatId ? { ...c, isDeleted: true, deletedBy: currentUserRef.current!.id } : c));
      return;
    }

    await supabase.from("chat_participants").delete().eq("chat_id", chatId).eq("user_id", currentUserRef.current.id);
    setChats(prev => prev.filter(c => c.id !== chatId));
    setMessages(prev => prev.filter(m => m.chatId !== chatId));
    if (activeChatRef.current === chatId) setActiveChatId(null);
  }, [setActiveChatId, chats]);

  const archiveChat = useCallback(async (chatId: string) => {
    if (!currentUserRef.current) return;
    const chat = chats.find(c => c.id === chatId);
    if (!chat) return;
    const nextArchived = !chat.archived;
    const { error } = await supabase.from("chat_participants").update({ is_archived: nextArchived })
      .eq("chat_id", chatId).eq("user_id", currentUserRef.current.id);
    if (error) {
      toast.error("Failed to update archive");
      return;
    }
    const { data: row } = await supabase
      .from("chat_participants")
      .select("is_archived")
      .eq("chat_id", chatId)
      .eq("user_id", currentUserRef.current.id)
      .single();
    const archivedFromDb = !!row?.is_archived;
    setChats(prev => prev.map(c => c.id === chatId ? { ...c, archived: archivedFromDb } : c));
  }, [chats]);

  const markChatRead = useCallback(async (chatId: string) => {
    if (!currentUserRef.current) return;
    // Optimistically update local state
    setChats(prev => prev.map(c => c.id === chatId ? { ...c, unreadCount: 0 } : c));
    try {
      // When user opens a chat, mark incoming messages as seen.
      const incoming = messages.filter((m) => m.chatId === chatId && m.senderId !== currentUserRef.current!.id && m.status !== "seen");
      await Promise.all(incoming.map((m) => supabase.from("messages").update({ status: "seen" }).eq("id", m.id)));
      // Update local messages
      setMessages(prev => prev.map(m => incoming.some(im => im.id === m.id) ? { ...m, status: "seen" } : m));
      const socket = connectRealtime();
      incoming.forEach((m) => {
        socket.emit("message:status", { messageId: m.id, status: "seen" });
      });
    } catch (err) {
      console.error("Failed to mark chat read", err);
      // Local state is already set to 0, which is better than showing unread
    }
  }, [messages]);

  const renameContact = useCallback(async (chatId: string, alias: string) => {
    if (!currentUserRef.current) return;
    const chat = chats.find(c => c.id === chatId);
    if (!chat) return;

    if (chat.type === "individual") {
      const otherUserId = chat.participants.find(id => id !== currentUserRef.current!.id);
      if (otherUserId) {
        const existing = contacts.find(c => c.contact_user_id === otherUserId);
        if (existing) {
          await supabase.from("contacts").update({ alias }).eq("id", existing.id);
        } else {
          await supabase.from("contacts").insert({ user_id: currentUserRef.current.id, contact_user_id: otherUserId, alias });
        }
        setContacts(prev => {
          const idx = prev.findIndex(c => c.contact_user_id === otherUserId);
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = { ...copy[idx], alias };
            return copy;
          }
          return [...prev, { id: "", user_id: currentUserRef.current!.id, contact_user_id: otherUserId, alias }];
        });
      }
    }
    setChats(prev => prev.map(c => c.id === chatId ? { ...c, aliases: { ...c.aliases, [currentUserRef.current!.id]: alias } } : c));
  }, [chats, contacts]);

  // === CONTACT ACTIONS ===
  const addContact = useCallback(async (username: string, _phone: string) => {
    if (!currentUserRef.current) return;

    const { data: foundUser } = await supabase.from("profiles").select("*").ilike("username", username.trim()).maybeSingle();
    if (!foundUser) { toast.error("User not found. They need to sign up first."); return; }
    if (foundUser.id === currentUserRef.current.id) { toast.error("You can't add yourself"); return; }

    const existing = contacts.find(c => c.contact_user_id === foundUser.id);
    if (existing) { toast.error("Already in contacts"); return; }

    await supabase.from("contacts").insert({ user_id: currentUserRef.current.id, contact_user_id: foundUser.id });

    const existingChat = chats.find(c => c.type === "individual" && c.participants.includes(foundUser.id));
    if (!existingChat) {
      const { data: newChat } = await supabase.from("chats").insert({ type: "individual", created_by: currentUserRef.current.id }).select().single();
      if (newChat) {
        await supabase.from("chat_participants").insert([
          { chat_id: newChat.id, user_id: currentUserRef.current.id },
          { chat_id: newChat.id, user_id: foundUser.id },
        ]);
      }
    }

    await loadUserData(currentUserRef.current.id);
    toast.success("Contact added! 🎉");
  }, [contacts, chats, loadUserData]);

  const addContactByUserId = useCallback(async (contactUserId: string, alias?: string) => {
    if (!currentUserRef.current) return;
    if (!contactUserId) return;
    if (contactUserId === currentUserRef.current.id) { toast.error("You can't add yourself"); return; }
    const existing = contacts.find((c) => c.contact_user_id === contactUserId);
    if (existing) { toast.error("Already in contacts"); return; }

    await supabase.from("contacts").insert({
      user_id: currentUserRef.current.id,
      contact_user_id: contactUserId,
      alias: alias?.trim() || null,
    });
    await loadUserData(currentUserRef.current.id);
    toast.success("Contact added!");
  }, [contacts, loadUserData]);

  const deleteContact = useCallback(async (contactUserId: string) => {
    if (!currentUserRef.current) return;
    await supabase.from("contacts").delete().eq("user_id", currentUserRef.current.id).eq("contact_user_id", contactUserId);
    setContacts(prev => prev.filter(c => c.contact_user_id !== contactUserId));
    toast.success("Contact removed");
  }, []);

  const startIndividualChat = useCallback(async (otherUserId: string) => {
    if (!currentUserRef.current) return;

    const existingChat = chats.find(
      (c) => c.type === "individual" && c.participants.includes(otherUserId)
    );
    if (existingChat) {
      setActiveChatId(existingChat.id);
      await markChatRead(existingChat.id);
      return;
    }

    // Create an empty individual chat so the user can immediately start messaging.
    const { data: newChat } = await supabase
      .from("chats")
      .insert({ type: "individual", created_by: currentUserRef.current.id })
      .select()
      .single();

    if (!newChat) {
      toast.error("Failed to start chat");
      return;
    }

    await supabase.from("chat_participants").insert([
      { chat_id: newChat.id, user_id: currentUserRef.current.id },
      { chat_id: newChat.id, user_id: otherUserId },
    ]);

    await loadUserData(currentUserRef.current.id);
    setActiveChatId(newChat.id);
    await markChatRead(newChat.id);
  }, [chats, loadUserData, markChatRead, setActiveChatId]);

  // === GROUP ACTIONS ===
  const createGroup = useCallback(async (name: string, description: string, memberIds: string[]) => {
    if (!currentUserRef.current) return;
    if (monthlyGroupsCreated >= maxMonthlyGroups) {
      toast.error(`You reached your ${currentPlan} plan monthly limit (${maxMonthlyGroups} groups). Upgrade plan to create more.`);
      return;
    }
    const { data: newChat, error } = await supabase.from("chats").insert({
      type: "group", name, description, created_by: currentUserRef.current.id,
    }).select().single();
    if (error || !newChat) { toast.error(error?.message || "Failed to create group"); return; }

    const { error: participantsError } = await supabase.from("chat_participants").insert([
      { chat_id: newChat.id, user_id: currentUserRef.current.id, role: "admin" },
      ...memberIds.map(id => ({ chat_id: newChat.id, user_id: id, role: "member" })),
    ]);
    if (participantsError) {
      // Keep DB consistent: remove orphan chat if participants insert fails.
      await supabase.from("chats").delete().eq("id", newChat.id);
      toast.error(toFriendlyGroupCreationError(participantsError.message));
      await loadSubscriptionInfo();
      return;
    }

    await loadUserData(currentUserRef.current.id);
    await loadSubscriptionInfo();
    setActiveChatId(newChat.id);
    toast.success("Group created! 🎉");
  }, [loadUserData, loadSubscriptionInfo, maxMonthlyGroups, monthlyGroupsCreated, currentPlan, setActiveChatId]);

  const changePlan = useCallback(async (planName: string) => {
    const data = await apiRequest("/api/subscription/upgrade", {
      method: "POST",
      body: JSON.stringify({ plan_name: planName }),
    });
    if (data?.error) {
      toast.error(data.error);
      return;
    }
    setCurrentPlan(data.currentPlan || planName);
    setMonthlyGroupsCreated(data.monthlyGroupsCreated || 0);
    setMaxMonthlyGroups(data.maxMonthlyGroups || 3);
    setCurrentUser((prev) => prev ? ({ ...prev, currentPlan: data.currentPlan || planName }) : prev);
    currentUserRef.current = currentUserRef.current ? ({ ...currentUserRef.current, currentPlan: data.currentPlan || planName }) : null;
    toast.success(`Plan updated to ${data.currentPlan || planName}`);
  }, []);

  const addGroupMember = useCallback(async (chatId: string, userId: string) => {
    if (!currentUserRef.current) return;
    await supabase.from("chat_participants").insert({ chat_id: chatId, user_id: userId, role: "member" });
    await supabase.from("messages").insert({
      chat_id: chatId,
      sender_id: currentUserRef.current.id,
      text: `__SYS_ADD_MEMBER__:${userId}`,
    });
    if (currentUserRef.current) await loadUserData(currentUserRef.current.id);
  }, [loadUserData]);

  const removeGroupMember = useCallback(async (chatId: string, userId: string) => {
    await supabase.from("chat_participants").delete().eq("chat_id", chatId).eq("user_id", userId);
    if (currentUserRef.current) await loadUserData(currentUserRef.current.id);
  }, [loadUserData]);

  const leaveGroup = useCallback(async (chatId: string) => {
    if (!currentUserRef.current) return;
    const leavingUser = currentUserRef.current;
    const leftText = `${leavingUser.username} left the group`;

    // Post a visible leave event in the group before removing membership.
    await supabase.from("messages").insert({
      chat_id: chatId,
      sender_id: leavingUser.id,
      text: leftText,
    });

    // Keep membership row but mark as left, so chat remains visible (WhatsApp-like).
    await supabase.from("chat_participants").update({ left_at: new Date().toISOString() })
      .eq("chat_id", chatId).eq("user_id", currentUserRef.current.id);

    await loadUserData(currentUserRef.current.id);
    toast.success("Left group");
  }, [setActiveChatId]);

  const updateGroupInfo = useCallback(async (chatId: string, name: string, description: string) => {
    await supabase.from("chats").update({ name, description }).eq("id", chatId);
    setChats(prev => prev.map(c => c.id === chatId ? { ...c, name, description } : c));
  }, []);

  const updateGroupSettings = useCallback(async (
    chatId: string,
    messagePermission: "everyone" | "admins_only",
    memberManagement: "admins_only" | "everyone"
  ) => {
    await supabase.from("chats").update({
      message_permission: messagePermission,
      member_management: memberManagement,
    }).eq("id", chatId);
    setChats(prev => prev.map(c => c.id === chatId ? { ...c, messagePermission, memberManagement } : c));
  }, []);

  // === PROFILE ===
  const updateProfile = useCallback(async (updates: Partial<User>) => {
    if (!currentUserRef.current) return;
    const dbUpdates: any = {};
    if (updates.about !== undefined) dbUpdates.about = updates.about;
    if (updates.avatar !== undefined) dbUpdates.avatar_url = updates.avatar;
    if (updates.username !== undefined) dbUpdates.username = updates.username;
    if (updates.phone !== undefined) dbUpdates.phone = updates.phone;

    await supabase.from("profiles").update(dbUpdates).eq("id", currentUserRef.current.id);
    const updated = { ...currentUserRef.current, ...updates };
    setCurrentUser(updated);
    currentUserRef.current = updated;
    setUsers(prev => prev.map(u => u.id === updated.id ? updated : u));
  }, []);

  // === HELPERS ===
  const getOtherUser = useCallback((chat: Chat) => {
    if (!currentUserRef.current) return undefined;
    const otherId = chat.participants.find(id => id !== currentUserRef.current!.id);
    return users.find(u => u.id === otherId);
  }, [users]);

  const getChatName = useCallback((chat: Chat) => {
    if (!currentUserRef.current) return "";
    if (chat.type === "group") return chat.name || "Group";
    const alias = chat.aliases[currentUserRef.current.id];
    const otherUserId = chat.participants.find((id: string) => id !== currentUserRef.current!.id);
    const other = getOtherUser(chat);

    if (!otherUserId || !other) return "Unknown";

    // WhatsApp-like behavior:
    // - If the person is saved in Contacts, show their username (or alias).
    // - If not saved, show their phone number.
    const isInContacts = contacts.some((c) => c.contact_user_id === otherUserId);
    if (isInContacts) return alias || other.username || "Unknown";
    return other.phone || other.username || "Unknown";
  }, [getOtherUser, contacts]);

  const getChatAvatar = useCallback((chat: Chat) => {
    if (chat.type === "group") return chat.avatar || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(chat.name || "G")}&backgroundColor=6c5ce7`;
    const other = getOtherUser(chat);
    return other?.avatar || "";
  }, [getOtherUser]);

  const getChatMessages = useCallback((chatId: string) => {
    return messages.filter(m => m.chatId === chatId && !m.deletedForMe && !m.deletedForEveryone)
      .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  }, [messages]);

  const sendTypingIndicator = useCallback((chatId: string) => {
    if (!currentUserRef.current) return;
    const socket = connectRealtime();
    socket.emit("typing", { chatId });
  }, []);

  return (
    <ChatContext.Provider value={{
      currentUser, users, chats, messages, contacts, darkMode, notificationsEnabled, soundEnabled,
      loading, typingUsers, currentPlan, monthlyGroupsCreated, maxMonthlyGroups, availablePlans,
      login, signup, logout, deleteAccount,
      setDarkMode, setNotificationsEnabled, setSoundEnabled,
      sendMessage, editMessage, deleteMessageForMe, deleteMessageForEveryone,
      togglePinChat, toggleBlockChat, clearChat, deleteChat, archiveChat, renameContact,
      toggleStarMessage, addReaction, createGroup, changePlan, addContact, addContactByUserId, deleteContact,
      startIndividualChat,
      addGroupMember, removeGroupMember, leaveGroup, updateGroupInfo, updateGroupSettings,
      markChatRead, updateProfile, activeChatId, setActiveChatId,
      getOtherUser, getChatName, getChatAvatar, getChatMessages, sendTypingIndicator,
    }}>
      {children}
    </ChatContext.Provider>
  );
};
