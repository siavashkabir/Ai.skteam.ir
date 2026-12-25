const LIVE_URL = "https://ai.skteam.ir/";
const LIVE_HOST = "ai.skteam.ir";

/** True only for pages on the live SK Team site. Everything else is external. */
function isInternalUrl(rawUrl) {
  try {
    const url = new URL(String(rawUrl || ""));
    return url.protocol === "https:" && url.hostname === LIVE_HOST;
  } catch {
    return false;
  }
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
  isInternalUrl,
  externalLink,
  buildMenuTemplate,
};
