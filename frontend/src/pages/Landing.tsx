import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { MessageCircle, Zap, Shield, Users, Image, Send, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

const stats = [
  { icon: Zap, label: "Fast Messaging", desc: "Instant delivery with zero lag", color: "from-yellow-400 to-orange-500" },
  { icon: Send, label: "Real-Time Delivery", desc: "Messages delivered in milliseconds", color: "from-blue-400 to-cyan-500" },
  { icon: Shield, label: "Secure Chats", desc: "End-to-end encrypted conversations", color: "from-green-400 to-emerald-500" },
  { icon: Users, label: "Group Conversations", desc: "Chat with multiple people at once", color: "from-purple-400 to-violet-500" },
  { icon: Image, label: "Media Sharing", desc: "Share photos, videos & files easily", color: "from-pink-400 to-rose-500" },
];

const Landing = () => {
  return (
    <div className="min-h-screen bg-background overflow-hidden relative">
      {/* Gradient background */}
      <div className="absolute inset-0 gradient-primary opacity-5" />
      <div className="absolute top-0 right-0 w-[600px] h-[600px] rounded-full bg-primary/10 blur-[120px] -translate-y-1/2 translate-x-1/2" />
      <div className="absolute bottom-0 left-0 w-[400px] h-[400px] rounded-full bg-accent/10 blur-[100px] translate-y-1/2 -translate-x-1/2" />

      {/* Navbar */}
      <nav className="relative z-10 flex items-center justify-between px-6 lg:px-16 py-5">
        <motion.div initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} className="flex items-center gap-2">
          <div className="w-10 h-10 rounded-xl gradient-primary flex items-center justify-center">
            <MessageCircle className="w-5 h-5 text-primary-foreground" />
          </div>
          <span className="text-xl font-bold font-display">CONVOCORE</span>
        </motion.div>
        <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="flex gap-3">
          <Link to="/login"><Button variant="ghost" size="sm">Login</Button></Link>
          <Link to="/signup"><Button size="sm" className="gradient-primary border-0 text-primary-foreground">Sign Up</Button></Link>
        </motion.div>
      </nav>

      {/* Hero */}
      <section className="relative z-10 container mx-auto px-6 lg:px-16 pt-12 lg:pt-20 pb-16">
        <div className="grid lg:grid-cols-2 gap-12 items-center">
          <motion.div initial={{ opacity: 0, x: -40 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.7 }}>
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full glass text-sm mb-6">
              <span className="w-2 h-2 rounded-full bg-online animate-pulse" />
              <span className="text-muted-foreground">Break the Silence & Join the Core</span>
            </div>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold font-display leading-tight mb-6">
              Connect. Chat.{" "}
              <span className="gradient-text">Converse.</span>
            </h1>
            <p className="text-lg text-muted-foreground mb-8 max-w-lg">
              Experience messaging like never before. ConvoCore brings you lightning-fast,
              secure, and beautiful conversations — for individuals and groups.
            </p>
            <div className="flex flex-wrap gap-4">
              <Link to="/signup">
                <Button size="lg" className="gradient-primary border-0 text-primary-foreground gap-2 px-8 animate-pulse-glow">
                  Get Started <ArrowRight className="w-4 h-4" />
                </Button>
              </Link>
              <Link to="/login">
                <Button size="lg" variant="outline" className="px-8">
                  Login
                </Button>
              </Link>
            </div>
          </motion.div>

          {/* Right illustration - Chat mockup */}
          <motion.div initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.7, delay: 0.2 }} className="hidden lg:block">
            <div className="relative">
              <div className="glass rounded-2xl p-6 shadow-2xl max-w-md mx-auto animate-float">
                <div className="flex items-center gap-3 mb-6 pb-4 border-b border-border">
                  <div className="w-10 h-10 rounded-full gradient-primary flex items-center justify-center text-primary-foreground font-bold text-sm">AK</div>
                  <div>
                    <p className="font-semibold text-sm">Ali Khan</p>
                    <p className="text-xs text-online">Online</p>
                  </div>
                </div>
                <div className="space-y-3">
                  <div className="flex justify-start">
                    <div className="bg-chat-received text-chat-received-foreground rounded-2xl rounded-tl-sm px-4 py-2 text-sm max-w-[80%]">
                      Hey! Have you tried ConvoCore? 🚀
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <div className="bg-chat-sent text-chat-sent-foreground rounded-2xl rounded-tr-sm px-4 py-2 text-sm max-w-[80%]">
                      Yes! It's amazing! The UI is so clean ✨
                    </div>
                  </div>
                  <div className="flex justify-start">
                    <div className="bg-chat-received text-chat-received-foreground rounded-2xl rounded-tl-sm px-4 py-2 text-sm max-w-[80%]">
                      Right? And the features are incredible 💯
                    </div>
                  </div>
                  <div className="flex items-center gap-1 text-muted-foreground">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary animate-typing" />
                    <span className="w-1.5 h-1.5 rounded-full bg-primary animate-typing" style={{ animationDelay: "0.2s" }} />
                    <span className="w-1.5 h-1.5 rounded-full bg-primary animate-typing" style={{ animationDelay: "0.4s" }} />
                    <span className="text-xs ml-1">typing...</span>
                  </div>
                </div>
              </div>
              <div className="absolute -bottom-4 -right-4 w-20 h-20 rounded-2xl gradient-primary opacity-20 blur-xl" />
              <div className="absolute -top-4 -left-4 w-16 h-16 rounded-full bg-accent/20 blur-lg" />
            </div>
          </motion.div>
        </div>
      </section>

      {/* Stats */}
      <section className="relative z-10 container mx-auto px-6 lg:px-16 pb-20">
        <motion.h2 initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }}
          className="text-2xl lg:text-3xl font-bold font-display text-center mb-12">
          Why Choose <span className="gradient-text">ConvoCore</span>?
        </motion.h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
          {stats.map((stat, i) => (
            <motion.div
              key={stat.label}
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.1 }}
              className="glass rounded-xl p-5 hover:scale-105 transition-transform duration-300 cursor-default group"
            >
              <div className={`w-11 h-11 rounded-lg bg-gradient-to-br ${stat.color} flex items-center justify-center mb-3 group-hover:scale-110 transition-transform`}>
                <stat.icon className="w-5 h-5 text-primary-foreground" />
              </div>
              <h3 className="font-semibold text-sm mb-1">{stat.label}</h3>
              <p className="text-xs text-muted-foreground">{stat.desc}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer className="relative z-10 border-t border-border py-6 text-center text-sm text-muted-foreground">
        © 2026 ConvoCore — Break the Silence & Join the Core
      </footer>
    </div>
  );
};

export default Landing;
