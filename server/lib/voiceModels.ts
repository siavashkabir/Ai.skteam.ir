/** Picks the model that turns voice into text, so a chat model never receives raw audio. */

/** Speech-to-text names: only these models can read an audio file. */
export const TRANSCRIBE_PATTERN = /(whisper|transcri|speech[\s-]?to[\s-]?text|stt|audio[\s-]?text|nova-2|scribe)/i;

export function canTranscribeModel(catalogKey: string | null | undefined): boolean {
  return typeof catalogKey === "string" && TRANSCRIBE_PATTERN.test(catalogKey);
}

export type TranscriptionCandidate = {
  modelId: string;
  catalogKey: string;
  enabled: boolean;
  availability: string;
  providerId: string;
  providerEnabled: boolean;
  endpoint: string | null;
  sortOrder: number;
};

/** The first enabled, available transcription model in the admin order of the voice category. */
export function selectTranscriptionModel(candidates: TranscriptionCandidate[]): TranscriptionCandidate | null {
  const usable = candidates
    .filter(item => item.enabled && item.availability === "available" && item.providerEnabled && Boolean(item.endpoint))
    .filter(item => canTranscribeModel(item.catalogKey))
    .sort((a, b) => a.sortOrder - b.sortOrder);
  return usable[0] ?? null;
}
