export interface User {
  id: string;
  username: string;
  email?: string;
  currentPlan?: string;
  phone: string;
  avatar: string;
  about: string;
  online: boolean;
  lastSeen: Date;
}

export interface Message {
  id: string;
  chatId: string;
  senderId: string;
  text: string;
  timestamp: Date;
  status: "sent" | "delivered" | "seen";
  edited: boolean;
  deletedForMe: boolean;
  deletedForEveryone: boolean;
  replyTo?: string;
  reactions: Record<string, string[]>;
  starred: boolean;
  forwarded: boolean;
}

export interface Chat {
  id: string;
  type: "individual" | "group";
  participants: string[];
  name?: string;
  description?: string;
  avatar?: string;
  pinnedBy: string[];
  blockedBy: string[];
  archived: boolean;
  unreadCount: number;
  lastMessage?: Message;
  createdAt: Date;
  aliases: Record<string, string>;
  groupAdmin?: string;
  messagePermission?: "everyone" | "admins_only";
  memberManagement?: "admins_only" | "everyone";
  isDeleted?: boolean;
  deletedBy?: string | null;
  leftAt?: Date | null;
}

export interface Contact {
  id: string;
  user_id: string;
  contact_user_id: string;
  alias: string | null;
}

export interface AppState {
  currentUser: User | null;
  users: User[];
  chats: Chat[];
  messages: Message[];
  darkMode: boolean;
  notificationsEnabled: boolean;
  soundEnabled: boolean;
}
