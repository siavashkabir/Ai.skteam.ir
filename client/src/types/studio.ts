import type { LucideIcon } from "lucide-react";
import type { StudioCategory } from "@/lib/normalizeCategory";

export type StudioModeKey = "chat" | "agent" | "voice" | "image" | "video" | "music";
export type JobState = "idle" | "queued" | "running" | "waiting" | "succeeded" | "failed";

export interface StudioModeProps {
  language: "fa" | "en" | "tr";
  isGuest?: boolean;
}

export interface StudioModeDef {
  key: StudioModeKey;
  icon: LucideIcon;
  labelFa: string;
  labelEn: string;
  labelTr: string;
  category: StudioCategory;
  requiresBackend: boolean;
  component: React.LazyExoticComponent<React.ComponentType<StudioModeProps>>;
}
