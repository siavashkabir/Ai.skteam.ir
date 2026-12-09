import { Button } from "@/components/ui/button";

type Props = { onAuth: (mode: "signin" | "signup") => void };

export default function Landing({ onAuth }: Props) {
  return <main className="auth-shell" dir="rtl"><section className="auth-card"><span className="eyebrow">SK Intelligent Assistant</span><h1>دستیار هوشمند SK</h1><p>برای ورود به فضای کاری خود وارد شوید یا یک حساب بسازید.</p><div className="auth-actions"><Button onClick={() => onAuth("signin")}>ورود</Button><Button variant="outline" onClick={() => onAuth("signup")}>ساخت حساب</Button></div></section></main>;
}
