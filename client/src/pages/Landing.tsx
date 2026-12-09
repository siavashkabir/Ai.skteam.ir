import { Button } from "@/components/ui/button";

type Props = { onAuth: (mode: "signin" | "signup") => void };

export default function Landing({ onAuth }: Props) {
  return <main className="auth-shell" dir="rtl"><section className="auth-card"><img className="auth-brand-logo" src="/skteam-ring.png" alt="لوگوی رسمی SK Team" /><span className="eyebrow">SK TEAM · AI WORKSPACE</span><h1>دستیار هوشمند SK Team</h1><p>فضای کاری هوشمند در اکوسیستم رسمی SK Team؛ برای ورود وارد شوید یا حساب بسازید.</p><div className="auth-actions"><Button onClick={() => onAuth("signin")}>ورود</Button><Button variant="outline" onClick={() => onAuth("signup")}>ساخت حساب</Button></div></section></main>;
}
