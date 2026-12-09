import { createContext, useContext } from "react";
import type { Language } from "@/lib/i18n";

export const LanguageContext = createContext<Language>("fa");
export function useUiLanguage(): Language {
  return useContext(LanguageContext);
}
