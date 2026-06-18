import { useState, useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { MessageCircle, Eye, EyeOff, Phone, User, Lock, CheckCircle2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useChatContext } from "@/context/ChatContext";
import { toast } from "sonner";

const Signup = () => {
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const { signup } = useChatContext();
  const navigate = useNavigate();

  const passwordStrength = useMemo(() => {
    if (!password) return { level: 0, label: "", color: "" };
    let score = 0;
    if (password.length >= 6) score++;
    if (password.length >= 10) score++;
    if (/[A-Z]/.test(password)) score++;
    if (/[0-9]/.test(password)) score++;
    if (/[^A-Za-z0-9]/.test(password)) score++;
    if (score <= 2) return { level: score / 5 * 100, label: "Weak", color: "bg-destructive" };
    if (score <= 3) return { level: score / 5 * 100, label: "Medium", color: "bg-yellow-500" };
    return { level: score / 5 * 100, label: "Strong", color: "bg-online" };
  }, [password]);

  const validate = () => {
    const e: Record<string, string> = {};
    if (!email.trim()) e.email = "Email is required";
    else if (!/\S+@\S+\.\S+/.test(email)) e.email = "Invalid email format";
    if (!username.trim()) e.username = "Username is required";
    if (!phone) e.phone = "Contact number is required";
    else if (!/^(03\d{9}|\+923\d{9})$/.test(phone)) e.phone = "Invalid format. Use 03XXXXXXXXX or +923XXXXXXXXX";
    if (!password) e.password = "Password is required";
    else if (password.length < 6) e.password = "Password must be at least 6 characters";
    if (password !== confirmPassword) e.confirmPassword = "Passwords do not match";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    setSubmitting(true);
    const success = await signup(email, password, username, phone);
    setSubmitting(false);
    if (success) {
      toast.success("Welcome to ConvoCore! 🚀");
      navigate("/chat");
    }
  };

  return (
    <div className="min-h-screen flex">
      {/* Left - Info */}
      <motion.div initial={{ opacity: 0, x: -40 }} animate={{ opacity: 1, x: 0 }}
        className="hidden lg:flex lg:w-1/2 gradient-primary flex-col justify-center items-center p-12 relative overflow-hidden">
        <div className="absolute inset-0 bg-[url('data:image/svg+xml,%3Csvg%20width%3D%2220%22%20height%3D%2220%22%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Ccircle%20cx%3D%2210%22%20cy%3D%2210%22%20r%3D%221%22%20fill%3D%22white%22%20fill-opacity%3D%220.1%22%2F%3E%3C%2Fsvg%3E')] opacity-50" />
        <div className="relative z-10 text-center max-w-md">
          <div className="w-20 h-20 rounded-2xl bg-primary-foreground/20 flex items-center justify-center mx-auto mb-8">
            <MessageCircle className="w-10 h-10 text-primary-foreground" />
          </div>
          <h1 className="text-4xl font-bold font-display text-primary-foreground mb-4">Join ConvoCore</h1>
          <p className="text-primary-foreground/80 text-lg mb-8">
            Create your account and start connecting with people around the world.
          </p>
          <div className="space-y-3 text-left text-primary-foreground/90">
            {["Lightning-fast real-time messaging", "End-to-end encrypted conversations", "Group & individual chats", "Beautiful modern interface"].map((f, i) => (
              <motion.div key={f} initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.3 + i * 0.1 }}
                className="flex items-center gap-3">
                <CheckCircle2 className="w-5 h-5 text-primary-foreground" />
                <span>{f}</span>
              </motion.div>
            ))}
          </div>
        </div>
      </motion.div>

      {/* Right - Form */}
      <motion.div initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }}
        className="flex-1 flex flex-col justify-center items-center p-6 lg:p-12 bg-background overflow-auto">
        <div className="w-full max-w-md">
          <Link to="/" className="flex items-center gap-2 mb-8">
            <div className="w-9 h-9 rounded-xl gradient-primary flex items-center justify-center">
              <MessageCircle className="w-4 h-4 text-primary-foreground" />
            </div>
            <span className="font-bold font-display text-lg">CONVOCORE</span>
          </Link>
          <h2 className="text-2xl font-bold font-display mb-1">Create Account</h2>
          <p className="text-muted-foreground text-sm mb-8">Fill in your details to get started</p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <Label htmlFor="email" className="text-sm mb-1.5 block">Email</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input id="email" type="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} className="pl-10" />
              </div>
              {errors.email && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-destructive text-xs mt-1">{errors.email}</motion.p>}
            </div>

            <div>
              <Label htmlFor="username" className="text-sm mb-1.5 block">Username</Label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input id="username" placeholder="Choose a unique username" value={username} onChange={e => setUsername(e.target.value)} className="pl-10" />
              </div>
              {errors.username && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-destructive text-xs mt-1">{errors.username}</motion.p>}
            </div>

            <div>
              <Label htmlFor="phone" className="text-sm mb-1.5 block">Contact Number</Label>
              <div className="relative">
                <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input id="phone" placeholder="03XXXXXXXXX or +923XXXXXXXXX" value={phone} onChange={e => setPhone(e.target.value)} className="pl-10" />
              </div>
              {errors.phone && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-destructive text-xs mt-1">{errors.phone}</motion.p>}
            </div>

            <div>
              <Label htmlFor="password" className="text-sm mb-1.5 block">Password</Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input id="password" type={showPassword ? "text" : "password"} placeholder="Min 6 characters" value={password}
                  onChange={e => setPassword(e.target.value)} className="pl-10 pr-10" />
                <button type="button" onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {password && (
                <div className="mt-2">
                  <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                    <motion.div initial={{ width: 0 }} animate={{ width: `${passwordStrength.level}%` }}
                      className={`h-full rounded-full ${passwordStrength.color} transition-all`} />
                  </div>
                  <p className={`text-xs mt-1 ${passwordStrength.label === "Weak" ? "text-destructive" : passwordStrength.label === "Medium" ? "text-yellow-500" : "text-online"}`}>
                    {passwordStrength.label}
                  </p>
                </div>
              )}
              {errors.password && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-destructive text-xs mt-1">{errors.password}</motion.p>}
            </div>

            <div>
              <Label htmlFor="confirm" className="text-sm mb-1.5 block">Confirm Password</Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input id="confirm" type="password" placeholder="Re-enter password" value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)} className="pl-10" />
              </div>
              {errors.confirmPassword && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-destructive text-xs mt-1">{errors.confirmPassword}</motion.p>}
            </div>

            <Button type="submit" disabled={submitting} className="w-full gradient-primary text-primary-foreground border-0 mt-2">
              {submitting ? "Creating account..." : "Create Account"}
            </Button>
          </form>

          <p className="text-sm text-center text-muted-foreground mt-6">
            Already have an account?{" "}
            <Link to="/login" className="text-primary hover:underline font-medium">Sign In</Link>
          </p>
        </div>
      </motion.div>
    </div>
  );
};

export default Signup;
