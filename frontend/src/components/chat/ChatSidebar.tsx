import { useState } from "react";
import { useChatContext } from "@/context/ChatContext";
import { motion } from "framer-motion";
import { MessageCircle, Users, Contact, Settings, Sun, Moon, Bell, BellOff, LogOut, Phone, Info, Plus, Archive, Trash2, Crown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
}

const ChatSidebar = ({ activeTab, setActiveTab, collapsed, setCollapsed }: SidebarProps) => {
  const {
    currentUser, darkMode, setDarkMode, notificationsEnabled, setNotificationsEnabled,
    soundEnabled, setSoundEnabled, logout, updateProfile, users, createGroup, deleteAccount, chats,
    currentPlan, monthlyGroupsCreated, maxMonthlyGroups, availablePlans, changePlan
  } = useChatContext();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [aboutEdit, setAboutEdit] = useState(currentUser?.about || "");
  const [groupName, setGroupName] = useState("");
  const [groupDesc, setGroupDesc] = useState("");
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [memberSearch, setMemberSearch] = useState("");

  const tabs = [
    { id: "chats", icon: MessageCircle, label: "Chats" },
    { id: "groups", icon: Users, label: "Groups" },
    { id: "contacts", icon: Contact, label: "Contacts" },
    { id: "archived", icon: Archive, label: "Archived" },
    { id: "settings", icon: Settings, label: "Settings" },
  ];

  const handleCreateGroup = async () => {
    if (!groupName.trim()) { toast.error("Group name is required"); return; }
    if (selectedMembers.length === 0) { toast.error("Select at least one member"); return; }
    await createGroup(groupName, groupDesc, selectedMembers);
    setGroupOpen(false);
    setGroupName("");
    setGroupDesc("");
    setSelectedMembers([]);
  };

  const availableMembers = users.filter(u => u.id !== currentUser?.id && u.username.toLowerCase().includes(memberSearch.toLowerCase()));
  const chatUnread = chats.filter(c => !c.archived && c.type === "individual").reduce((sum, c) => sum + (c.unreadCount || 0), 0);
  const groupUnread = chats.filter(c => !c.archived && c.type === "group").reduce((sum, c) => sum + (c.unreadCount || 0), 0);

  return (
    <div className={`flex flex-col h-full bg-card border-r border-border transition-all duration-300 ${collapsed ? "w-16" : "w-16 lg:w-[68px]"}`}>
      {/* Logo */}
      <div className="flex items-center justify-center py-4 border-b border-border">
        <div className="w-9 h-9 rounded-xl gradient-primary flex items-center justify-center">
          <MessageCircle className="w-4 h-4 text-primary-foreground" />
        </div>
      </div>

      {/* Tabs */}
      <div className="flex-1 flex flex-col items-center py-4 gap-2">
        {tabs.map(tab => (
          <button key={tab.id} onClick={() => { if (tab.id === "settings") setSettingsOpen(true); else setActiveTab(tab.id); }}
            className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all relative group ${activeTab === tab.id && tab.id !== "settings" ? "gradient-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
            title={tab.label}>
            <tab.icon className="w-5 h-5" />
            {tab.id === "chats" && chatUnread > 0 && (
              <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] leading-4 text-center">
                {chatUnread > 99 ? "99+" : chatUnread}
              </span>
            )}
            {tab.id === "groups" && groupUnread > 0 && (
              <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] leading-4 text-center">
                {groupUnread > 99 ? "99+" : groupUnread}
              </span>
            )}
            <span className="absolute left-14 bg-popover text-popover-foreground text-xs px-2 py-1 rounded-md shadow-lg opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap z-50 border border-border">
              {tab.label}
            </span>
          </button>
        ))}

        {/* Create group button */}
        <Dialog open={groupOpen} onOpenChange={setGroupOpen}>
          <DialogTrigger asChild>
            <button className="w-10 h-10 rounded-xl flex items-center justify-center text-muted-foreground hover:bg-muted transition-all group relative mt-2" title="Create Group">
              <Plus className="w-5 h-5" />
              <span className="absolute left-14 bg-popover text-popover-foreground text-xs px-2 py-1 rounded-md shadow-lg opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap z-50 border border-border">
                Create Group
              </span>
            </button>
          </DialogTrigger>
          <DialogContent className="max-w-md">
            <DialogHeader><DialogTitle className="font-display">Create Group</DialogTitle></DialogHeader>
            <div className="space-y-4">
              <div>
                <Label className="text-sm">Group Name *</Label>
                <Input value={groupName} onChange={e => setGroupName(e.target.value)} placeholder="Enter group name" className="mt-1" />
              </div>
              <div>
                <Label className="text-sm">Description</Label>
                <Textarea value={groupDesc} onChange={e => setGroupDesc(e.target.value)} placeholder="Optional description" className="mt-1" rows={2} />
              </div>
              <div>
                <Label className="text-sm">Add Members</Label>
                <Input placeholder="Search contacts..." value={memberSearch} onChange={e => setMemberSearch(e.target.value)} className="mt-1 mb-2" />
                <div className="max-h-40 overflow-y-auto space-y-1 scrollbar-thin">
                  {availableMembers.map(u => (
                    <label key={u.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-muted cursor-pointer">
                      <Checkbox checked={selectedMembers.includes(u.id)}
                        onCheckedChange={(checked) => {
                          setSelectedMembers(prev => checked ? [...prev, u.id] : prev.filter(id => id !== u.id));
                        }} />
                      <img src={u.avatar} alt="" className="w-7 h-7 rounded-full" />
                      <span className="text-sm">{u.username}</span>
                      {u.online && <span className="w-2 h-2 rounded-full bg-online ml-auto" />}
                    </label>
                  ))}
                  {availableMembers.length === 0 && (
                    <p className="text-xs text-muted-foreground text-center py-4">No contacts found. Add contacts first.</p>
                  )}
                </div>
              </div>
              <Button className="w-full gradient-primary text-primary-foreground border-0" onClick={handleCreateGroup}>
                Create Group
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {/* Bottom actions */}
      <div className="flex flex-col items-center py-4 gap-2 border-t border-border">
        {/* Profile */}
        <Dialog open={profileOpen} onOpenChange={setProfileOpen}>
          <DialogTrigger asChild>
            <button className="relative group" title="Profile">
              {currentUser && <img src={currentUser.avatar} alt="" className="w-9 h-9 rounded-full ring-2 ring-primary/30" />}
              <span className="absolute left-14 bg-popover text-popover-foreground text-xs px-2 py-1 rounded-md shadow-lg opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap z-50 border border-border">
                Profile
              </span>
            </button>
          </DialogTrigger>
          <DialogContent className="max-w-sm">
            <DialogHeader><DialogTitle className="font-display">Your Profile</DialogTitle></DialogHeader>
            {currentUser && (
              <div className="space-y-4">
                <div className="flex flex-col items-center">
                  <img src={currentUser.avatar} alt="" className="w-20 h-20 rounded-full ring-4 ring-primary/20 mb-3" />
                  <p className="font-bold font-display text-lg">{currentUser.username}</p>
                  {currentUser.email && <p className="text-xs text-muted-foreground">{currentUser.email}</p>}
                  <div className="mt-2 text-xs px-2 py-1 rounded-full bg-primary/10 text-primary">
                    <span className="inline-flex items-center gap-1"><Crown className="w-3 h-3" /> {currentPlan} plan</span>
                  </div>
                </div>
                <div>
                  <Label className="text-xs text-muted-foreground flex items-center gap-1"><Phone className="w-3 h-3" /> Phone</Label>
                  <p className="text-sm mt-0.5">{currentUser.phone}</p>
                </div>
                <div>
                  <Label className="text-xs text-muted-foreground flex items-center gap-1"><Info className="w-3 h-3" /> About</Label>
                  <Textarea value={aboutEdit} onChange={e => setAboutEdit(e.target.value)} rows={2} className="mt-1" />
                </div>
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground">Group Creation This Month</Label>
                  <p className="text-sm">{monthlyGroupsCreated} / {maxMonthlyGroups} used</p>
                  <div className="space-y-1.5">
                    {availablePlans.map((p) => (
                      <button
                        key={p.plan_name}
                        type="button"
                        disabled={p.plan_name === currentPlan}
                        className={`w-full text-left text-xs rounded-md border px-2 py-1.5 transition ${
                          p.plan_name === currentPlan
                            ? "border-primary bg-primary/10 text-primary cursor-default"
                            : "border-border hover:bg-muted"
                        }`}
                        onClick={() => changePlan(p.plan_name)}
                      >
                        {p.plan_name} - Rs {p.monthly_price}/mo - {p.max_group_limit} groups/month
                      </button>
                    ))}
                  </div>
                </div>
                <Button className="w-full gradient-primary text-primary-foreground border-0" onClick={async () => {
                  await updateProfile({ about: aboutEdit });
                  setProfileOpen(false);
                  toast.success("Profile updated!");
                }}>Save</Button>
                <Button variant="destructive" size="sm" className="w-full" onClick={async () => {
                  if (confirm("Are you sure you want to delete your account? This cannot be undone.")) {
                    await deleteAccount();
                    setProfileOpen(false);
                  }
                }}>
                  <Trash2 className="w-3.5 h-3.5 mr-2" />Delete Account
                </Button>
              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* Logout */}
        <button onClick={() => logout()} className="w-10 h-10 rounded-xl flex items-center justify-center text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-all group relative" title="Logout">
          <LogOut className="w-5 h-5" />
          <span className="absolute left-14 bg-popover text-popover-foreground text-xs px-2 py-1 rounded-md shadow-lg opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap z-50 border border-border">
            Logout
          </span>
        </button>
      </div>

      {/* Settings dialog */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle className="font-display">Settings</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {darkMode ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                <span className="text-sm">Dark Mode</span>
              </div>
              <Switch checked={darkMode} onCheckedChange={setDarkMode} />
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {notificationsEnabled ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
                <span className="text-sm">Notifications</span>
              </div>
              <Switch checked={notificationsEnabled} onCheckedChange={setNotificationsEnabled} />
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4" />
                <span className="text-sm">Sound</span>
              </div>
              <Switch checked={soundEnabled} onCheckedChange={setSoundEnabled} />
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ChatSidebar;
