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
