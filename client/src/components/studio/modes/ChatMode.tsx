import ChatWorkspace from "@/components/chat/ChatWorkspace";
import type { StudioModeProps } from "@/types/studio";

export default function ChatMode({ language }: StudioModeProps) {
  return <ChatWorkspace language={language} />;
}
