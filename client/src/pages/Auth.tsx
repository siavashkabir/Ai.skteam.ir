import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import BrandTypeLine from "@/components/ui/BrandTypeLine";
import ChatMascot from "@/components/chat/ChatMascot";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";

type Props = { initialMode: "signin" | "signup" };

export default function AuthPage({ initialMode }: Props) {
  const [mode, setMode] = useState(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice("");
    if (!isSupabaseConfigured) {
      setNotice("تنظیمات Supabase برای این نسخهٔ سایت کامل نیست.");
      return;
    }
    setBusy(true);
    const result = mode === "signin"
      ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
      : await supabase.auth.signUp({ email: email.trim(), password, options: { data: { name: name.trim() }, emailRedirectTo: window.location.origin } });
    // A saved invite code is claimed right after sign-up; a failure never blocks the account.
    const inviteCode = localStorage.getItem("sk-invite-code");
    if (!result.error && inviteCode) {
      const { data: session } = await supabase.auth.getSession();
      if (session.session) {
        const { authenticatedFetch } = await import("@/lib/api");
        const claimed = await authenticatedFetch("/api/invite/claim", { method: "POST", body: JSON.stringify({ code: inviteCode }) }).catch(() => null);
        if (claimed?.ok) localStorage.removeItem("sk-invite-code");
      }
    }
    setNotice(result.error ? result.error.message : mode === "signup" ? "حساب ساخته شد. اگر تأیید ایمیل فعال است، ایمیل خود را بررسی کنید." : "ورود انجام شد.");
    setBusy(false);
  };

  return (
    <main className="auth-shell" dir="rtl">
      <section className="auth-card">
        <div className="auth-mascot"><ChatMascot mood="idle" language="fa" greetKey={mode} /></div>
        <span className="eyebrow">دستیار هوشمند SK</span>
        <BrandTypeLine text="دستیار هوشمند پنل SK Team" />
        <h1>{mode === "signin" ? "ورود به حساب" : "ساخت حساب کاربری"}</h1>
        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          {mode === "signup" && <label>نام نمایشی<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></label>}
          <label>ایمیل<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label>گذرواژه<input type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} minLength={6} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <Button type="submit" disabled={busy || !isSupabaseConfigured}>{busy ? "لطفاً صبر کنید…" : mode === "signin" ? "ورود" : "ساخت حساب"}</Button>
        </form>
        {notice && <p role="status">{notice}</p>}
        <button className="auth-switch" type="button" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setNotice(""); }}>
          {mode === "signin" ? "حساب ندارید؟ ثبت‌نام کنید" : "قبلاً ثبت‌نام کرده‌اید؟ وارد شوید"}
        </button>
        <p className="auth-legal">
          با ساخت حساب، <a href="/terms">تعرفه، شرایط استفاده و قوانین محتوا</a> را می‌پذیرید.
        </p>
      </section>
    </main>
  );
}
