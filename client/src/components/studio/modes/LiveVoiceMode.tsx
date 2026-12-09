import VoiceStudio from "@/components/studio/voice/VoiceStudio";
import type { StudioModeProps } from "@/types/studio";

export default function LiveVoiceMode({ language }: StudioModeProps) {
  return <VoiceStudio language={language} />;
}
