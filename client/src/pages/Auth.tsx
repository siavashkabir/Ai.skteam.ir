import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { applySeo } from "@/lib/seo";
import { isSupabaseConfigured } from "@/lib/supabaseConfig";

// Supabase JS is large; load it only when the member submits the form or opens a recovery link.
const loadSupabase = () => import("@/lib/supabase").then(module => module.supabase);

type Props = { initialMode: "signin" | "signup"; onSignedIn?: () => void };

/** A clear Persian message for a failed recovery email request. */
export function recoveryErrorMessage(raw: string): string {
  if (/rate|too many|security/i.test(raw)) return "چند دقیقه صبر کن و دوباره تلاش کن. درخواست‌های زیاد موقتاً رد می‌شوند.";
  if (/not found|no user|invalid|unable to find/i.test(raw)) return "این ایمیل در سایت ثبت نشده یا معتبر نیست.";
  if (/smtp|send|mail|provider/i.test(raw)) return "ارسال ایمیل از طرف Supabase تنظیم نشده است. به مدیر بگو سرویس ایمیل را فعال کند.";
  return raw ? `ارسال ایمیل بازیابی انجام نشد. ${raw}` : "ارسال ایمیل بازیابی انجام نشد. دوباره تلاش کن.";
}

/** A clear Persian message for a failed password change. */
export function resetErrorMessage(raw: string): string {
  if (/expired|invalid|token|session/i.test(raw)) return "لینک بازیابی معتبر نیست یا منقضی شده است. دوباره درخواست بازیابی بفرست.";
  if (/password|weak|length/i.test(raw)) return "گذرواژه باید حداقل ۶ کاراکتر باشد و ساده نباشد.";
  return raw ? `تغییر گذرواژه انجام نشد. ${raw}` : "تغییر گذرواژه انجام نشد. دوباره تلاش کن.";
}

export default function AuthPage({ initialMode, onSignedIn }: Props) {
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
    try {
      const supabase = await loadSupabase();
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
      if (!result.error && (mode === "signin" || result.data.session)) onSignedIn?.();
    } catch {
      setNotice("ارتباط با سرور برقرار نشد. اتصال را بررسی کن و دوباره تلاش کن.");
      setBusy(false);
    }
  };

  return (
    <main className="auth-shell" dir="rtl">
      <section className="auth-card">
        <img className="auth-brand-logo" src="/skteam-ring.png" alt="SK Team" width={112} height={112} />
        <h1>{mode === "signin" ? "ورود به حساب" : "ساخت حساب کاربری"}</h1>
        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          {mode === "signup" && <label>نام نمایشی<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></label>}
          <label>ایمیل<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label>گذرواژه<input type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} minLength={6} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <p className="auth-hint">گذرواژه باید حداقل ۶ کاراکتر باشد.</p>
          <Button type="submit" disabled={busy || !isSupabaseConfigured}>{busy ? "لطفاً صبر کنید…" : mode === "signin" ? "ورود" : "ساخت حساب"}</Button>
        </form>
        {notice && <p role="status" className="auth-notice">{notice}</p>}
        {mode === "signin" && <p className="auth-forgot"><a href="/forgot-password">رمز عبور را فراموش کردی؟</a></p>}
        <button className="auth-switch" type="button" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setNotice(""); }}>
          {mode === "signin" ? "حساب ندارید؟ ثبت‌نام کنید" : "قبلاً ثبت‌نام کرده‌اید؟ وارد شوید"}
        </button>
        <p className="auth-legal">
          با ساخت حساب، <a href="/terms">تعرفه، شرایط استفاده و قوانین محتوا</a> را می‌پذیرید. <a href="/">صفحهٔ اصلی</a>
        </p>
      </section>
    </main>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => {
    applySeo({
      title: "فراموشی رمز عبور | دستیار هوشمند SK Team",
      description: "بازیابی رمز عبور حساب دستیار هوشمند SK Team با ایمیل.",
      path: "/forgot-password",
      robots: "noindex, nofollow",
    });
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice("");
    setSent(false);
    const value = email.trim();
    if (!value) { setNotice("ایمیل حساب را بنویس."); return; }
    if (!isSupabaseConfigured) {
      setNotice("ارسال ایمیل بازیابی به تنظیم Supabase نیاز دارد و الان در دسترس نیست. به مدیر سایت اطلاع بده.");
      return;
    }
    setBusy(true);
    try {
      const redirectTo = `${window.location.origin}/reset-password`;
      const supabase = await loadSupabase();
      const { error } = await supabase.auth.resetPasswordForEmail(value, { redirectTo });
      if (error) setNotice(recoveryErrorMessage(error.message));
      else { setSent(true); setNotice("لینک بازیابی به ایمیلت فرستاده شد. صندوق ورودی و پوشهٔ اسپم را بررسی کن."); }
    } catch {
      setNotice("ارسال ایمیل بازیابی انجام نشد. اتصال را بررسی کن و دوباره تلاش کن.");
    }
    setBusy(false);
  };

  return (
    <main className="auth-shell" dir="rtl">
      <section className="auth-card">
        <span className="eyebrow">بازیابی حساب</span>
        <h1>فراموشی رمز عبور</h1>
        <p>ایمیل حسابت را بنویس تا لینک تعیین رمز جدید برایت فرستاده شود.</p>
        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          <label>ایمیل<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <Button type="submit" disabled={busy}>{busy ? "در حال ارسال…" : "فرستادن لینک بازیابی"}</Button>
        </form>
        {notice && <p role="status" className={`auth-notice${sent ? " success" : " error"}`}>{notice}</p>}
        <div className="auth-links">
          <a href="/login">بازگشت به ورود</a>
          <a href="/">صفحهٔ اصلی</a>
        </div>
      </section>
    </main>
  );
}

export function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [checking, setChecking] = useState(true);
  const [hasSession, setHasSession] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    applySeo({
      title: "تعیین رمز جدید | دستیار هوشمند SK Team",
      description: "تعیین رمز عبور جدید برای حساب دستیار هوشمند SK Team.",
      path: "/reset-password",
      robots: "noindex, nofollow",
    });
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) { setChecking(false); setNotice("تنظیمات Supabase برای این نسخهٔ سایت کامل نیست."); return; }
    const hash = window.location.hash;
    if (/error_description=|access_denied/.test(hash)) {
      setChecking(false);
      setNotice("لینک بازیابی معتبر نیست یا منقضی شده است. دوباره درخواست بازیابی بفرست.");
      return;
    }
    let mounted = true;
    let unsubscribe: (() => void) | undefined;
    void loadSupabase().then(supabase => {
      if (!mounted) return;
      const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
        if (!mounted) return;
        setHasSession(Boolean(nextSession));
        setChecking(false);
      });
      unsubscribe = () => data.subscription.unsubscribe();
      return supabase.auth.getSession().then(({ data: sessionData }) => {
        if (!mounted) return;
        setHasSession(Boolean(sessionData.session));
        setChecking(false);
      }).catch(() => { if (mounted) { setHasSession(false); setChecking(false); } });
    }).catch(() => { if (mounted) { setHasSession(false); setChecking(false); } });
    return () => { mounted = false; unsubscribe?.(); };
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice("");
    if (password.length < 6) { setNotice("گذرواژه باید حداقل ۶ کاراکتر باشد."); return; }
    if (password !== confirm) { setNotice("دو گذرواژه یکسان نیستند."); return; }
    if (!isSupabaseConfigured) { setNotice("تنظیمات Supabase برای این نسخهٔ سایت کامل نیست."); return; }
    setBusy(true);
    try {
      const supabase = await loadSupabase();
      const { error } = await supabase.auth.updateUser({ password });
      if (error) setNotice(resetErrorMessage(error.message));
      else {
        setDone(true);
        setNotice("رمز عبور عوض شد. حالا می‌توانی با رمز جدید وارد شوی.");
        await supabase.auth.signOut().catch(() => undefined);
      }
    } catch {
      setNotice("تغییر گذرواژه انجام نشد. اتصال را بررسی کن و دوباره تلاش کن.");
    }
    setBusy(false);
  };

  return (
    <main className="auth-shell" dir="rtl">
      <section className="auth-card">
        <span className="eyebrow">بازیابی حساب</span>
        <h1>تعیین رمز عبور جدید</h1>
        {checking ? (
          <p>در حال بررسی لینک بازیابی…</p>
        ) : done ? (
          <>
            <p role="status" className="auth-notice success">{notice}</p>
            <div className="auth-links"><a href="/login">ورود با رمز جدید</a></div>
          </>
        ) : !hasSession ? (
          <>
            <p role="status" className="auth-notice error">{notice || "لینک بازیابی معتبر نیست یا منقضی شده است. دوباره درخواست بازیابی بفرست."}</p>
            <div className="auth-links">
              <a href="/forgot-password">درخواست لینک بازیابی تازه</a>
              <a href="/login">بازگشت به ورود</a>
            </div>
          </>
        ) : (
          <>
            <p>رمز عبور جدیدت را انتخاب کن. بعد از ذخیره با همان رمز وارد شو.</p>
            <form className="auth-form" onSubmit={(event) => void submit(event)}>
              <label>رمز عبور جدید<input type="password" autoComplete="new-password" minLength={6} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
              <label>تکرار رمز عبور جدید<input type="password" autoComplete="new-password" minLength={6} required value={confirm} onChange={(event) => setConfirm(event.target.value)} /></label>
              <p className="auth-hint">گذرواژه باید حداقل ۶ کاراکتر باشد.</p>
              <Button type="submit" disabled={busy}>{busy ? "در حال ذخیره…" : "ذخیرهٔ رمز جدید"}</Button>
            </form>
            {notice && <p role="status" className="auth-notice error">{notice}</p>}
            <div className="auth-links"><a href="/login">بازگشت به ورود</a></div>
          </>
        )}
      </section>
    </main>
  );
}
