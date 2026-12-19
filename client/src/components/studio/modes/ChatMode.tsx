import ChatWorkspace from "@/components/chat/ChatWorkspace";
import type { StudioModeProps } from "@/types/studio";

export default function ChatMode({ language, isGuest = false }: StudioModeProps) {
  return <ChatWorkspace language={language} isGuest={isGuest} />;
}
