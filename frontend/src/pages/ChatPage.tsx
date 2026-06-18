import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useChatContext } from "@/context/ChatContext";
import ChatSidebar from "@/components/chat/ChatSidebar";
import ChatListPanel from "@/components/chat/ChatListPanel";
import ChatWindow from "@/components/chat/ChatWindow";
import { motion } from "framer-motion";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

const ChatPage = () => {
  const { currentUser, activeChatId, setActiveChatId, loading } = useChatContext();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState("chats");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    if (!loading && !currentUser) navigate("/login");
  }, [currentUser, navigate, loading]);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
          <p className="text-muted-foreground text-sm">Loading ConvoCore...</p>
        </div>
      </div>
    );
  }

  if (!currentUser) return null;

  if (isMobile) {
    if (activeChatId) {
      return (
        <div className="h-screen flex flex-col">
          <div className="flex items-center gap-2 px-2 py-1 border-b border-border bg-card">
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setActiveChatId(null)}>
              <ArrowLeft className="w-4 h-4" />
            </Button>
          </div>
          <div className="flex-1 relative overflow-hidden">
            <ChatWindow />
          </div>
        </div>
      );
    }
    return (
      <div className="h-screen flex">
        <ChatSidebar activeTab={activeTab} setActiveTab={setActiveTab} collapsed={sidebarCollapsed} setCollapsed={setSidebarCollapsed} />
        <div className="flex-1 flex flex-col">
          <div className="px-4 py-3 border-b border-border bg-card">
            <h2 className="font-bold font-display capitalize">{activeTab}</h2>
          </div>
          <div className="flex-1 overflow-hidden">
            <ChatListPanel filter={activeTab as any} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="h-screen flex overflow-hidden bg-background">
      <ChatSidebar activeTab={activeTab} setActiveTab={setActiveTab} collapsed={sidebarCollapsed} setCollapsed={setSidebarCollapsed} />
      <div className="w-80 border-r border-border flex flex-col bg-card">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <h2 className="font-bold font-display capitalize">{activeTab}</h2>
        </div>
        <div className="flex-1 overflow-hidden">
          <ChatListPanel filter={activeTab as any} />
        </div>
      </div>
      <div className="flex-1 flex flex-col relative overflow-hidden">
        <ChatWindow />
      </div>
    </motion.div>
  );
};

export default ChatPage;
