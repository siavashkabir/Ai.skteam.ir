/**
 * A short, one-way mark of a model name. The panel compares marks to notice that the default model
 * changed, without the model name ever leaving the server.
 */
export function modelFingerprint(model: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < model.length; index++) {
    hash ^= model.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
