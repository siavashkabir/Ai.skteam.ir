/** The three languages the site speaks. Persian is always the default. */
export type AppLanguage = "fa" | "en" | "tr";

export const APP_LANGUAGE_LABELS: Record<AppLanguage, string> = {
  fa: "فارسی",
  en: "English",
  tr: "Türkçe",
};

export function isAppLanguage(value: unknown): value is AppLanguage {
  return value === "fa" || value === "en" || value === "tr";
}

/** Reads a saved language from localStorage; anything else gives Persian. */
export function readStoredLanguage(key: string): AppLanguage {
  try {
    const saved = localStorage.getItem(key);
    if (isAppLanguage(saved)) return saved;
  } catch { /* private mode */ }
  return "fa";
}

export function saveStoredLanguage(key: string, language: AppLanguage): void {
  try {
    localStorage.setItem(key, language);
  } catch { /* private mode */ }
}

export function directionOf(language: AppLanguage): "rtl" | "ltr" {
  return language === "fa" ? "rtl" : "ltr";
}
