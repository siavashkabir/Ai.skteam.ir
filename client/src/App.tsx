import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import type { Session } from "@supabase/supabase-js";
import { Route, Switch } from "wouter";
import { useEffect, useState } from "react";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Home from "./pages/Home";
import AuthPage from "./pages/Auth";
import Landing from "./pages/Landing";
import { isSupabaseConfigured, supabase } from "./lib/supabase";

// NOTE: About pages
// - When the app has many pages, lazy-load them instead of importing each one above:
//   `const Foo = lazy(() => import("./pages/Foo"))`, and wrap `<Switch>` in `<Suspense>`
// - A page imported above is fetched on every load, and Preview requests each source file
//   separately, so the number of requests grows with the number of pages

function Router({ isAdmin, onSignOut }: { isAdmin: boolean; onSignOut: () => void }) {
  // make sure to consider if you need authentication for certain routes
  return (
    <Switch>
      <Route path="/" component={() => <Home isAdmin={isAdmin} onSignOut={onSignOut} />} />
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
          <AuthGate />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

function AuthGate() {
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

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
    void client.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      await loadRole(data.session);
      setLoading(false);
    });
    const { data: listener } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      window.setTimeout(() => { void loadRole(nextSession); }, 0);
    });
    return () => { mounted = false; listener.subscription.unsubscribe(); };
  }, []);

  if (loading) return <div className="auth-shell"><div className="auth-card"><span className="eyebrow">دستیار هوشمند SK</span><h1>در حال بررسی نشست…</h1></div></div>;
  if (!session) return <PublicEntry />;
  return <Router isAdmin={isAdmin} onSignOut={() => { void supabase?.auth.signOut(); }} />;
}

function PublicEntry() {
  const [authMode, setAuthMode] = useState<"signin" | "signup" | null>(null);
  if (authMode) return <AuthPage initialMode={authMode} />;
  return <Landing onAuth={setAuthMode} />;
}

export default App;
