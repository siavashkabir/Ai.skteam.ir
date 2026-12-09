import type { ReactNode } from "react";

export function ThemeProvider({ children, defaultTheme = "light" }: { children: ReactNode; defaultTheme?: string; switchable?: boolean }) {
  return <div data-theme={defaultTheme}>{children}</div>;
}
