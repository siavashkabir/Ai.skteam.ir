import ImageStudio from "@/components/studio/media/ImageStudio";
import type { StudioModeProps } from "@/types/studio";

export default function ImageMode({ language }: StudioModeProps) {
  return <ImageStudio language={language} />;
}
