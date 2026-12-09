import { lazy } from "react";
import { MessageSquare, Code2, Mic, Image as ImageIcon, Video, Music2 } from "lucide-react";
import type { StudioModeDef } from "@/types/studio";

export const studioModes: StudioModeDef[] = [
  { key: "chat",  icon: MessageSquare, labelFa: "گفت‌وگو",      labelEn: "Chat",       labelTr: "Sohbet",    category: "chat",   requiresBackend: false, component: lazy(() => import("./modes/ChatMode")) },
  { key: "agent", icon: Code2,         labelFa: "عامل کدنویسی", labelEn: "Agent",      labelTr: "Ajan",      category: "coding", requiresBackend: true,  component: lazy(() => import("./modes/AgentMode")) },
  { key: "voice", icon: Mic,           labelFa: "صوت زنده",     labelEn: "Live voice", labelTr: "Canlı ses", category: "voice",  requiresBackend: true,  component: lazy(() => import("./modes/LiveVoiceMode")) },
  { key: "image", icon: ImageIcon,     labelFa: "تصویر",        labelEn: "Image",      labelTr: "Görüntü",   category: "image",  requiresBackend: true,  component: lazy(() => import("./modes/ImageMode")) },
  { key: "video", icon: Video,         labelFa: "ویدئو",        labelEn: "Video",      labelTr: "Video",     category: "video",  requiresBackend: true,  component: lazy(() => import("./modes/VideoMode")) },
  { key: "music", icon: Music2,        labelFa: "موسیقی",       labelEn: "Music",      labelTr: "Müzik",     category: "music",  requiresBackend: true,  component: lazy(() => import("./modes/MusicMode")) },
];

export function labelFor(mode: StudioModeDef, language: "fa" | "en" | "tr"): string {
  return language === "en" ? mode.labelEn : language === "tr" ? mode.labelTr : mode.labelFa;
}
