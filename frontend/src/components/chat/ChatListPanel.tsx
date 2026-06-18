import { useState, useMemo } from "react";
import { useChatContext } from "@/context/ChatContext";
import { Chat } from "@/types/chat";
import { Search, Pin, UserPlus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { formatDistanceToNow } from "date-fns";
import { motion, AnimatePresence } from "framer-motion";
import { Check, CheckCheck } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

interface ChatListProps {
  filter: "chats" | "groups" | "contacts" | "archived";
}

const ChatListPanel = ({ filter }: ChatListProps) => {
  const {
    chats, currentUser, activeChatId, setActiveChatId, getChatName, getChatAvatar, getOtherUser,
    users, markChatRead, addContact, contacts, deleteContact, startIndividualChat
  } = useChatContext();
  const [search, setSearch] = useState("");
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [newContactName, setNewContactName] = useState("");
  const [newContactPhone, setNewContactPhone] = useState("");

  const filtered = useMemo(() => {
    let list = chats;

    if (filter === "archived") {
      list = list.filter(c => c.archived);
    } else {
      list = list.filter(c => !c.archived);
      if (filter === "groups") list = list.filter(c => c.type === "group");
      else if (filter === "chats") list = list.filter(c => c.type === "individual");
      else if (filter === "contacts") return [];
    }

    if (search) {
      const q = search.toLowerCase();
      list = list.filter(c => getChatName(c).toLowerCase().includes(q));
    }

    return list.sort((a, b) => {
      const aPinned = currentUser ? a.pinnedBy.includes(currentUser.id) : false;
      const bPinned = currentUser ? b.pinnedBy.includes(currentUser.id) : false;
      if (aPinned && !bPinned) return -1;
      if (!aPinned && bPinned) return 1;
      const aTime = a.lastMessage?.timestamp.getTime() || a.createdAt.getTime();
      const bTime = b.lastMessage?.timestamp.getTime() || b.createdAt.getTime();
      return bTime - aTime;
    });
  }, [chats, filter, search, currentUser, getChatName]);

  const contactUsers = useMemo(() => {
    if (filter !== "contacts") return [];
    const contactUserIds = contacts.map(c => c.contact_user_id);
    const q = search.toLowerCase();
    return users.filter(u =>
      contactUserIds.includes(u.id) && u.username.toLowerCase().includes(q)
    );
  }, [filter, users, contacts, search]);
  const contactAliasByUserId = useMemo(() => {
    const m = new Map<string, string>();
    contacts.forEach((c) => { if (c.alias) m.set(c.contact_user_id, c.alias); });
    return m;
  }, [contacts]);

  const handleClickChat = (chat: Chat) => {
    setActiveChatId(chat.id);
    markChatRead(chat.id);
  };

  const handleAddContact = async () => {
    if (!newContactName.trim()) { toast.error("Username is required"); return; }
    await addContact(newContactName.trim(), newContactPhone.trim());
    setAddContactOpen(false);
    setNewContactName("");
    setNewContactPhone("");
  };

  const getContactLastMessage = (userId: string) => {
    const chat = chats.find(c => c.type === "individual" && c.participants.includes(userId));
    return chat?.lastMessage;
  };

  const placeholder = filter === "groups" ? "Search groups" : filter === "contacts" ? "Search contacts" : filter === "archived" ? "Search archived" : "Search chats";

  return (
    <div className="flex flex-col h-full">
      <div className="p-3 space-y-2">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input placeholder={placeholder} value={search} onChange={e => setSearch(e.target.value)}
            className="pl-9 h-9 text-sm bg-muted/50 border-0" />
        </div>
        {filter === "contacts" && (
          <Dialog open={addContactOpen} onOpenChange={setAddContactOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" size="sm" className="w-full gap-2 text-xs">
                <UserPlus className="w-3.5 h-3.5" /> Add New Contact
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-sm">
              <DialogHeader><DialogTitle className="font-display">Add Contact</DialogTitle></DialogHeader>
              <div className="space-y-4 pt-2">
                <div>
                  <Label className="text-sm">Username *</Label>
                  <Input value={newContactName} onChange={e => setNewContactName(e.target.value)} placeholder="Enter their username" className="mt-1" />
                  <p className="text-[10px] text-muted-foreground mt-1">The user must have an account on ConvoCore</p>
                </div>
                <div>
                  <Label className="text-sm">Phone Number <span className="text-muted-foreground">(optional)</span></Label>
                  <Input value={newContactPhone} onChange={e => setNewContactPhone(e.target.value)} placeholder="03XXXXXXXXX" className="mt-1" />
                </div>
                <Button className="w-full gradient-primary text-primary-foreground border-0" onClick={handleAddContact}>
                  Add Contact
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        )}
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin">
        <AnimatePresence>
          {filter === "contacts" ? (
            contactUsers.length > 0 ? contactUsers.map(user => {
              const lastMsg = getContactLastMessage(user.id);
              return (
                <motion.div key={user.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                  className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50 cursor-pointer transition-colors group"
                  onClick={() => {
                    startIndividualChat(user.id);
                  }}>
                  <div className="relative">
                    <img src={user.avatar} alt="" className="w-10 h-10 rounded-full" />
                    {user.online && <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-online border-2 border-background" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <p className="font-medium text-sm truncate">{contactAliasByUserId.get(user.id) || user.username}</p>
                      <div className="flex items-center gap-1">
                        {user.online ? (
                          <span className="text-[10px] text-online font-medium">Online</span>
                        ) : (
                          <span className="text-[10px] text-muted-foreground">
                            {formatDistanceToNow(user.lastSeen, { addSuffix: true })}
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {lastMsg?.text || "No messages yet"}
                    </p>
                  </div>
                  <button
                    className="opacity-0 group-hover:opacity-100 transition-opacity p-1 hover:bg-destructive/10 rounded"
                    onClick={(e) => { e.stopPropagation(); deleteContact(user.id); }}
                    title="Remove contact"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-destructive" />
                  </button>
                </motion.div>
              );
            }) : (
              <div className="text-center text-muted-foreground text-sm py-10">
                {contacts.length === 0 ? "No contacts yet. Add one!" : "No contacts found"}
              </div>
            )
          ) : (
            filtered.map(chat => {
              const isPinned = currentUser ? chat.pinnedBy.includes(currentUser.id) : false;
              const otherUser = chat.type === "individual" ? getOtherUser(chat) : null;
              const isOnline = otherUser?.online;
              const lastMsg = chat.lastMessage;
              const isActive = chat.id === activeChatId;

              return (
                <motion.div key={chat.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                  className={`flex items-center gap-3 px-4 py-3 cursor-pointer transition-colors border-l-2 ${isActive ? "bg-primary/10 border-l-primary" : "border-l-transparent hover:bg-muted/50"}`}
                  onClick={() => handleClickChat(chat)}>
                  <div className="relative flex-shrink-0">
                    <img src={getChatAvatar(chat)} alt="" className="w-11 h-11 rounded-full" />
                    {isOnline && <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-online border-2 border-background" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <p className="font-medium text-sm truncate flex items-center gap-1">
                        {getChatName(chat)}
                        {isPinned && <Pin className="w-3 h-3 text-muted-foreground" />}
                      </p>
                      {lastMsg && (
                        <span className="text-[10px] text-muted-foreground flex-shrink-0">
                          {formatDistanceToNow(lastMsg.timestamp, { addSuffix: false })}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between mt-0.5">
                      <p className="text-xs text-muted-foreground truncate max-w-[180px] flex items-center gap-1">
                        {lastMsg && lastMsg.senderId === currentUser?.id && (
                          lastMsg.status === "seen"
                            ? <CheckCheck className="w-3 h-3 text-sky-500 flex-shrink-0" />
                            : lastMsg.status === "delivered"
                              ? <CheckCheck className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                              : <Check className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                        )}
                        {lastMsg?.text || "No messages yet"}
                      </p>
                      {chat.unreadCount > 0 && (
                        <span className="w-5 h-5 rounded-full gradient-primary text-primary-foreground text-[10px] flex items-center justify-center font-bold flex-shrink-0">
                          {chat.unreadCount}
                        </span>
                      )}
                    </div>
                    {/* Online/Offline status for individual chats */}
                    {chat.type === "individual" && otherUser && (
                      <p className="text-[10px] mt-0.5">
                        {isOnline ? (
                          <span className="text-online">● Online</span>
                        ) : (
                          <span className="text-muted-foreground">Last seen {formatDistanceToNow(otherUser.lastSeen, { addSuffix: true })}</span>
                        )}
                      </p>
                    )}
                  </div>
                </motion.div>
              );
            })
          )}
        </AnimatePresence>

        {filtered.length === 0 && filter !== "contacts" && (
          <div className="text-center text-muted-foreground text-sm py-10">No {filter} found</div>
        )}
      </div>
    </div>
  );
};

export default ChatListPanel;
