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
