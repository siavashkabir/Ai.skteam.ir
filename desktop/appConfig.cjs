const fs = require("node:fs");
const path = require("node:path");

const LIVE_URL = "https://ai.skteam.ir/";
const LIVE_HOST = "ai.skteam.ir";
const HEALTH_URL = "https://ai.skteam.ir/api/health";
const HEALTH_TIMEOUT_MS = 3000;
const BACKUP_URL_ENV = "SK_BACKUP_URL";

/** Only a clean http(s) base URL is accepted as the backup address. */
function cleanBaseUrl(raw) {
  try {
    const url = new URL(String(raw ?? "").trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    url.hash = "";
    url.search = "";
    return url.toString().replace(/\/?$/, "/");
  } catch {
    return null;
  }
}

function readBackupSetting(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return cleanBaseUrl(typeof parsed === "string" ? parsed : parsed && (parsed.backupUrl ?? parsed.url));
  } catch {
    return null;
  }
}

/**
 * The Render backup address is never hardcoded in the app code. It is read from, in order:
 *   1. the SK_BACKUP_URL environment variable,
 *   2. <userData>/backup.json  ({ "backupUrl": "https://..." }),
 *   3. the packaged desktop/backup.json setting.
 */
function resolveBackupUrl({ env = process.env, userDataDir = "" } = {}) {
  const fromEnv = cleanBaseUrl(env && env[BACKUP_URL_ENV]);
  if (fromEnv) return fromEnv;
  if (userDataDir) {
    const fromUser = readBackupSetting(path.join(userDataDir, "backup.json"));
    if (fromUser) return fromUser;
  }
  return readBackupSetting(path.join(__dirname, "backup.json"));
}

function hostOf(rawUrl) {
  try {
    return new URL(String(rawUrl || "")).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** True only for pages on the live SK Team site or its Render backup. Everything else is external. */
function isInternalUrl(rawUrl, backupUrl = resolveBackupUrl()) {
  try {
    const url = new URL(String(rawUrl || ""));
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    if (host === LIVE_HOST) return true;
    const backupHost = hostOf(backupUrl);
    return Boolean(backupHost) && host === backupHost;
  } catch {
    return false;
  }
}

async function healthOk(fetchImpl, healthUrl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(healthUrl, {
      method: "GET",
      headers: { accept: "application/json", "cache-control": "no-cache" },
      signal: controller.signal,
    });
    if (!response || !response.ok) return false;
    const payload = await response.json().catch(() => null);
    return Boolean(payload && payload.status === "ok");
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Cloudflare when its health check answers within the short timeout; otherwise the Render backup. */
async function chooseStartUrl({
  fetchImpl = fetch,
  healthUrl = HEALTH_URL,
  liveUrl = LIVE_URL,
  backupUrl = resolveBackupUrl(),
  timeoutMs = HEALTH_TIMEOUT_MS,
} = {}) {
  if (await healthOk(fetchImpl, healthUrl, timeoutMs)) return liveUrl;
  return cleanBaseUrl(backupUrl) || liveUrl;
}

/** Links that may open in the system browser. Script and file URLs stay blocked. */
function externalLink(rawUrl) {
  try {
    const url = new URL(String(rawUrl || ""));
    if (url.protocol === "https:" || url.protocol === "http:" || url.protocol === "mailto:" || url.protocol === "tel:") {
      return url.toString();
    }
  } catch {
    // Not a valid URL.
  }
  return null;
}

/** The Persian application menu. Every click runs through the actions passed by main. */
function buildMenuTemplate(actions, isMac = false) {
  const separator = { type: "separator" };
  const appMenu = isMac
    ? {
        label: "SK Team Panel",
        submenu: [
          { label: "دربارهٔ SK Team Panel", click: actions.showAbout },
          separator,
          { label: "پنهان کردن", role: "hide" },
          { label: "پنهان کردن بقیهٔ برنامه‌ها", role: "hideOthers" },
          { label: "نمایش همه", role: "unhide" },
          separator,
          { label: "خروج از SK Team Panel", role: "quit" },
        ],
      }
    : {
        label: "برنامه",
        submenu: [
          { label: "دربارهٔ SK Team Panel", click: actions.showAbout },
          separator,
          { label: "بارگذاری مجدد", role: "reload" },
          { label: "بارگذاری تازه از سایت", click: actions.reloadFresh },
          separator,
          { label: "خروج از SK Team Panel", role: "quit" },
        ],
      };

  return [
    appMenu,
    {
      label: "ویرایش",
      submenu: [
        { label: "واگرد", role: "undo" },
        { label: "ازنو", role: "redo" },
        separator,
        { label: "برش", role: "cut" },
        { label: "کپی", role: "copy" },
        { label: "چسباندن", role: "paste" },
        { label: "انتخاب همه", role: "selectAll" },
      ],
    },
    {
      label: "نمایش",
      submenu: [
        { label: "بارگذاری مجدد", role: "reload" },
        { label: "بارگذاری تازه از سایت", click: actions.reloadFresh },
        separator,
        { label: "بزرگ‌نمایی", role: "zoomIn" },
        { label: "کوچک‌نمایی", role: "zoomOut" },
        { label: "اندازهٔ واقعی", role: "resetZoom" },
        separator,
        { label: "تمام‌صفحه", role: "togglefullscreen" },
      ],
    },
    {
      label: "پیوندها",
      submenu: [
        { label: "باز کردن ai.skteam.ir", click: () => actions.openExternal(LIVE_URL) },
        { label: "پشتیبانی در تلگرام", click: () => actions.openExternal("https://t.me/Siavashska") },
        { label: "سایت SK Team", click: () => actions.openExternal("https://skteam.ir") },
      ],
    },
    {
      label: "حریم خصوصی",
      submenu: [
        { label: "پاک کردن داده‌های سایت و بارگذاری دوباره", click: actions.clearSiteData },
      ],
    },
    {
      label: "پنجره",
      submenu: [
        { label: "کوچک کردن", role: "minimize" },
        { label: "بستن", role: "close" },
      ],
    },
  ];
}

module.exports = {
  LIVE_URL,
  LIVE_HOST,
  HEALTH_URL,
  HEALTH_TIMEOUT_MS,
  BACKUP_URL_ENV,
  cleanBaseUrl,
  resolveBackupUrl,
  isInternalUrl,
  chooseStartUrl,
  externalLink,
  buildMenuTemplate,
};
