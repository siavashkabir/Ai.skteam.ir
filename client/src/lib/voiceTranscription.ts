/** Which models in the "voice" category can turn audio into text (mirror of the server rule). */
export const TRANSCRIBE_PATTERN = /(whisper|transcri|speech[\s-]?to[\s-]?text|stt|audio[\s-]?text|nova-2|scribe)/i;

export function canTranscribe(catalogKey: string | null | undefined): boolean {
  return typeof catalogKey === "string" && TRANSCRIBE_PATTERN.test(catalogKey);
}
