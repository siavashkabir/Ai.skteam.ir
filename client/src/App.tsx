import { Toaster } from "sonner";
import NotFound from "@/pages/NotFound";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { Route, Switch } from "wouter";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import ErrorBoundary from "./components/ErrorBoundary";
import BackupBanner from "./components/system/BackupDoor";
import { doorRedirectTarget, isPrimaryHealthy } from "./lib/backupDoor";
import { ThemeProvider } from "./contexts/ThemeContext";
import { applySeo, seoForPanel } from "./lib/seo";
import { APP_PATHS } from "./lib/appRoutes";
import { PUBLIC_PATHS } from "./lib/publicPaths";
import { hasStoredSupabaseSession, isSupabaseConfigured } from "./lib/supabaseConfig";
import OfflineGate from "./components/system/OfflineGate";
import InstallPrompt from "./components/system/InstallPrompt";

// Every page is split so the public home and /login do not download the panel, chat or admin code.
const Home = lazy(() => import("./pages/Home"));
const AuthPage = lazy(() => import("./pages/Auth"));
const ForgotPasswordPage = lazy(() => import("./pages/Auth").then(module => ({ default: module.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import("./pages/Auth").then(module => ({ default: module.ResetPasswordPage })));
const PublicSite = lazy(() => import("./pages/PublicSite"));
const SharedConversation = lazy(() => import("./pages/SharedConversation"));

function RouteLoading() {
  return <div className="auth-shell" dir="rtl"><div className="auth-card sk-wait-card"><img className="auth-brand-logo" src="/skteam-ring.png" alt="SK Team" width={112} height={112} /><h1>در حال بارگذاری…</h1></div></div>;
}

function Router({ isAdmin, onSignOut, isGuest = false }: { isAdmin: boolean; onSignOut: () => void; isGuest?: boolean }) {
  const home = () => <Home isAdmin={isAdmin} onSignOut={onSignOut} isGuest={isGuest} />;
  return (
    <Switch>
      <Route path="/" component={home} />
      {APP_PATHS.map(path => <Route key={path} path={path} component={home} />)}
      <Route path={"/404"} component={NotFound} />
      {/* Final fallback route */}
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  useEffect(() => {
    const w = window as Window & { __skAppStarted?: boolean; __skBootTimer?: number };
    w.__skAppStarted = true;
    if (w.__skBootTimer) window.clearTimeout(w.__skBootTimer);
  }, []);
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="dark">
        <Toaster />
        <OfflineGate>
          <Suspense fallback={<RouteLoading />}>
            <DoorGate />
          </Suspense>
        </OfflineGate>
        <InstallPrompt />
      </ThemeProvider>
    </ErrorBoundary>
  );
}

/**
 * `/door` is the backup door. It first checks the Cloudflare health URL with a short timeout and
 * sends the visitor to Cloudflare when it answers. When it does not, the same app opens from this
 * backup copy (Render) with a short Persian notice.
 */
function DoorGate() {
  const isDoor = typeof window !== "undefined" && (window.location.pathname.replace(/\/+$/, "") || "/") === "/door";
  const [state, setState] = useState<"checking" | "redirect" | "backup">(isDoor ? "checking" : "redirect");
  const [retrying, setRetrying] = useState(false);
  const alive = useRef(true);

  const check = useCallback(async (fromBackup = false) => {
    if (fromBackup) setRetrying(true);
    else setState("checking");
    const healthy = await isPrimaryHealthy();
    if (!alive.current) return;
    setRetrying(false);
    const target = doorRedirectTarget(healthy);
    if (target) {
      setState("redirect");
      window.location.replace(target);
      return;
    }
    setState("backup");
  }, []);

  useEffect(() => {
    alive.current = true;
    if (isDoor) void check();
    return () => { alive.current = false; };
  }, [isDoor, check]);

  if (!isDoor) return <AuthGate />;
  if (state === "backup") return <><BackupBanner retrying={retrying} onRetry={() => void check(true)} /><AuthGate pathOverride="/" /></>;
  return (
    <div className="auth-shell" dir="rtl">
      <div className="auth-card sk-wait-card">
        <img className="auth-brand-logo" src="/skteam-ring.png" alt="SK Team" width={112} height={112} />
        <h1>{state === "redirect" ? "در حال رفتن به نسخهٔ اصلی…" : "در حال بررسی اتصال…"}</h1>
      </div>
    </div>
  );
}

function AuthGate({ pathOverride }: { pathOverride?: string } = {}) {
  const pathname = pathOverride ?? (typeof window === "undefined" ? "/" : window.location.pathname.replace(/\/+$/, "") || "/");
  // A shared conversation is public and read-only: no sign-in, no panel.
  const shareToken = pathname.startsWith("/share/") ? pathname.slice("/share/".length) : "";
  const isPublicPage = PUBLIC_PATHS.includes(pathname);
  const panelPublicPath = pathname === "/" || pathname === "/invite" || pathname === "/coding" || pathname === "/media";
  const guestOnlyPublic = isPublicPage && !panelPublicPath;
  const noSessionPaths = pathname === "/forgot-password" || pathname === "/reset-password" || shareToken !== "";
  const nativeShell = typeof window !== "undefined" && (window.location.protocol === "capacitor:" || window.location.hostname === "localhost");
  // Guests on /, /login and /signup do not need Supabase JS just to see the page.
  const needsSessionCheck = !noSessionPaths && !guestOnlyPublic && (nativeShell || hasStoredSupabaseSession());
  const shouldCheckSession = isSupabaseConfigured && needsSessionCheck;
  const [loading, setLoading] = useState(shouldCheckSession);
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  // A ?ref= code is kept until sign-up finishes, so the invite is not lost.
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get("ref");
    if (ref) localStorage.setItem("sk-invite-code", ref.trim().toUpperCase().slice(0, 24));
  }, []);

  useEffect(() => {
    if (!shouldCheckSession) return;
    let mounted = true;
    let unsubscribe: (() => void) | undefined;
    const loadRole = async (client: SupabaseClient, currentSession: Session | null) => {
      if (!currentSession) {
        setIsAdmin(false);
        return;
      }
      try {
        const { data: profile } = await client.from("profiles").select("role").eq("id", currentSession.user.id).maybeSingle();
        if (mounted) setIsAdmin(profile?.role === "admin" || profile?.role === "super_admin");
      } catch {
        if (mounted) setIsAdmin(false);
      }
    };
    void import("./lib/supabase").then(({ supabase: client }) => {
      if (!mounted) return;
      const { data: listener } = client.auth.onAuthStateChange((_event, nextSession) => {
        if (!mounted) return;
        setSession(nextSession);
        setLoading(false);
        window.setTimeout(() => { void loadRole(client, nextSession); }, 0);
      });
      unsubscribe = () => listener.subscription.unsubscribe();
      return client.auth.getSession().then(({ data }) => {
        if (!mounted) return;
        setSession(data.session);
        // Never hold the panel on the loading card for a profile query; Home reads the role too.
        setLoading(false);
        void loadRole(client, data.session);
      }).catch(() => { if (mounted) setLoading(false); });
    }).catch(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; unsubscribe?.(); };
  }, [shouldCheckSession]);

  if (shareToken) return <SharedConversation token={shareToken} />;
  if (loading) return <div className="auth-shell"><div className="auth-card sk-wait-card"><img className="auth-brand-logo" src="/skteam-ring.png" alt="SK Team" width={112} height={112} /><h1>در حال بررسی نشست…</h1></div></div>;
  // Public pages carry their own title, description and JSON-LD; the panel and the sign-in page
  // tell search engines not to index them.
  // A signed-in member who opens /invite, /coding or /media gets the app section, not the public page.
  const memberSection = session !== null && ["/invite", "/coding", "/media"].includes(pathname);
  // The public home page is indexable too; a signed-in user still gets the panel at "/".
  if (isPublicPage && !memberSection && !(pathname === "/" && session !== null)) return <PublicSite path={pathname} />;
  if (pathname === "/forgot-password") return <ForgotPasswordPage />;
  if (pathname === "/reset-password") return <ResetPasswordPage />;
  if (!session && (pathname === "/login" || pathname === "/signup")) {
    // Sign-in and sign-up are public pages that search engines may index.
    applySeo({
      title: pathname === "/signup" ? "ساخت حساب جدید | دستیار هوشمند SK Team" : "ورود به پنل | دستیار هوشمند SK Team",
      description: "ورود یا ساخت حساب در دستیار هوشمند فارسی SK Team برای گفت‌وگو، کدنویسی و ساخت عکس و ویدیو با هوش مصنوعی.",
      path: pathname,
      robots: "index, follow",
    });
    return <AuthPage initialMode={pathname === "/signup" ? "signup" : "signin"} onSignedIn={() => window.location.assign("/")} />;
  }
  seoForPanel();
  // Every panel section opens for a guest too; chat, coding and image use a small free guest credit.
  return <Router isAdmin={session ? isAdmin : false} onSignOut={() => { void import("./lib/supabase").then(({ supabase }) => supabase.auth.signOut()); }} isGuest={!session} />;
}

export default App;
