import { useState, useRef, useEffect, useCallback } from "react";
import { useChatContext } from "@/context/ChatContext";
import { Message } from "@/types/chat";
import { motion, AnimatePresence } from "framer-motion";
import {
  Send, Smile, ArrowDown, Search, MoreVertical, Phone, Video,
  Pin, Ban, Trash2, Edit3, Reply, Forward, Copy, Check, CheckCheck, X, Info, UserCircle, UserPlus, Users
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import EmojiPicker from "emoji-picker-react";
import { format, formatDistanceToNow } from "date-fns";
import { toast } from "sonner";

const ChatWindow = () => {
  const {
    activeChatId, chats, currentUser, getChatName, getChatAvatar, getOtherUser, getChatMessages,
    sendMessage, editMessage, deleteMessageForMe, deleteMessageForEveryone,
    togglePinChat, toggleBlockChat, clearChat, deleteChat, addReaction, renameContact,
    users, contacts, archiveChat, typingUsers, sendTypingIndicator, leaveGroup, addContactByUserId,
    removeGroupMember, updateGroupSettings, addGroupMember, updateGroupInfo
  } = useChatContext();

  const [text, setText] = useState("");
  const [showEmoji, setShowEmoji] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMsg, setEditingMsg] = useState<Message | null>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [profileOpen, setProfileOpen] = useState(false);
  const [addMembersOpen, setAddMembersOpen] = useState(false);
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [newContactName, setNewContactName] = useState("");
  const [newContactPhone, setNewContactPhone] = useState("");
  const [newMemberId, setNewMemberId] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const chat = chats.find(c => c.id === activeChatId);
  const messages = activeChatId ? getChatMessages(activeChatId) : [];
  const otherUser = chat?.type === "individual" ? getOtherUser(chat) : null;
  const isBlocked = chat && currentUser ? chat.blockedBy.includes(currentUser.id) : false;
  const isPinned = chat && currentUser ? chat.pinnedBy.includes(currentUser.id) : false;
  const currentTyping = activeChatId ? (typingUsers[activeChatId] || []) : [];
  const isGroupAdmin = chat?.type === "group" && !!currentUser && chat.groupAdmin === currentUser.id;
  const groupDeletedByUser = chat?.deletedBy ? users.find(u => u.id === chat.deletedBy) : null;
  const canCurrentUserSendInGroup = chat?.type === "group"
    ? (!chat.isDeleted && !chat.leftAt && (chat.messagePermission !== "admins_only" || !!isGroupAdmin))
    : true;
  const otherUserId = chat?.type === "individual" ? chat.participants.find((id) => id !== currentUser?.id) : null;
  const isUnknownContact = !!otherUserId && !contacts.some((c) => c.contact_user_id === otherUserId);
  const addableMembers = chat?.type === "group"
    ? contacts
      .map((c) => users.find((u) => u.id === c.contact_user_id))
      .filter(Boolean)
      .filter((u: any) =>
        u.id !== currentUser?.id &&
        !chat.participants.includes(u.id) &&
        u.username.toLowerCase().includes(memberSearch.toLowerCase())
      )
    : [];

  const visibleMessages = chat?.type === "group" && chat.isDeleted
    ? messages.filter((m) => m.text.startsWith("__SYS_GROUP_DELETED__:") || /group deleted by admin/i.test(m.text)).slice(-1)
    : messages;

  const filteredMessages = searchQuery
    ? visibleMessages.filter(m => m.text.toLowerCase().includes(searchQuery.toLowerCase()))
    : visibleMessages;

  const getUserDisplay = useCallback((userId: string | undefined) => {
    if (!userId) return "";
    if (userId === currentUser?.id) return currentUser?.username || "";
    const u = users.find((x) => x.id === userId);
    if (!u) return "";
    const isSaved = contacts.some((c) => c.contact_user_id === userId);
    return isSaved ? u.username : (u.phone || u.username);
  }, [contacts, currentUser?.id, currentUser?.username, users]);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => { scrollToBottom(); }, [messages.length, scrollToBottom]);

  const handleScroll = () => {
    if (!scrollRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
    setShowScrollBtn(scrollHeight - scrollTop - clientHeight > 100);
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setText(e.target.value);
    if (activeChatId) {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        sendTypingIndicator(activeChatId);
      }, 300);
    }
  };

  const handleSend = async () => {
    if (!text.trim() || !activeChatId || isBlocked) return;
    if (editingMsg) {
      console.log("handleSend editing", editingMsg.id, text);
      const success = await editMessage(editingMsg.id, text);
      console.log("handleSend edit success", success);
      if (success) {
        setEditingMsg(null);
        setText("");
        setShowEmoji(false);
      }
    } else {
      sendMessage(activeChatId, text, replyTo?.id);
      setReplyTo(null);
      setText("");
      setShowEmoji(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  if (!chat || !activeChatId) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-chat-bg chat-pattern">
        <div className="w-20 h-20 rounded-2xl gradient-primary flex items-center justify-center mb-4 animate-float">
          <Send className="w-8 h-8 text-primary-foreground" />
        </div>
        <h2 className="text-xl font-bold font-display mb-2">CONVOCORE</h2>
        <p className="text-muted-foreground text-sm">Where every word finds its center!</p>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-full bg-chat-bg">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card/80 backdrop-blur-sm">
        <div className="flex items-center gap-3 cursor-pointer" onClick={() => setProfileOpen(true)}>
          <img src={getChatAvatar(chat)} alt="" className="w-9 h-9 rounded-full" />
          <div>
            <p className="font-semibold text-sm">{getChatName(chat)}</p>
            <p className="text-xs text-muted-foreground">
              {currentTyping.length > 0 ? (
                <span className="text-primary animate-pulse">typing...</span>
              ) : chat.type === "group"
                ? (chat.isDeleted
                  ? `Group deleted${groupDeletedByUser ? ` by ${groupDeletedByUser.username}` : ""}`
                  : `${chat.participants.length} members`)
                : otherUser?.online
                  ? <span className="text-online">Online</span>
                  : otherUser
                    ? `Last seen ${formatDistanceToNow(otherUser.lastSeen, { addSuffix: true })}`
                    : "Offline"
              }
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setSearchOpen(!searchOpen)}>
            <Search className="w-4 h-4" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8"><MoreVertical className="w-4 h-4" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onClick={() => setProfileOpen(true)}>
                <UserCircle className="w-3.5 h-3.5 mr-2" />View Profile
              </DropdownMenuItem>
              {chat.type === "group" && isGroupAdmin && !chat.isDeleted && (
                <DropdownMenuItem onClick={() => { setSelectedMemberIds([]); setMemberSearch(""); setAddMembersOpen(true); }}>
                  <UserPlus className="w-3.5 h-3.5 mr-2" />Add Members
                </DropdownMenuItem>
              )}
              {chat.type === "individual" && otherUserId && isUnknownContact && (
                <DropdownMenuItem onClick={() => { setNewContactName(""); setNewContactPhone(otherUser?.phone || ""); setAddContactOpen(true); }}>
                  <UserPlus className="w-3.5 h-3.5 mr-2" />Add to contacts
                </DropdownMenuItem>
              )}
              {(chat.type !== "group" || isGroupAdmin) && !chat.isDeleted && (
                <DropdownMenuItem onClick={() => { setRenameOpen(true); setRenameValue(getChatName(chat)); }}>
                  <Edit3 className="w-3.5 h-3.5 mr-2" />{chat.type === "group" ? "Rename Group" : "Rename Contact"}
                </DropdownMenuItem>
              )}
              {!chat.isDeleted && <DropdownMenuItem onClick={() => togglePinChat(chat.id)}>
                <Pin className="w-3.5 h-3.5 mr-2" />
                {chat.type === "group"
                  ? (isPinned ? "Unpin Group" : "Pin Group")
                  : (isPinned ? "Unpin Chat" : "Pin Chat")}
              </DropdownMenuItem>}
              {!chat.isDeleted && <DropdownMenuItem onClick={() => archiveChat(chat.id)}>
                {chat.type === "group"
                  ? (chat.archived ? "Unarchive Group" : "Archive Group")
                  : (chat.archived ? "Unarchive Chat" : "Archive Chat")}
              </DropdownMenuItem>}
              {chat.type === "group" && !chat.isDeleted && (
                <DropdownMenuItem onClick={() => leaveGroup(chat.id)}>
                  <Users className="w-3.5 h-3.5 mr-2" />Leave Group
                </DropdownMenuItem>
              )}
              {!chat.isDeleted && <><DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => { toggleBlockChat(chat.id); toast.info(isBlocked ? "Unblocked" : "Blocked"); }}>
                  <Ban className="w-3.5 h-3.5 mr-2" />{isBlocked ? "Unblock" : "Block"}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => { clearChat(chat.id); toast.success("Chat cleared"); }}>
                  Clear Chat
                </DropdownMenuItem>
                <DropdownMenuItem className="text-destructive" onClick={() => { deleteChat(chat.id); toast.success(chat.type === "group" ? "Group deleted" : "Chat deleted"); }}>
                  <Trash2 className="w-3.5 h-3.5 mr-2" />{chat.type === "group" ? "Delete Group" : "Delete Chat"}
                </DropdownMenuItem>
              </>}
              {chat.type === "group" && chat.isDeleted && (
                <DropdownMenuItem className="text-destructive" onClick={() => { deleteChat(chat.id); toast.success("Group removed"); }}>
                  <Trash2 className="w-3.5 h-3.5 mr-2" />Remove Group
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <Dialog open={addMembersOpen} onOpenChange={setAddMembersOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle className="font-display">Add Members</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Input value={memberSearch} onChange={(e) => setMemberSearch(e.target.value)} placeholder="Search contacts..." className="h-8 text-sm" />
            <div className="max-h-52 overflow-y-auto space-y-1 scrollbar-thin">
              {addableMembers.map((u: any) => (
                <label key={u.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-muted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedMemberIds.includes(u.id)}
                    onChange={(e) => setSelectedMemberIds((prev) => e.target.checked ? [...prev, u.id] : prev.filter((id) => id !== u.id))}
                  />
                  <img src={u.avatar} alt="" className="w-7 h-7 rounded-full" />
                  <span className="text-sm truncate">{u.username}</span>
                </label>
              ))}
              {addableMembers.length === 0 && <p className="text-xs text-muted-foreground text-center py-3">No contacts available to add.</p>}
            </div>
            <Button className="w-full gradient-primary text-primary-foreground border-0" onClick={async () => {
              await Promise.all(selectedMemberIds.map((id) => addGroupMember(chat.id, id)));
              setAddMembersOpen(false);
              toast.success("Members added");
            }}>
              Done
            </Button>
          </div>
        </DialogContent>
      </Dialog>


      {/* Search bar */}
      <AnimatePresence>
        {searchOpen && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            className="border-b border-border bg-card/50 overflow-hidden">
            <div className="flex items-center gap-2 p-2">
              <Input placeholder="Search in chat..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                className="h-8 text-sm" autoFocus />
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => { setSearchOpen(false); setSearchQuery(""); }}>
                <X className="w-4 h-4" />
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Rename Contact Dialog */}
      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle className="font-display">{chat.type === "group" ? "Rename Group" : "Rename Contact"}</DialogTitle></DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="flex items-center gap-3">
              <img src={getChatAvatar(chat)} alt="" className="w-12 h-12 rounded-full ring-2 ring-primary/20" />
              <div>
                <p className="font-semibold text-sm">{chat.type === "group" ? chat.name : otherUser?.username}</p>
                <p className="text-xs text-muted-foreground">Set a custom display name</p>
              </div>
            </div>
            <Separator />
            <div>
              <Label className="text-sm">Display Name</Label>
              <Input value={renameValue} onChange={e => setRenameValue(e.target.value)} placeholder="Enter alias..." className="mt-1" autoFocus />
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setRenameOpen(false)}>Cancel</Button>
              <Button className="flex-1 gradient-primary text-primary-foreground border-0" onClick={() => {
                if (chat.type === "group") updateGroupInfo(chat.id, renameValue, chat.description || "");
                else renameContact(chat.id, renameValue);
                setRenameOpen(false);
                toast.success(chat.type === "group" ? "Group renamed!" : "Contact renamed!");
              }}>Save</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={addContactOpen} onOpenChange={setAddContactOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle className="font-display">Add Contact</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-sm">Name *</Label>
              <Input value={newContactName} onChange={(e) => setNewContactName(e.target.value)} placeholder="Enter display name" className="mt-1" />
            </div>
            <div>
              <Label className="text-sm">Phone Number</Label>
              <Input value={newContactPhone} onChange={(e) => setNewContactPhone(e.target.value)} className="mt-1" />
            </div>
            <Button className="w-full gradient-primary text-primary-foreground border-0" onClick={async () => {
              if (!otherUserId) return;
              if (!newContactName.trim()) { toast.error("Name is required"); return; }
              await addContactByUserId(otherUserId, newContactName.trim());
              setAddContactOpen(false);
            }}>
              Save Contact
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Profile Dialog */}
      <Dialog open={profileOpen} onOpenChange={setProfileOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle className="font-display">{chat.type === "group" ? "Group Info" : "Contact Info"}</DialogTitle></DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="flex flex-col items-center text-center">
              <img src={getChatAvatar(chat)} alt="" className="w-20 h-20 rounded-full ring-4 ring-primary/20 mb-3" />
              <p className="font-bold text-lg font-display">{chat.type === "group" ? chat.name : otherUser?.username}</p>
              {otherUser && (
                <p className="text-sm text-muted-foreground flex items-center gap-1 mt-1">
                  {otherUser.online
                    ? <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-online" /> Online</span>
                    : `Last seen ${format(otherUser.lastSeen, "PPp")}`}
                </p>
              )}
              {chat.type === "group" && <p className="text-sm text-muted-foreground mt-1">{chat.participants.length} members</p>}
            </div>
            <Separator />
            {chat.type === "individual" && otherUser && (
              <div className="space-y-3">
                <div>
                  <Label className="text-xs text-muted-foreground flex items-center gap-1"><Phone className="w-3 h-3" /> Phone</Label>
                  <p className="text-sm mt-0.5 font-medium">{otherUser.phone}</p>
                </div>
                <div>
                  <Label className="text-xs text-muted-foreground flex items-center gap-1"><Info className="w-3 h-3" /> About</Label>
                  <p className="text-sm mt-0.5">{otherUser.about}</p>
                </div>
              </div>
            )}
            {chat.type === "group" && (
              <div className="space-y-3">
                {isGroupAdmin && !chat.isDeleted && (
                  <div className="space-y-2 rounded-lg border border-border p-3">
                    <Label className="text-xs text-muted-foreground">Group Settings</Label>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs">Who can send messages</span>
                        <select
                          className="text-xs bg-background border border-border rounded px-2 py-1"
                          value={chat.messagePermission || "everyone"}
                          onChange={(e) => updateGroupSettings(chat.id, e.target.value as "everyone" | "admins_only", chat.memberManagement || "admins_only")}
                        >
                          <option value="everyone">Everyone</option>
                          <option value="admins_only">Admins only</option>
                        </select>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs">Who can remove members</span>
                        <select
                          className="text-xs bg-background border border-border rounded px-2 py-1"
                          value={chat.memberManagement || "admins_only"}
                          onChange={(e) => updateGroupSettings(chat.id, chat.messagePermission || "everyone", e.target.value as "admins_only" | "everyone")}
                        >
                          <option value="admins_only">Admins only</option>
                          <option value="everyone">Everyone</option>
                        </select>
                      </div>
                    </div>
                  </div>
                )}
                {chat.description && (
                  <div>
                    <Label className="text-xs text-muted-foreground flex items-center gap-1"><Info className="w-3 h-3" /> Description</Label>
                    <p className="text-sm mt-0.5">{chat.description}</p>
                  </div>
                )}
                <div>
                  <Label className="text-xs text-muted-foreground mb-2 block">Members</Label>
                  {isGroupAdmin && !chat.isDeleted && (
                    <div className="mb-2 space-y-2">
                      <Input
                        value={memberSearch}
                        onChange={(e) => setMemberSearch(e.target.value)}
                        placeholder="Search contacts..."
                        className="h-8 text-xs"
                      />
                      <div className="max-h-40 overflow-y-auto space-y-1 scrollbar-thin">
                        {contacts
                          .map((c) => users.find((u) => u.id === c.contact_user_id))
                          .filter(Boolean)
                          .filter((u: any) => u.id !== currentUser?.id && !chat.participants.includes(u.id))
                          .filter((u: any) => u.username.toLowerCase().includes(memberSearch.toLowerCase()))
                          .map((u: any) => (
                            <button
                              key={u.id}
                              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-muted text-left"
                              onClick={async () => { await addGroupMember(chat.id, u.id); }}
                            >
                              <img src={u.avatar} alt="" className="w-6 h-6 rounded-full" />
                              <span className="text-xs flex-1 truncate">{u.username}</span>
                            </button>
                          ))}
                        {contacts.length === 0 && (
                          <p className="text-[11px] text-muted-foreground text-center py-3">No contacts. Add contacts first.</p>
                        )}
                      </div>
                    </div>
                  )}
                  <div className="space-y-2 max-h-48 overflow-y-auto scrollbar-thin">
                    {chat.participants.map(pid => {
                      const u = users.find(u => u.id === pid);
                      return u ? (
                        <div key={pid} className="flex items-center gap-3 px-2 py-1.5 rounded-lg hover:bg-muted/50 transition-colors">
                          <div className="relative">
                            <img src={u.avatar} alt="" className="w-8 h-8 rounded-full" />
                            {u.online && <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-online border border-background" />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium truncate">{u.username}</p>
                            <p className="text-[10px] text-muted-foreground truncate">{u.about}</p>
                          </div>
                          {pid === chat.groupAdmin && (
                            <span className="text-[10px] font-medium text-primary bg-primary/10 px-2 py-0.5 rounded-full">Admin</span>
                          )}
                          {chat.type === "group" && !chat.isDeleted && pid !== currentUser?.id && (
                            (chat.memberManagement === "everyone" || isGroupAdmin) ? (
                              <button
                                className="text-[10px] text-destructive hover:underline"
                                onClick={() => removeGroupMember(chat.id, pid)}
                              >
                                Remove
                              </button>
                            ) : null
                          )}
                        </div>
                      ) : null;
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Messages */}
      <div ref={scrollRef} onScroll={handleScroll}
        className="flex-1 overflow-y-auto p-4 space-y-2 scrollbar-thin chat-pattern relative">
        {filteredMessages.map((msg, i) => {
          const isSystemLeaveEvent = chat.type === "group" && / left the group$/i.test(msg.text.trim());
          const isSystemDeleteEvent = chat.type === "group" && msg.text.startsWith("__SYS_GROUP_DELETED__:");
          const isSystemAddMemberEvent = chat.type === "group" && msg.text.startsWith("__SYS_ADD_MEMBER__:");
          if (isSystemLeaveEvent) {
            return (
              <motion.div key={msg.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="flex justify-center py-1">
                <div className="text-[11px] px-3 py-1 rounded-full bg-muted text-muted-foreground border border-border/60">
                  {msg.text}
                </div>
              </motion.div>
            );
          }
          if (isSystemDeleteEvent) {
            const adminId = msg.text.split(":")[1];
            return (
              <motion.div key={msg.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="flex justify-center py-1">
                <div className="text-[11px] px-3 py-1 rounded-full bg-muted text-muted-foreground border border-border/60">
                  Group deleted by admin {getUserDisplay(adminId)}
                </div>
              </motion.div>
            );
          }
          if (isSystemAddMemberEvent) {
            const userId = msg.text.split(":")[1];
            return (
              <motion.div key={msg.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="flex justify-center py-1">
                <div className="text-[11px] px-3 py-1 rounded-full bg-muted text-muted-foreground border border-border/60">
                  Admin added {getUserDisplay(userId)}
                </div>
              </motion.div>
            );
          }

          const isMine = msg.senderId === currentUser?.id;
          const sender = users.find(u => u.id === msg.senderId);
          const replyMsg = msg.replyTo ? messages.find(m => m.id === msg.replyTo) : null;
          const showSender = chat.type === "group" && !isMine && (i === 0 || filteredMessages[i - 1]?.senderId !== msg.senderId);

          return (
            <motion.div key={msg.id} initial={{ opacity: 0, y: 10, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }}
              className={`flex ${isMine ? "justify-end" : "justify-start"}`}>
              <div className={`group max-w-[75%] ${isMine ? "items-end" : "items-start"}`}>
                {showSender && <p className="text-xs font-medium text-primary mb-0.5 px-1">{getUserDisplay(msg.senderId)}</p>}
                {replyMsg && !chat.isDeleted && !chat.leftAt && (
                  <div className={`text-xs px-3 py-1.5 mb-0.5 rounded-lg border-l-2 border-primary ${isMine ? "bg-chat-sent/50 text-chat-sent-foreground/70" : "bg-muted text-muted-foreground"}`}>
                    <span className="font-medium">{getUserDisplay(replyMsg.senderId)}</span>
                    <p className="truncate">{replyMsg.text}</p>
                  </div>
                )}
                <div className={`relative rounded-2xl px-3 py-2 ${isMine ? "bg-chat-sent text-chat-sent-foreground rounded-tr-sm" : "bg-chat-received text-chat-received-foreground rounded-tl-sm"}`}>
                  <p className="text-sm whitespace-pre-wrap break-words">{msg.text}</p>
                  <div className={`flex items-center gap-1 mt-1 ${isMine ? "justify-end" : "justify-start"}`}>
                    {msg.edited && <span className="text-[9px] opacity-60">edited</span>}
                    <span className="text-[10px] opacity-60">{format(msg.timestamp, "p")}</span>
                    {isMine && (
                      msg.status === "seen" ? <CheckCheck className="w-3 h-3 text-sky-400" />
                        : msg.status === "delivered" ? <CheckCheck className="w-3 h-3 text-primary-foreground/70" />
                          : <Check className="w-3 h-3 opacity-60" />
                    )}
                  </div>
                  {Object.keys(msg.reactions).length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {Object.entries(msg.reactions).filter(([, ids]) => ids.length > 0).map(([emoji, ids]) => (
                        <button key={emoji} onClick={() => { if (!isMine) addReaction(msg.id, emoji); }}
                          disabled={isMine}
                          className={`text-xs px-1.5 py-0.5 rounded-full border ${ids.includes(currentUser?.id || "") ? "border-primary bg-primary/10" : "border-border bg-card/50"}`}>
                          {emoji} {ids.length}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button className="w-6 h-6 rounded-full bg-background/50 flex items-center justify-center">
                          <MoreVertical className="w-3 h-3" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align={isMine ? "end" : "start"} className="w-44">
                        {!chat.isDeleted && !chat.leftAt && <DropdownMenuItem onClick={() => { setReplyTo(msg); }}>
                          <Reply className="w-3.5 h-3.5 mr-2" />Reply
                        </DropdownMenuItem>}
                        {!isMine && !chat.isDeleted && !chat.leftAt && <DropdownMenuItem onClick={() => addReaction(msg.id, "❤️")}>React ❤️</DropdownMenuItem>}
                        {!isMine && !chat.isDeleted && !chat.leftAt && <DropdownMenuItem onClick={() => addReaction(msg.id, "👍")}>React 👍</DropdownMenuItem>}
                        {!isMine && !chat.isDeleted && !chat.leftAt && <DropdownMenuItem onClick={() => addReaction(msg.id, "😂")}>React 😂</DropdownMenuItem>}
                        {!isMine && !chat.isDeleted && !chat.leftAt && <DropdownMenuItem onClick={() => addReaction(msg.id, "🔥")}>React 🔥</DropdownMenuItem>}
                        <DropdownMenuItem onClick={() => { navigator.clipboard.writeText(msg.text); toast.success("Copied!"); }}>
                          <Copy className="w-3.5 h-3.5 mr-2" />Copy
                        </DropdownMenuItem>
                        {isMine && !chat.isDeleted && !chat.leftAt && (
                          <DropdownMenuItem onClick={() => { setEditingMsg(msg); setText(msg.text); }}>
                            <Edit3 className="w-3.5 h-3.5 mr-2" />Edit
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => deleteMessageForMe(msg.id)}>Delete for Me</DropdownMenuItem>
                        {isMine && !chat.isDeleted && !chat.leftAt && (
                          <DropdownMenuItem className="text-destructive" onClick={() => deleteMessageForEveryone(msg.id)}>
                            Delete for Everyone
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              </div>
            </motion.div>
          );
        })}

        {/* Typing indicator */}
        {currentTyping.length > 0 && (
          <div className="flex justify-start">
            <div className="bg-chat-received text-chat-received-foreground rounded-2xl rounded-tl-sm px-4 py-2">
              <div className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" style={{ animationDelay: "0ms" }} />
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" style={{ animationDelay: "150ms" }} />
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" style={{ animationDelay: "300ms" }} />
                <span className="text-xs ml-1 text-muted-foreground">
                  {currentTyping.map((id) => getUserDisplay(id) || "Someone").join(", ")} typing...
                </span>
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Scroll to bottom */}
      <AnimatePresence>
        {showScrollBtn && (
          <motion.button initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }}
            onClick={scrollToBottom} className="absolute bottom-24 right-6 w-10 h-10 rounded-full bg-card shadow-lg flex items-center justify-center border border-border z-10">
            <ArrowDown className="w-4 h-4" />
          </motion.button>
        )}
      </AnimatePresence>

      {/* Reply indicator */}
      <AnimatePresence>
        {(replyTo || editingMsg) && (
          <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }}
            className="bg-card border-t border-border overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2">
              <div className="flex items-center gap-2 text-sm">
                <div className="w-1 h-8 rounded-full bg-primary" />
                <div>
                  <p className="text-xs font-medium text-primary">{editingMsg ? "Editing" : "Replying to"}</p>
                  <p className="text-xs text-muted-foreground truncate max-w-[250px]">{editingMsg?.text || replyTo?.text}</p>
                </div>
              </div>
              <button onClick={() => { setReplyTo(null); setEditingMsg(null); setText(""); }}>
                <X className="w-4 h-4 text-muted-foreground" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Blocked banner */}
      {isBlocked && (
        <div className="bg-destructive/10 text-destructive text-sm text-center py-2 border-t border-border">
          You've blocked this contact. <button className="underline font-medium" onClick={() => toggleBlockChat(chat.id)}>Unblock</button>
        </div>
      )}

      {/* Input */}
      {!isBlocked && canCurrentUserSendInGroup && (
        <div className="border-t border-border bg-card/80 backdrop-blur-sm p-3">
          <div className="flex items-end gap-2">
            <div className="relative">
              <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => setShowEmoji(!showEmoji)}>
                <Smile className="w-5 h-5" />
              </Button>
              {showEmoji && (
                <div className="absolute bottom-12 left-0 z-50">
                  <EmojiPicker onEmojiClick={(e) => { setText(prev => prev + e.emoji); }} width={300} height={350}
                    theme={document.documentElement.classList.contains("dark") ? "dark" as any : "light" as any} />
                </div>
              )}
            </div>
            <Input placeholder="Type a message..." value={text} onChange={handleTextChange}
              onKeyDown={handleKeyDown} className="flex-1 h-9 bg-muted/50 border-0" />
            <Button onClick={handleSend} disabled={!text.trim()} size="icon"
              className="h-9 w-9 gradient-primary border-0 text-primary-foreground">
              <Send className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}
      {!isBlocked && !canCurrentUserSendInGroup && (
        <div className="border-t border-border bg-card/80 px-4 py-2 text-xs text-muted-foreground text-center">
          {chat.isDeleted
            ? "This group was deleted by admin. Messaging is disabled."
            : chat.leftAt
              ? "You left this group. Messaging is disabled."
              : "Only admins can send messages in this group."}
        </div>
      )}
    </div>
  );
};

export default ChatWindow;
