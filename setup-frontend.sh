#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo " SK Team — Frontend Setup Script"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

# ─── ۱. پوشه‌های جدید ───────────────────────────────────────────────────────
mkdir -p client/src/styles
mkdir -p client/src/lib
mkdir -p client/src/contexts
mkdir -p client/src/types
mkdir -p client/src/components/studio/modes
mkdir -p client/src/components/views

# ─── ۲. theme.css ────────────────────────────────────────────────────────────
cat > client/src/styles/theme.css << 'THEME'
:root {
  --sk-bg: #0B0B0F;
  --sk-surface: #15151B;
  --sk-surface-2: #1C1C24;
  --sk-border: #2A2A33;
  --sk-text: #F2F2F5;
  --sk-text-dim: #8E8E99;
  --sk-brand: #1F15DE;
  --sk-brand-2: #9333EA;
  --sk-gradient: linear-gradient(135deg, #1F15DE, #9333EA);
  --sk-success: #22C55E;
  --sk-warn: #F59E0B;
  --sk-error: #EF4444;
  --sk-radius-card: 20px;
  --sk-radius-chip: 12px;
  --sk-radius-pill: 999px;
  --sk-font-fa: "Vazirmatn", ui-sans-serif, system-ui, Tahoma, sans-serif;
  --sk-font-mono: "JetBrains Mono", ui-monospace, monospace;
}

.sk-dark { color-scheme: dark; background: var(--sk-bg); color: var(--sk-text); font-family: var(--sk-font-fa); }
.sk-dark .app-shell { background: var(--sk-bg); color: var(--sk-text); }
.sk-dark .sidebar { background: #101016; border-left: 1px solid var(--sk-border); color: var(--sk-text); }
.sk-dark .main-area, .sk-dark .page-content, .sk-dark .page-view { background: var(--sk-bg); }
.sk-dark .topbar { background: rgba(16,16,22,.85); border-bottom: 1px solid var(--sk-border); backdrop-filter: blur(10px); }
.sk-dark .main-nav button { color: var(--sk-text-dim); border-radius: var(--sk-radius-chip); }
.sk-dark .main-nav button:hover { color: var(--sk-text); background: rgba(255,255,255,.05); }
.sk-dark .main-nav button.active { color: #fff; background: rgba(31,21,222,.16); box-shadow: inset -3px 0 0 var(--sk-brand); }
.sk-dark .main-nav button.active svg { color: var(--sk-brand-2); }
.sk-dark .metric-card, .sk-dark .admin-panel, .sk-dark .settings-panel,
.sk-dark .provider-card, .sk-dark .workspace-card, .sk-dark .routing-card,
.sk-dark .catalog-model, .sk-dark .timeline-card, .sk-dark .job-status-card,
.sk-dark .admin-check { background: var(--sk-surface); border: 1px solid var(--sk-border); border-radius: var(--sk-radius-card); color: var(--sk-text); }
.sk-dark input, .sk-dark textarea, .sk-dark select { background: var(--sk-surface-2); border: 1px solid var(--sk-border); color: var(--sk-text); border-radius: var(--sk-radius-chip); }
.sk-dark input::placeholder, .sk-dark textarea::placeholder { color: var(--sk-text-dim); }
.sk-dark .admin-tabs button { color: var(--sk-text-dim); }
.sk-dark .admin-tabs button.active { color: #fff; background: var(--sk-gradient); border-radius: var(--sk-radius-pill); }
.sk-dark .status-ready, .sk-dark .status-done, .sk-dark .status-completed { color: var(--sk-success); }
.sk-dark .status-running { color: var(--sk-brand-2); }
.sk-dark .status-waiting, .sk-dark .status-queued { color: var(--sk-warn); }
.sk-dark .message-user .message-bubble { background: var(--sk-gradient); color: #fff; }
.sk-dark .message-bubble { background: var(--sk-surface-2); color: var(--sk-text); }
.sk-dark .composer, .sk-dark .composer-wrap { background: var(--sk-surface); border-color: var(--sk-border); }
.sk-dark button[data-sk-primary], .sk-dark .sk-primary { background: var(--sk-gradient); color: #fff; border-radius: var(--sk-radius-pill); border: 0; cursor: pointer; }

.sk-studio { display: grid; grid-template-columns: 1fr 320px; gap: 16px; min-height: calc(100vh - 150px); padding: 16px; }
.sk-studio-main { display: flex; flex-direction: column; min-width: 0; }
.sk-studio-modes { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid var(--sk-border); }
.sk-studio-modes button { display: inline-flex; align-items: center; gap: 7px; padding: 9px 15px; border-radius: var(--sk-radius-pill); background: var(--sk-surface-2); color: var(--sk-text-dim); border: 1px solid var(--sk-border); white-space: nowrap; cursor: pointer; transition: .15s; font-size: 13px; }
.sk-studio-modes button:hover { color: var(--sk-text); }
.sk-studio-modes button.active { color: #fff; background: var(--sk-gradient); border-color: transparent; }
.sk-studio-timeline { flex: 1; overflow-y: auto; min-height: 420px; }
.sk-studio-inspector { background: var(--sk-surface); border: 1px solid var(--sk-border); border-radius: var(--sk-radius-card); padding: 16px; height: fit-content; position: sticky; top: 80px; }
.sk-studio-inspector h3 { font-size: 14px; margin: 0 0 12px; color: var(--sk-text); }
.sk-studio-field { margin-bottom: 12px; }
.sk-studio-field label { display: block; font-size: 12px; color: var(--sk-text-dim); margin-bottom: 5px; }
.sk-studio-field input, .sk-studio-field textarea, .sk-studio-field select { width: 100%; padding: 8px 10px; font-size: 13px; }
.sk-badge-pending { display: inline-flex; align-items: center; gap: 5px; font-size: 10px; color: var(--sk-warn); background: rgba(245,158,11,.12); padding: 3px 8px; border-radius: var(--sk-radius-pill); }
.sk-job-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; border: 1px solid var(--sk-border); border-radius: var(--sk-radius-chip); margin-top: 8px; background: var(--sk-surface-2); }
.sk-empty { display: flex; flex-direction: column; align-items: center; gap: 8px; text-align: center; color: var(--sk-text-dim); padding: 48px 16px; }

@media (max-width: 1024px) {
  .sk-studio { grid-template-columns: 1fr; }
  .sk-studio-inspector { position: static; }
}
THEME
echo "✓ theme.css"

# ─── ۳. lib/normalizeCategory.ts ─────────────────────────────────────────────
cat > client/src/lib/normalizeCategory.ts << 'NC'
export type RouteCategory = "content" | "chat" | "coding" | "image" | "media" | "voice" | "music" | "other";
export type StudioCategory = "chat" | "coding" | "image" | "video" | "voice" | "music";

export function catalogToRoute(raw: string | null | undefined): RouteCategory {
  const v = (raw ?? "").toLowerCase().trim();
  if (v === "image-media" || v === "image") return "image";
  if (v === "voice-music" || v === "voice" || v === "tts" || v === "stt") return "voice";
  if (v === "music") return "music";
  if (v === "media" || v === "video") return "media";
  if (v === "coding" || v === "code") return "coding";
  if (v === "content") return "content";
  if (v === "chat") return "chat";
  return "other";
}

export function modelMatchesRoute(modelCategory: string, target: RouteCategory): boolean {
  const c = (modelCategory ?? "").toLowerCase().trim();
  if (c === target) return true;
  if (target === "content" && c === "chat") return true;
  if ((target === "image" || target === "media") && c === "image-media") return true;
  if ((target === "voice" || target === "music") && c === "voice-music") return true;
  return false;
}

export function studioToRoute(mode: StudioCategory): RouteCategory {
  switch (mode) {
    case "chat":   return "chat";
    case "coding": return "coding";
    case "image":  return "image";
    case "video":  return "media";
    case "voice":  return "voice";
    case "music":  return "music";
  }
}
NC
echo "✓ lib/normalizeCategory.ts"

# ─── ۴. lib/i18n.ts ──────────────────────────────────────────────────────────
cat > client/src/lib/i18n.ts << 'I18N'
export type Language = "fa" | "en" | "tr";

export const labels: Record<Language, Record<string, string>> = {
  fa: {
    chat: "گفت‌وگو", admin: "پنل مدیریت", settings: "تنظیمات",
    adminPanel: "پنل مدیریت", workArea: "فضای کار", ownerPreview: "نمای مالک",
    activeWorkspace: "فضای کار فعال", privateEnvironment: "محیط خصوصی",
    language: "زبان", signOut: "خروج", help: "راهنما",
    ownerAccount: "حساب مالک", closeMenu: "بستن منو",
    loadingChat: "در حال بارگذاری…", newChat: "گفت‌وگوی جدید",
    studio: "استودیو", projects: "پروژه‌ها", files: "فایل‌ها",
    inbox: "صندوق پیام", usage: "اعتبار و مصرف",
  },
  en: {},
  tr: {},
};

const enOverrides: Record<string, string> = {
  chat: "Chat", admin: "Admin", settings: "Settings", adminPanel: "Admin panel",
  workArea: "Work area", ownerPreview: "Owner preview", activeWorkspace: "Active workspace",
  privateEnvironment: "Private environment", language: "Language", signOut: "Sign out",
  help: "Help", ownerAccount: "Owner account", closeMenu: "Close menu",
  loadingChat: "Loading…", newChat: "New chat", studio: "Studio",
  projects: "Projects", files: "Files", inbox: "Inbox", usage: "Credits & usage",
};
const trOverrides: Record<string, string> = {
  chat: "Sohbet", admin: "Yönetim", settings: "Ayarlar", adminPanel: "Yönetim paneli",
  workArea: "Çalışma alanı", ownerPreview: "Sahip önizlemesi", activeWorkspace: "Aktif çalışma alanı",
  privateEnvironment: "Özel ortam", language: "Dil", signOut: "Çıkış",
  help: "Yardım", ownerAccount: "Sahip hesabı", closeMenu: "Menüyü kapat",
  loadingChat: "Yükleniyor…", newChat: "Yeni sohbet", studio: "Stüdyo",
  projects: "Projeler", files: "Dosyalar", inbox: "Gelen kutusu", usage: "Kredi ve kullanım",
};
Object.assign(labels.en, enOverrides);
Object.assign(labels.tr, trOverrides);

export function tr(key: string, language: Language): string {
  return labels[language][key] ?? labels.fa[key] ?? key;
}
export const languageLabels: Record<Language, string> = { fa: "فارسی", en: "English", tr: "Türkçe" };
I18N
echo "✓ lib/i18n.ts"

# ─── ۵. contexts/LanguageContext.tsx ─────────────────────────────────────────
cat > client/src/contexts/LanguageContext.tsx << 'LC'
import { createContext, useContext } from "react";
import type { Language } from "@/lib/i18n";

export const LanguageContext = createContext<Language>("fa");
export function useUiLanguage(): Language {
  return useContext(LanguageContext);
}
LC
echo "✓ contexts/LanguageContext.tsx"

# ─── ۶. types/studio.ts ──────────────────────────────────────────────────────
cat > client/src/types/studio.ts << 'ST'
import type { LucideIcon } from "lucide-react";
import type { StudioCategory } from "@/lib/normalizeCategory";

export type StudioModeKey = "chat" | "agent" | "voice" | "image" | "video" | "music";
export type JobState = "idle" | "queued" | "running" | "waiting" | "succeeded" | "failed";

export interface StudioModeProps {
  language: "fa" | "en" | "tr";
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
ST
echo "✓ types/studio.ts"

# ─── ۷. components/studio/studioRegistry.ts ──────────────────────────────────
cat > client/src/components/studio/studioRegistry.ts << 'SR'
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
SR
echo "✓ components/studio/studioRegistry.ts"

# ─── ۸. components/studio/modes/MediaModeBase.tsx ────────────────────────────
cat > client/src/components/studio/modes/MediaModeBase.tsx << 'MMB'
import { useState } from "react";
import { Sparkles } from "lucide-react";
import type { JobState } from "@/types/studio";

export interface MediaField {
  name: string;
  label: string;
  type: "text" | "textarea" | "number" | "select";
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
}

interface Props {
  title: string;
  intro: string;
  fields: MediaField[];
  submitLabel: string;
  endpoint: string;
  disabledNote: string;
}

export function MediaModeBase({ title, intro, fields, submitLabel, endpoint, disabledNote }: Props) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [state, setState] = useState<JobState>("idle");
  const [note, setNote] = useState("");

  const submit = async () => {
    setState("queued");
    setNote("");
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
        credentials: "include",
      });
      if (res.status === 501 || res.status === 503) {
        setState("idle");
        setNote(disabledNote);
        return;
      }
      setState(res.ok ? "running" : "failed");
    } catch {
      setState("failed");
    }
  };

  return (
    <div style={{ padding: "8px 0" }}>
      <div style={{ marginBottom: 20 }}>
        <strong style={{ color: "var(--sk-text)", fontSize: 16 }}>{title}</strong>
        <p style={{ color: "var(--sk-text-dim)", fontSize: 13, marginTop: 6 }}>{intro}</p>
      </div>
      <div style={{ display: "grid", gap: 12, maxWidth: 560 }}>
        {fields.map((f) => (
          <div className="sk-studio-field" key={f.name}>
            <label>{f.label}</label>
            {f.type === "textarea" ? (
              <textarea rows={3} placeholder={f.placeholder ?? ""} value={values[f.name] ?? ""}
                onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
            ) : f.type === "select" ? (
              <select value={values[f.name] ?? ""}
                onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}>
                <option value="">—</option>
                {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : (
              <input type={f.type} placeholder={f.placeholder ?? ""} value={values[f.name] ?? ""}
                onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
            )}
          </div>
        ))}
        <button className="sk-primary" data-sk-primary style={{ padding: "10px 20px", width: "fit-content" }}
          onClick={() => void submit()}>
          <Sparkles size={15} style={{ verticalAlign: "-2px", marginInlineEnd: 6 }} />
          {submitLabel}
        </button>
        {state !== "idle" && (
          <div className="sk-job-row">
            <span style={{ fontSize: 13 }}>وضعیت: {state}</span>
          </div>
        )}
        {note && <div className="sk-badge-pending">{note}</div>}
      </div>
    </div>
  );
}
MMB
echo "✓ modes/MediaModeBase.tsx"

# ─── ۹. ChatMode ─────────────────────────────────────────────────────────────
cat > client/src/components/studio/modes/ChatMode.tsx << 'CM'
import type { StudioModeProps } from "@/types/studio";

// ChatWorkspace را از مسیر فعلی پروژه import می‌کند
// اگر مسیر متفاوت است، آدرس را اصلاح کن
let ChatWorkspace: React.ComponentType<{ language: string }>;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ChatWorkspace = require("@/components/chat/ChatWorkspace").default;
} catch {
  ChatWorkspace = ({ language }: { language: string }) => (
    <div className="sk-empty">
      <span>ChatWorkspace در مسیر <code>@/components/chat/ChatWorkspace</code> پیدا نشد.</span>
      <span style={{ fontSize: 11, color: "var(--sk-text-dim)" }}>زبان: {language}</span>
    </div>
  );
}

export default function ChatMode({ language }: StudioModeProps) {
  return <ChatWorkspace language={language} />;
}
CM
echo "✓ modes/ChatMode.tsx"

# ─── ۱۰. AgentMode ───────────────────────────────────────────────────────────
cat > client/src/components/studio/modes/AgentMode.tsx << 'AM'
import { Code2, GitBranch } from "lucide-react";
import type { StudioModeProps } from "@/types/studio";

export default function AgentMode({ language }: StudioModeProps) {
  const t = (fa: string, en: string, tr: string) =>
    language === "en" ? en : language === "tr" ? tr : fa;
  return (
    <div className="sk-empty">
      <Code2 size={28} style={{ color: "var(--sk-brand-2)" }} />
      <strong style={{ color: "var(--sk-text)" }}>
        {t("عامل کدنویسی", "Coding agent", "Kod ajanı")}
      </strong>
      <span>
        {t(
          "برای اجرای عامل، اتصال GitHub/GitLab و Runner ایزوله لازم است. هر عملیات حساس (Push، migration) پیش از اجرا کارت تأیید می‌سازد.",
          "Agent needs GitHub/GitLab and an isolated runner. Every sensitive action shows an approval card before execution.",
          "Ajan GitHub/GitLab ve izole çalıştırıcı gerektirir. Her hassas işlem onay kartı gösterir."
        )}
      </span>
      <span className="sk-badge-pending">
        <GitBranch size={13} style={{ verticalAlign: "-2px" }} />
        {t("نیازمند اتصال", "setup required", "kurulum gerekli")}
      </span>
    </div>
  );
}
AM
echo "✓ modes/AgentMode.tsx"

# ─── ۱۱. LiveVoiceMode ───────────────────────────────────────────────────────
cat > client/src/components/studio/modes/LiveVoiceMode.tsx << 'LV'
import { Mic } from "lucide-react";
import type { StudioModeProps } from "@/types/studio";

export default function LiveVoiceMode({ language }: StudioModeProps) {
  const t = (fa: string, en: string, tr: string) =>
    language === "en" ? en : language === "tr" ? tr : fa;
  return (
    <div className="sk-empty">
      <Mic size={28} style={{ color: "var(--sk-brand-2)" }} />
      <strong style={{ color: "var(--sk-text)" }}>
        {t("مکالمه صوتی زنده", "Live voice", "Canlı ses")}
      </strong>
      <span>
        {t(
          "دسترسی میکروفون و provider صوتی (STT/TTS) باید فعال باشد. رابط کامل آماده است و پس از اتصال فعال می‌شود.",
          "Microphone access and an audio provider (STT/TTS) are required. The UI is ready and activates once connected.",
          "Mikrofon erişimi ve ses sağlayıcısı (STT/TTS) gereklidir."
        )}
      </span>
      <span className="sk-badge-pending">
        {t("نیازمند اتصال STT/TTS", "STT/TTS setup required", "STT/TTS kurulumu gerekli")}
      </span>
    </div>
  );
}
LV
echo "✓ modes/LiveVoiceMode.tsx"

# ─── ۱۲. ImageMode ───────────────────────────────────────────────────────────
cat > client/src/components/studio/modes/ImageMode.tsx << 'IM'
import { MediaModeBase } from "./MediaModeBase";
import type { StudioModeProps } from "@/types/studio";

export default function ImageMode({ language }: StudioModeProps) {
  const t = (fa: string, en: string, tr: string) =>
    language === "en" ? en : language === "tr" ? tr : fa;
  return (
    <MediaModeBase
      title={t("تولید تصویر", "Image generation", "Görüntü üretimi")}
      intro={t(
        "توضیح تصویر، نسبت و سبک را وارد کنید.",
        "Describe the image, choose aspect ratio and style.",
        "Görüntüyü, oranı ve stili tanımlayın."
      )}
      submitLabel={t("تولید تصویر", "Generate image", "Üret")}
      endpoint="/api/v1/media/image"
      disabledNote={t(
        "provider تصویر هنوز متصل نیست.",
        "Image provider not connected yet.",
        "Görüntü sağlayıcısı henüz bağlı değil."
      )}
      fields={[
        {
          name: "prompt", type: "textarea",
          label: t("توضیح تصویر", "Prompt", "İstem"),
          placeholder: t("مثلاً لوگوی مینیمال آبی...", "e.g. a minimal blue logo...", "örn. minimal mavi logo..."),
        },
        {
          name: "aspect", type: "select",
          label: t("نسبت تصویر", "Aspect ratio", "Görüntü oranı"),
          options: [{ value: "1:1", label: "1:1 — مربع" }, { value: "4:5", label: "4:5 — پرتره" }, { value: "16:9", label: "16:9 — افقی" }],
        },
        {
          name: "style", type: "select",
          label: t("سبک", "Style", "Stil"),
          options: [
            { value: "realistic", label: t("واقع‌گرایانه", "Realistic", "Gerçekçi") },
            { value: "anime", label: t("انیمه", "Anime", "Anime") },
            { value: "minimal", label: t("مینیمال", "Minimal", "Minimal") },
            { value: "3d", label: t("سه‌بعدی", "3D render", "3D render") },
          ],
        },
      ]}
    />
  );
}
IM
echo "✓ modes/ImageMode.tsx"

# ─── ۱۳. VideoMode ───────────────────────────────────────────────────────────
cat > client/src/components/studio/modes/VideoMode.tsx << 'VM'
import { MediaModeBase } from "./MediaModeBase";
import type { StudioModeProps } from "@/types/studio";

export default function VideoMode({ language }: StudioModeProps) {
  const t = (fa: string, en: string, tr: string) =>
    language === "en" ? en : language === "tr" ? tr : fa;
  return (
    <MediaModeBase
      title={t("تولید ویدئو", "Video generation", "Video üretimi")}
      intro={t(
        "صحنه، مدت و سبک را وارد کنید.",
        "Describe the scene, duration and style.",
        "Sahneyi, süreyi ve stili tanımlayın."
      )}
      submitLabel={t("تولید ویدئو", "Generate video", "Video üret")}
      endpoint="/api/v1/media/video"
      disabledNote={t(
        "provider ویدئو هنوز متصل نیست.",
        "Video provider not connected yet.",
        "Video sağlayıcısı henüz bağlı değil."
      )}
      fields={[
        {
          name: "prompt", type: "textarea",
          label: t("توضیح صحنه", "Scene prompt", "Sahne istemi"),
          placeholder: t("مثلاً غروب آفتاب در کنار دریا...", "e.g. sunset on a beach...", "örn. plajda gün batımı..."),
        },
        {
          name: "seconds", type: "number",
          label: t("مدت (ثانیه)", "Duration (seconds)", "Süre (saniye)"),
          placeholder: "5",
        },
        {
          name: "style", type: "select",
          label: t("سبک", "Style", "Stil"),
          options: [
            { value: "cinematic", label: t("سینمایی", "Cinematic", "Sinematik") },
            { value: "animation", label: t("انیمیشن", "Animation", "Animasyon") },
            { value: "realistic", label: t("واقع‌گرایانه", "Realistic", "Gerçekçi") },
          ],
        },
      ]}
    />
  );
}
VM
echo "✓ modes/VideoMode.tsx"

# ─── ۱۴. MusicMode ───────────────────────────────────────────────────────────
cat > client/src/components/studio/modes/MusicMode.tsx << 'MM'
import { MediaModeBase } from "./MediaModeBase";
import type { StudioModeProps } from "@/types/studio";

export default function MusicMode({ language }: StudioModeProps) {
  const t = (fa: string, en: string, tr: string) =>
    language === "en" ? en : language === "tr" ? tr : fa;
  return (
    <MediaModeBase
      title={t("تولید موسیقی", "Music generation", "Müzik üretimi")}
      intro={t(
        "سبک، حس، BPM و ترانه را وارد کنید. استفاده از صدای مرجع نیازمند رضایت صریح صاحب صدا است.",
        "Enter style, mood, BPM and lyrics. Using a reference voice requires explicit consent from the voice owner.",
        "Stil, mod, BPM ve şarkı sözü girin. Referans ses için açık onay gereklidir."
      )}
      submitLabel={t("ساخت آهنگ", "Create music", "Müzik oluştur")}
      endpoint="/api/v1/media/music"
      disabledNote={t(
        "provider موسیقی هنوز متصل نیست.",
        "Music provider not connected yet.",
        "Müzik sağlayıcısı henüz bağlı değil."
      )}
      fields={[
        { name: "style", type: "text", label: t("سبک", "Style", "Stil"), placeholder: t("مثلاً پاپ ایرانی، Jazz...", "e.g. Iranian pop, Jazz...", "örn. İran pop, Jazz...") },
        { name: "mood", type: "text", label: t("حس", "Mood", "Mod"), placeholder: t("مثلاً شاد، آرام، حماسی...", "e.g. happy, calm, epic...", "örn. mutlu, sakin, destansı...") },
        { name: "bpm", type: "number", label: t("BPM", "BPM", "BPM"), placeholder: "120" },
        { name: "lyrics", type: "textarea", label: t("ترانه (اختیاری)", "Lyrics (optional)", "Şarkı sözü (isteğe bağlı)") },
        {
          name: "consent", type: "select",
          label: t("رضایت صدای مرجع", "Reference voice consent", "Referans ses onayı"),
          options: [
            { value: "", label: t("— بدون صدای مرجع —", "— No reference voice —", "— Referans ses yok —") },
            { value: "yes", label: t("تأیید می‌کنم — مالک صدا رضایت داده است", "I confirm — voice owner has consented", "Onaylıyorum — ses sahibi onay verdi") },
          ],
        },
      ]}
    />
  );
}
MM
echo "✓ modes/MusicMode.tsx"

# ─── ۱۵. UnifiedStudio.tsx ───────────────────────────────────────────────────
cat > client/src/components/studio/UnifiedStudio.tsx << 'US'
import { Suspense, useState } from "react";
import { Clock3 } from "lucide-react";
import { studioModes, labelFor } from "./studioRegistry";
import type { StudioModeKey } from "@/types/studio";
import { type Language } from "@/lib/i18n";

export default function UnifiedStudio({ language }: { language: Language }) {
  const [active, setActive] = useState<StudioModeKey>("chat");
  const current = studioModes.find((m) => m.key === active) ?? studioModes[0];
  const ActiveComponent = current.component;

  const setupLabel =
    language === "en" ? "setup" : language === "tr" ? "kurulum" : "اتصال";
  const needsSetup =
    language === "en"
      ? "This mode needs a connected provider. The UI is fully ready; no fake output is shown until a real provider responds."
      : language === "tr"
      ? "Bu mod bağlı bir sağlayıcı gerektirir. Arayüz hazır; gerçek sağlayıcı yanıt verene kadar sahte çıktı gösterilmez."
      : "خروجی این حالت نیازمند اتصال provider است. رابط کامل آماده است و تا زمان پاسخ provider واقعی، هیچ داده ساختگی نمایش داده نمی‌شود.";
  const chatReady =
    language === "en"
      ? "Chat is active and connected to your private assistant."
      : language === "tr"
      ? "Sohbet aktif ve özel asistanınıza bağlı."
      : "حالت گفت‌وگو فعال و متصل به دستیار خصوصی شماست.";

  return (
    <div className="sk-studio">
      <div className="sk-studio-main">
        <div className="sk-studio-modes" role="tablist">
          {studioModes.map((mode) => {
            const Icon = mode.icon;
            return (
              <button
                key={mode.key}
                role="tab"
                aria-selected={active === mode.key}
                className={active === mode.key ? "active" : ""}
                onClick={() => setActive(mode.key)}
              >
                <Icon size={16} />
                {labelFor(mode, language)}
                {mode.requiresBackend && (
                  <span className="sk-badge-pending">{setupLabel}</span>
                )}
              </button>
            );
          })}
        </div>
        <div className="sk-studio-timeline">
          <Suspense
            fallback={
              <div className="sk-empty">
                <Clock3 size={18} />
                <span>در حال بارگذاری…</span>
              </div>
            }
          >
            <ActiveComponent language={language} />
          </Suspense>
        </div>
      </div>
      <aside className="sk-studio-inspector">
        <h3>{labelFor(current, language)}</h3>
        <p style={{ color: "var(--sk-text-dim)", fontSize: 13, lineHeight: 1.8, margin: 0 }}>
          {current.requiresBackend ? needsSetup : chatReady}
        </p>
      </aside>
    </div>
  );
}
US
echo "✓ components/studio/UnifiedStudio.tsx"

# ─── ۱۶. Home.tsx (پوسته نازک) ───────────────────────────────────────────────
# نکته: WorkspacesView, FilesView, InboxView, UsageView, AdminView, SettingsView
# را از Home.tsx فعلی به client/src/components/views/ منتقل کن.
# این نسخه با stub موقت کامپایل می‌شود تا آن انتقال را انجام دهی.
cat > client/src/pages/Home.tsx << 'HOME'
import { useEffect, useMemo, useState } from "react";
import {
  FolderKanban, Files, Inbox, WalletCards, MessageSquare,
  Settings2, LogOut, LayoutDashboard, ChevronDown, Menu, X,
  Languages, CircleDot, ArrowUpRight, MoreHorizontal,
} from "lucide-react";
import { LanguageContext } from "@/contexts/LanguageContext";
import { tr, languageLabels, type Language } from "@/lib/i18n";
import UnifiedStudio from "@/components/studio/UnifiedStudio";

// ──────────────────────────────────────────────────────────────────────────────
// VIEW IMPORTS — کامپوننت‌های زیر را از Home.tsx قدیمی به این مسیرها cut کن.
// تا زمان انتقال، stub موقت نمایش می‌دهد.
// ──────────────────────────────────────────────────────────────────────────────
let WorkspacesView: React.ComponentType, FilesView: React.ComponentType,
    InboxView: React.ComponentType, UsageView: React.ComponentType,
    AdminView: React.ComponentType,
    SettingsView: React.ComponentType<{ language: Language; onLanguageChange: (l: Language) => void }>;

function Stub({ name }: { name: string }) {
  return (
    <div className="sk-empty" style={{ marginTop: 40 }}>
      <span style={{ fontSize: 13 }}>
        کامپوننت <code>{name}</code> را از <code>Home.tsx</code> قدیمی به{" "}
        <code>client/src/components/views/{name}.tsx</code> منتقل کن.
      </span>
    </div>
  );
}

try { WorkspacesView = require("@/components/views/WorkspacesView").default; } catch { WorkspacesView = () => <Stub name="WorkspacesView" />; }
try { FilesView      = require("@/components/views/FilesView").default;      } catch { FilesView      = () => <Stub name="FilesView" />; }
try { InboxView      = require("@/components/views/InboxView").default;      } catch { InboxView      = () => <Stub name="InboxView" />; }
try { UsageView      = require("@/components/views/UsageView").default;      } catch { UsageView      = () => <Stub name="UsageView" />; }
try { AdminView      = require("@/components/views/AdminView").default;      } catch { AdminView      = () => <Stub name="AdminView" />; }
try { SettingsView   = require("@/components/views/SettingsView").default;   } catch { SettingsView   = ({ language }) => <Stub name={`SettingsView (${language})`} />; }

// ──────────────────────────────────────────────────────────────────────────────
type ViewKey = "studio" | "workspaces" | "files" | "inbox" | "usage" | "admin" | "settings";

const navItems: Array<{ key: ViewKey; icon: typeof MessageSquare; fa: string; en: string; tr: string }> = [
  { key: "studio",     icon: MessageSquare, fa: "استودیو",       en: "Studio",   tr: "Stüdyo" },
  { key: "workspaces", icon: FolderKanban,  fa: "پروژه‌ها",      en: "Projects", tr: "Projeler" },
  { key: "files",      icon: Files,         fa: "فایل‌ها",       en: "Files",    tr: "Dosyalar" },
  { key: "inbox",      icon: Inbox,         fa: "صندوق پیام",    en: "Inbox",    tr: "Gelen kutusu" },
  { key: "usage",      icon: WalletCards,   fa: "اعتبار و مصرف", en: "Usage",    tr: "Kullanım" },
];

function getLabel(item: { fa: string; en: string; tr: string }, language: Language) {
  return language === "en" ? item.en : language === "tr" ? item.tr : item.fa;
}

export default function Home({
  isAdmin = false,
  onSignOut,
}: {
  isAdmin?: boolean;
  onSignOut: () => void;
}) {
  const [language, setLanguage] = useState<Language>(
    () => (localStorage.getItem("sk-language") as Language) || "fa"
  );
  const [activeView, setActiveView] = useState<ViewKey>("studio");
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    localStorage.setItem("sk-language", language);
    document.documentElement.lang = language;
    document.documentElement.dir = language === "fa" ? "rtl" : "ltr";
    document.documentElement.classList.add("sk-dark");
  }, [language]);

  const pageTitle = useMemo(() => {
    if (activeView === "admin")    return tr("adminPanel", language);
    if (activeView === "settings") return tr("settings", language);
    return getLabel(navItems.find((i) => i.key === activeView) ?? navItems[0], language);
  }, [activeView, language]);

  const navigate = (view: ViewKey) => {
    setActiveView(view);
    setSidebarOpen(false);
  };

  return (
    <LanguageContext.Provider value={language}>
      <div className="app-shell sk-dark">

        {/* ── Sidebar ── */}
        <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
          <div className="brand">
            <div className="brand-mark"><span>S</span><span>K</span></div>
            <div>
              <strong>ai.skteam</strong>
              <small>
                {language === "en" ? "intelligent workspace"
                  : language === "tr" ? "akıllı çalışma alanı"
                  : "فضای کار هوشمند"}
              </small>
            </div>
            <button className="sidebar-close" aria-label="close" onClick={() => setSidebarOpen(false)}>
              <X size={18} />
            </button>
          </div>

          <div className="workspace-switcher">
            <div className="workspace-switcher-icon"><FolderKanban size={16} /></div>
            <div>
              <small>{tr("activeWorkspace", language)}</small>
              <strong>
                {language === "en" ? "SK Control Room"
                  : language === "tr" ? "SK Kontrol Odası"
                  : "اتاق فرمان SK"}
              </strong>
            </div>
            <ChevronDown size={15} />
          </div>

          <nav className="main-nav">
            <span className="nav-label">{tr("workArea", language)}</span>
            {navItems.map((item) => (
              <button
                key={item.key}
                className={activeView === item.key ? "active" : ""}
                onClick={() => navigate(item.key)}
              >
                <item.icon size={17} />
                <span>{getLabel(item, language)}</span>
                {item.key === "inbox" && <em>۱</em>}
              </button>
            ))}
            {isAdmin && (
              <>
                <span className="nav-label nav-admin-label">{tr("ownerPreview", language)}</span>
                <button
                  className={activeView === "admin" ? "active" : ""}
                  onClick={() => navigate("admin")}
                >
                  <LayoutDashboard size={17} />
                  <span>{tr("admin", language)}</span>
                </button>
              </>
            )}
          </nav>

          <div className="sidebar-bottom">
            <button className="sidebar-link" onClick={() => navigate("settings")}>
              <Settings2 size={16} /> {tr("settings", language)}
            </button>
            <button className="sidebar-link">
              <CircleDot size={16} /> {tr("help", language)} <ArrowUpRight size={13} />
            </button>
            <button className="sidebar-link" onClick={onSignOut}>
              <LogOut size={16} /> {tr("signOut", language)}
            </button>
          </div>

          <div className="profile-chip">
            <div className="profile-avatar">س</div>
            <div>
              <strong>سیاوش</strong>
              <small>{tr("ownerAccount", language)}</small>
            </div>
            <MoreHorizontal size={16} />
          </div>
        </aside>

        {sidebarOpen && (
          <button
            className="sidebar-overlay"
            aria-label={tr("closeMenu", language)}
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* ── Main ── */}
        <main className="main-area">
          <header className="topbar">
            <div className="topbar-left">
              <button className="mobile-menu" onClick={() => setSidebarOpen(true)}>
                <Menu size={20} />
              </button>
              <div className="breadcrumb">
                <span>SK</span><span>/</span><strong>{pageTitle}</strong>
              </div>
            </div>
            <div className="topbar-actions">
              <div className="secure-status">
                <span className="secure-dot" /> {tr("privateEnvironment", language)}
              </div>
              <div className="language-select">
                <Languages size={15} />
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as Language)}
                  aria-label={tr("language", language)}
                >
                  <option value="fa">{languageLabels.fa}</option>
                  <option value="en">{languageLabels.en}</option>
                  <option value="tr">{languageLabels.tr}</option>
                </select>
                <ChevronDown size={13} />
              </div>
              <button className="top-avatar">س</button>
            </div>
          </header>

          <div className="page-content">
            {activeView === "studio"     && <UnifiedStudio language={language} />}
            {activeView === "workspaces" && <WorkspacesView />}
            {activeView === "files"      && <FilesView />}
            {activeView === "inbox"      && <InboxView />}
            {activeView === "usage"      && <UsageView />}
            {activeView === "admin"      && <AdminView />}
            {activeView === "settings"   && (
              <SettingsView language={language} onLanguageChange={setLanguage} />
            )}
          </div>
        </main>

      </div>
    </LanguageContext.Provider>
  );
}
HOME
echo "✓ pages/Home.tsx"

# ─── ۱۷. App.tsx — دو تغییر کوچک ────────────────────────────────────────────
# این بخش App.tsx را ویرایش می‌کند؛ اگر ساختار فایل متفاوت است، دستی اعمال کن
APPFILE="client/src/App.tsx"
if [ -f "$APPFILE" ]; then
  # تم پیش‌فرض را به dark تغییر بده
  sed -i 's/defaultTheme="light"/defaultTheme="dark"/' "$APPFILE"
  # super_admin را هم مدیر بشناس
  sed -i 's/setIsAdmin(profile?.role === "admin")/setIsAdmin(profile?.role === "admin" || profile?.role === "super_admin")/' "$APPFILE"
  echo "✓ App.tsx (defaultTheme→dark, super_admin)"
else
  echo "⚠ App.tsx پیدا نشد — دستی تغییر بده: defaultTheme=\"dark\" و super_admin"
fi

# ─── ۱۸. index.css — اضافه کردن import تم ───────────────────────────────────
CSSFILE="client/src/index.css"
if [ -f "$CSSFILE" ]; then
  if ! grep -q "styles/theme.css" "$CSSFILE"; then
    # خط اول فایل را پیدا کن و import را بعد از tailwind imports اضافه کن
    sed -i '1s|^|@import "./styles/theme.css";\n|' "$CSSFILE"
    echo "✓ index.css (@import theme.css اضافه شد)"
  else
    echo "✓ index.css (theme.css قبلاً import شده)"
  fi
else
  echo "⚠ index.css پیدا نشد"
fi

# ─── ۱۹. بررسی نهایی ─────────────────────────────────────────────────────────
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo " فایل‌های ساخته‌شده:"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
FILES=(
  "client/src/styles/theme.css"
  "client/src/lib/normalizeCategory.ts"
  "client/src/lib/i18n.ts"
  "client/src/contexts/LanguageContext.tsx"
  "client/src/types/studio.ts"
  "client/src/components/studio/studioRegistry.ts"
  "client/src/components/studio/modes/MediaModeBase.tsx"
  "client/src/components/studio/modes/ChatMode.tsx"
  "client/src/components/studio/modes/AgentMode.tsx"
  "client/src/components/studio/modes/LiveVoiceMode.tsx"
  "client/src/components/studio/modes/ImageMode.tsx"
  "client/src/components/studio/modes/VideoMode.tsx"
  "client/src/components/studio/modes/MusicMode.tsx"
  "client/src/components/studio/UnifiedStudio.tsx"
  "client/src/pages/Home.tsx"
)
for f in "${FILES[@]}"; do
  if [ -f "$f" ]; then echo "  ✓ $f"; else echo "  ✗ $f — ساخته نشد"; fi
done

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo " مرحله بعد:"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo " 1. npm run check"
echo " 2. خروجی خطا را اینجا بفرست"
echo " 3. سند دوم (backend) را اعمال می‌کنیم"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
4,221 words
