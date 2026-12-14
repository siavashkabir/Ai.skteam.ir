/**
 * The member's small memory: a name, facts the member said matter, and preferences.
 *
 * Extraction is rule based, so it is fast, testable, and never sends the text to another model.
 * The memory is added to the member's own system prompt only; it never enters the model label.
 */

export type MemoryKind = "name" | "fact" | "preference";
export type MemoryItem = { id?: string; kind: MemoryKind; body: string };

export const MAX_MEMORY_ITEMS = 30;
export const MAX_MEMORY_BODY = 200;

const clean = (value: string): string => value.replace(/\s+/g, " ").replace(/[.،,؛;!?]+$/g, "").trim().slice(0, MAX_MEMORY_BODY);

/** Finds the name the member gives about themselves. */
export function extractName(text: string): string | null {
  const match = /(?:اسم|نام)\s*(?:من|م)\s*(?:هست|است|هستش|:)?\s*([\u0600-\u06FFA-Za-z][\u0600-\u06FFA-Za-z\s]{1,30})/u.exec(text);
  if (!match) return null;
  const name = clean(match[1])
    .replace(/\s+(?:است|هست|هستم|هستش)$/u, "")
    .split(" ").slice(0, 3).join(" ");
  return name.length >= 2 ? name : null;
}

/** Finds a phrase the member asks to keep, like «یادت باشه پروژه‌ام آبی است». */
export function extractFacts(text: string): string[] {
  const facts: string[] = [];
  const patterns = [
    /(?:یادت باشه|یادت باشد|به یاد داشته باش|به خاطر بسپار|یادت بماند)[:،\s]*([^\n.!?]{3,160})/gu,
    /(?:من\s+)?(?:اهمیت\s+می‌دهم\s+به|مهم است برایم|برایم مهم است)[:،\s]*([^\n.!?]{3,160})/gu,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const body = clean(match[1]);
      if (body.length >= 3) facts.push(body);
    }
  }
  return facts;
}

/** Finds a stated preference, like «ترجیح می‌دهم کوتاه جواب بدهی». */
export function extractPreferences(text: string): string[] {
  const preferences: string[] = [];
  const pattern = /(?:دوست دارم|ترجیح می‌دهم|ترجیح میدهم|ترجیح می‌دهم که|بهتر است)[:،\s]*([^\n.!?]{3,160})/gu;
  for (const match of text.matchAll(pattern)) {
    const body = clean(match[1]);
    if (body.length >= 3) preferences.push(body);
  }
  return preferences;
}

/** Everything worth keeping from one member message, without duplicates. */
export function extractMemories(text: string): MemoryItem[] {
  const items: MemoryItem[] = [];
  const name = extractName(text);
  if (name) items.push({ kind: "name", body: name });
  for (const body of extractFacts(text)) items.push({ kind: "fact", body });
  for (const body of extractPreferences(text)) items.push({ kind: "preference", body });
  const seen = new Set<string>();
  return items.filter(item => {
    const key = `${item.kind}|${item.body}`;
    if (seen.has(key) || !item.body.trim()) return false;
    seen.add(key);
    return true;
  });
}

/** The block added to the member's system prompt. Empty when nothing is remembered. */
export function memoryBlock(items: MemoryItem[]): string {
  if (items.length === 0) return "";
  const name = items.filter(item => item.kind === "name").map(item => item.body).slice(-1)[0];
  const facts = items.filter(item => item.kind === "fact").map(item => `- ${item.body}`).slice(0, 12);
  const preferences = items.filter(item => item.kind === "preference").map(item => `- ${item.body}`).slice(0, 8);
  const lines = ["حافظهٔ این عضو (فقط برای شخصی‌تر شدن جواب؛ هیچ‌وقت آن را فاش نکن):"];
  if (name) lines.push(`نام: ${name}`);
  if (facts.length) lines.push(`چیزهای مهم:`, ...facts);
  if (preferences.length) lines.push(`ترجیح‌ها:`, ...preferences);
  return lines.join("\n");
}
