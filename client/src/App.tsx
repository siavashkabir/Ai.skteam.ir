import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import type { Session } from "@supabase/supabase-js";
import { Route, Switch } from "wouter";
import { useEffect, useState } from "react";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Home from "./pages/Home";
import AuthPage, { ForgotPasswordPage, ResetPasswordPage } from "./pages/Auth";
import Landing from "./pages/Landing";
import PublicSite, { PUBLIC_PATHS } from "./pages/PublicSite";
import { applySeo, seoForPanel } from "./lib/seo";
import { APP_PATHS } from "./lib/appRoutes";
import { isSupabaseConfigured, supabase } from "./lib/supabase";
import RobotAvatar from "./components/chat/RobotAvatar";
import BrandTypeLine from "./components/ui/BrandTypeLine";
import OfflineGate from "./components/system/OfflineGate";
import InstallPrompt from "./components/system/InstallPrompt";
import SharedConversation from "./pages/SharedConversation";

// NOTE: About pages
// - When the app has many pages, lazy-load them instead of importing each one above:
//   `const Foo = lazy(() => import("./pages/Foo"))`, and wrap `<Switch>` in `<Suspense>`
// - A page imported above is fetched on every load, and Preview requests each source file
//   separately, so the number of requests grows with the number of pages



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

// NOTE: About Theme
// - First choose a default theme according to your design style (dark or light bg), than change color palette in index.css
//   to keep consistent foreground/background color across components
// - If you want to make theme switchable, pass `switchable` ThemeProvider and use `useTheme` hook

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider
        defaultTheme="dark"
        // switchable
      >
        <TooltipProvider>
          <Toaster />
          <OfflineGate>
            <AuthGate />
          </OfflineGate>
          <InstallPrompt />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

function AuthGate() {
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  // The route lives outside wouter: public pages never depend on the session.
  const pathname = typeof window === "undefined" ? "/" : window.location.pathname.replace(/\/+$/, "") || "/";
  const isPublicPage = PUBLIC_PATHS.includes(pathname);
  // A shared conversation is public and read-only: no sign-in, no panel.
  const shareToken = pathname.startsWith("/share/") ? pathname.slice("/share/".length) : "";

  // A ?ref= code is kept until sign-up finishes, so the invite is not lost.
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get("ref");
    if (ref) localStorage.setItem("sk-invite-code", ref.trim().toUpperCase().slice(0, 24));
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let mounted = true;
    const loadRole = async (currentSession: Session | null) => {
      if (!currentSession) {
        setIsAdmin(false);
        return;
      }
      const { data: profile } = await client.from("profiles").select("role").eq("id", currentSession.user.id).maybeSingle();
      if (mounted) setIsAdmin(profile?.role === "admin" || profile?.role === "super_admin");
    };
    void client.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      // Never hold the panel on the loading card for a profile query; Home reads the role too.
      setLoading(false);
      void loadRole(data.session);
    }).catch(() => { if (mounted) setLoading(false); });
    const { data: listener } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      setLoading(false);
      window.setTimeout(() => { void loadRole(nextSession); }, 0);
    });
    return () => { mounted = false; listener.subscription.unsubscribe(); };
  }, []);

  if (shareToken) return <SharedConversation token={shareToken} />;
  if (loading) return <div className="auth-shell"><div className="auth-card sk-wait-card"><span className="auth-mascot"><RobotAvatar size={64} /></span><span className="eyebrow">دستیار هوشمند SK</span><BrandTypeLine text="دستیار هوشمند پنل SK Team" /><h1>در حال بررسی نشست…</h1></div></div>;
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
    return <AuthPage initialMode={pathname === "/signup" ? "signup" : "signin"} />;
  }
  seoForPanel();
  // Every panel section opens for a guest too; chat, coding and image use a small free guest credit.
  return <Router isAdmin={session ? isAdmin : false} onSignOut={() => { void supabase?.auth.signOut(); }} isGuest={!session} />;
}

function PublicEntry() {
  const [authMode, setAuthMode] = useState<"signin" | "signup" | null>(null);
  if (authMode) return <AuthPage initialMode={authMode} />;
  return <Landing onAuth={setAuthMode} />;
}

export default App;
