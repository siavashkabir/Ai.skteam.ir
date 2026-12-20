/** The agent never reads the whole repo: it scores paths against the request and stops at the caps. */
import type { GithubTreeEntry } from "../integrations/github";

export const MAX_FILES = 20;
export const MAX_BYTES = 200_000;

const SKIP_DIRS = ["node_modules/", ".git/", "dist/", "build/", ".next/", "coverage/", "vendor/"];
const SKIP_FILES = ["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lockb"];
const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|mp4|mp3|woff2?|ttf|otf|so|dll|exe)$/i;

const FA_STOPWORDS = new Set([
  "یک", "به", "در", "از", "را", "و", "که", "این", "آن", "برای", "با", "تا", "روی", "هم", "می", "کن", "کنم",
  "کنید", "بساز", "بسازید", "ایجاد", "اضافه", "لطفا", "لطفاً", "شود", "بشود", "دارد", "بده", "بدهد", "یک",
  "آن", "چه", "چی", "کجا", "چطور", "لطف", "می‌خواهم", "میخواهم", "خواهم", "باید", "شامل", "داخل", "کنار",
]);

const EN_STOPWORDS = new Set([
  "the", "and", "for", "with", "this", "that", "from", "into", "please", "file", "files", "make", "create",
  "add", "new", "fix", "update", "change", "code", "line", "lines", "use", "using", "all", "have", "has", "was",
]);

/** Common Persian development words mapped to the English words that usually appear in paths. */
const FA_TO_EN: Record<string, string[]> = {
  "فایل": ["file"], "فایلی": ["file"], "فایل‌ها": ["files"], "پوشه": ["folder", "dir"], "مسیر": ["path"],
  "کد": ["code", "src"], "سورس": ["src"], "تست": ["test"], "تست‌ها": ["test"], "خطا": ["error"], "باگ": ["bug"],
  "ورود": ["login", "auth", "signin"], "خروج": ["logout"], "ثبت‌نام": ["signup", "register"], "کاربر": ["user", "member"],
  "کاربران": ["users", "members"], "مدیر": ["admin"], "مالک": ["owner"], "پنل": ["panel"], "صفحه": ["page"],
  "تنظیمات": ["settings", "config"], "پیکربندی": ["config"], "دکمه": ["button"], "فرم": ["form"], "فهرست": ["list"],
  "لیست": ["list"], "جدول": ["table"], "پیام": ["message"], "پیام‌ها": ["messages"], "چت": ["chat"], "گفتگو": ["chat"],
  "عکس": ["image", "photo"], "تصویر": ["image"], "ویدیو": ["video"], "فیلم": ["video"], "صدا": ["voice", "audio"],
  "آهنگ": ["music", "song"], "موسیقی": ["music"], "رسانه": ["media"], "فایلهای": ["files"],
  "ذخیره": ["save", "store"], "خواندن": ["read", "load"], "نوشتن": ["write"], "حذف": ["delete", "remove"],
  "تغییر": ["change", "edit"], "ویرایش": ["edit"], "اصلاح": ["fix"], "رفع": ["fix"], "ساخت": ["create", "build"],
  "گزارش": ["report"], "سلامت": ["health"], "مستندات": ["docs"], "راهنما": ["readme", "guide"], "امنیت": ["security", "auth"],
  "شبکه": ["network"], "دیتابیس": ["db", "database"], "پایگاه": ["db", "database"], "پرداخت": ["payment"], "سفارش": ["order"],
  "کدنویسی": ["coding"], "عامل": ["agent"], "مدل": ["model"], "کلید": ["key"], "اعتبار": ["credit"], "سهمیه": ["quota"],
  "صفحه‌بندی": ["pagination"], "جستجو": ["search"], "اعلان": ["notification"], "ایمیل": ["email"], "پروفایل": ["profile"],
  "حساب": ["account"], "نقش": ["role"], "دسترسی": ["access", "permission"], "گیت‌هاب": ["github"], "شاخه": ["branch"],
  "کامیت": ["commit"], "ورک‌فلو": ["workflow"], "ساختار": ["structure"], "پیکسل": ["pixel"], "موبایل": ["mobile"],
  "اندروید": ["android"], "کلاینت": ["client"], "سرور": ["server"], "مسیرها": ["routes"], "مسیریابی": ["routing"],
};

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[أإآ]/g, "ا")
    .replace(/\u200c/g, " ");
}

function isPersianWord(word: string): boolean {
  return /[\u0600-\u06FF]/.test(word);
}

/** Explicit paths in the request, e.g. `docs/agent-health.txt` or `src/app.tsx`. */
export function requestedPaths(request: string): string[] {
  const matches = request.match(/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+|[A-Za-z0-9_-]+\.(?:tsx?|jsx?|json|md|txt|css|html|py|sql|ya?ml|sh)/gi) ?? [];
  return [...new Set(matches.map(match => normalize(match).replace(/^\.\//, "")))];
}

/** True when the request asks to create a file (even if that file does not exist yet). */
export function isCreateFileRequest(request: string): boolean {
  const text = normalize(request);
  if (/(بساز|بسازید|ایجاد\s*کن|اضافه\s*کن|فایل\s+جدید|فایل\s+تازه|بنویس|درست\s*کن)/.test(text)) return true;
  return /(create|make|add|write|new)\s+(a\s+|an\s+|the\s+|new\s+)?(file|document|doc|test|script|folder|directory|module|component)\b|\bnew\s+file\b/i.test(request);
}

export function pickFiles(entries: GithubTreeEntry[], request: string, limits = { maxFiles: MAX_FILES, maxBytes: MAX_BYTES }) {
  const text = normalize(request);
  const rawTokens = text.split(/[^\p{L}\p{N}_.-]+/u).map(token => token.trim()).filter(Boolean);
  const words = [...new Set(rawTokens.filter(token => (isPersianWord(token) ? token.length > 1 && !FA_STOPWORDS.has(token) : token.length > 2 && !EN_STOPWORDS.has(token))))];
  // Each request word has its own form plus English path keywords for Persian words.
  const terms = new Map<string, number>();
  for (const word of words) {
    terms.set(word, Math.max(terms.get(word) ?? 0, 10));
    for (const english of FA_TO_EN[word] ?? []) {
      terms.set(english, Math.max(terms.get(english) ?? 0, 10));
    }
  }
  const paths = requestedPaths(request);
  const blobPaths = new Map(entries.filter(entry => entry.type === "blob").map(entry => [normalize(entry.path), entry.path]));
  const missingPaths = paths.filter(path => !blobPaths.has(path));
  const createsNew = missingPaths.length > 0 || isCreateFileRequest(request);

  const scored = entries
    .filter(entry => entry.type === "blob")
    .filter(entry => !SKIP_DIRS.some(dir => entry.path.startsWith(dir) || entry.path.includes(`/${dir}`)))
    .filter(entry => !SKIP_FILES.includes(entry.path.split("/").pop() ?? ""))
    .filter(entry => !BINARY.test(entry.path))
    .map(entry => {
      const lower = normalize(entry.path);
      let score = 0;
      for (const [term, weight] of terms) if (lower.includes(term)) score += weight;
      for (const path of paths) {
        if (lower === path) score += 100;
        else if (lower.endsWith(`/${path}`)) score += 80;
        else if (path.includes("/") && lower.startsWith(`${path.split("/").slice(0, -1).join("/")}/`)) score += 4;
      }
      if (/(^|\/)(readme|index|main|app|server|route)\./i.test(entry.path)) score += 2;
      if (lower.includes("test") || lower.includes("spec")) score += 1;
      return { entry, score };
    })
    .filter(row => row.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.path.length - b.entry.path.length);

  const files: string[] = [];
  let bytes = 0;
  let skipped = 0;
  for (const row of scored) {
    if (files.length >= limits.maxFiles) { skipped += 1; continue; }
    const size = row.entry.size ?? 4_000;
    if (bytes + size > limits.maxBytes) { skipped += 1; continue; }
    files.push(row.entry.path);
    bytes += size;
  }
  return { files, bytes, skipped, candidates: scored.length, requestedPaths: paths, missingPaths, createsNew };
}

export type LoadedFile = { path: string; text: string };

/** Reads the chosen files and drops anything that pushes the budget over the cap. */
export async function loadFiles(
  read: (path: string) => Promise<{ ok: boolean; text: string }>,
  paths: string[],
  limits = { maxFiles: MAX_FILES, maxBytes: MAX_BYTES },
): Promise<{ files: LoadedFile[]; skipped: string[]; bytes: number }> {
  const files: LoadedFile[] = [];
  const skipped: string[] = [];
  let bytes = 0;
  for (const path of paths.slice(0, limits.maxFiles)) {
    const result = await read(path);
    const size = new TextEncoder().encode(result.text).length;
    if (!result.ok || bytes + size > limits.maxBytes) { skipped.push(path); continue; }
    files.push({ path, text: result.text });
    bytes += size;
  }
  return { files, skipped, bytes };
}
