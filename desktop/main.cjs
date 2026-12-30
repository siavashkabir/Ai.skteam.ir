const { app, BrowserWindow, Menu, dialog, session, shell } = require("electron");
const path = require("node:path");
const { LIVE_URL, isInternalUrl, externalLink, buildMenuTemplate, resolveBackupUrl, chooseStartUrl } = require("./appConfig.cjs");

const APP_NAME = "SK Team Panel";
// Read from SK_BACKUP_URL, the user data backup.json or the packaged desktop/backup.json.
let backupUrl = "";

function isAppUrl(rawUrl) {
  return isInternalUrl(rawUrl, backupUrl);
}
const ALLOWED_PERMISSIONS = new Set([
  "media",
  "audioCapture",
  "videoCapture",
  "notifications",
  "clipboard-sanitized-write",
  "fullscreen",
  "pointerLock",
]);

app.setName(APP_NAME);

if (process.platform === "win32") {
  app.setAppUserModelId("ir.skteam.panel");
}

function openInSystemBrowser(rawUrl) {
  const target = externalLink(rawUrl);
  if (target) void shell.openExternal(target);
}

function attachWebContentsSecurity(win) {
  const { webContents } = win;

  webContents.on("will-attach-webview", event => event.preventDefault());

  webContents.setWindowOpenHandler(({ url }) => {
    if (isAppUrl(url)) {
      void win.loadURL(url);
    } else {
      openInSystemBrowser(url);
    }
    return { action: "deny" };
  });

  webContents.on("will-navigate", (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    openInSystemBrowser(url);
  });
}

function setupPermissions() {
  const isTrusted = (requestingUrl, webContents) => {
    if (isAppUrl(requestingUrl)) return true;
    try {
      return Boolean(webContents && isAppUrl(webContents.getURL()));
    } catch {
      return false;
    }
  };

  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const requestingUrl = details?.requestingUrl || details?.securityOrigin || "";
    callback(isTrusted(requestingUrl, webContents) && ALLOWED_PERMISSIONS.has(permission));
  });

  session.defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    return isTrusted(requestingOrigin, webContents) && ALLOWED_PERMISSIONS.has(permission);
  });
}

let mainWindow = null;

/**
 * First check the Cloudflare health URL with a short timeout. When it answers, the app opens
 * ai.skteam.ir; when it fails, the Render backup address opens instead.
 */
async function loadStart(win, { fresh = false } = {}) {
  if (!win || win.isDestroyed()) return;
  const target = await chooseStartUrl({ backupUrl });
  if (win.isDestroyed()) return;
  const options = fresh ? { extraHeaders: "Cache-Control: no-cache\nPragma: no-cache\n" } : undefined;
  void win.loadURL(target, options).catch(error => {
    console.error("[loadURL failed]", error && error.message ? error.message : error);
    showLoadError(win, "اتصال به پنل برقرار نشد", [String(error && error.message ? error.message : error), `آدرس: ${target}`]);
  });
}

function reloadFresh() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  void session.defaultSession.clearCache().finally(() => {
    if (mainWindow && !mainWindow.isDestroyed()) void loadStart(mainWindow, { fresh: true });
  });
}

function clearSiteData() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const origins = [...new Set([new URL(LIVE_URL).origin, ...(backupUrl ? [new URL(backupUrl).origin] : [])])];
  void origins
    .reduce((chain, origin) => chain.then(() => session.defaultSession.clearStorageData({ origin })), Promise.resolve())
    .finally(() => {
      void session.defaultSession.clearCache().finally(() => {
        if (mainWindow && !mainWindow.isDestroyed()) void loadStart(mainWindow, { fresh: true });
      });
    });
}

function showAbout() {
  const options = {
    type: "info",
    title: `دربارهٔ ${APP_NAME}`,
    message: APP_NAME,
    detail: [
      `نسخهٔ ${app.getVersion()}`,
      "برنامهٔ دسکتاپ SK Team برای ویندوز و مک.",
      "این برنامه سایت زندهٔ ai.skteam.ir را باز می‌کند و اگر در دسترس نباشد، خودکار نسخهٔ پشتیبان Render را باز می‌کند.",
    ].join("\n"),
    buttons: ["باشه"],
    noLink: true,
  };
  if (mainWindow && !mainWindow.isDestroyed()) {
    void dialog.showMessageBox(mainWindow, options);
  } else {
    void dialog.showMessageBox(options);
  }
}

function buildMenu() {
  const actions = {
    showAbout,
    reloadFresh,
    clearSiteData,
    openExternal: openInSystemBrowser,
  };
  const template = buildMenuTemplate(actions, process.platform === "darwin");
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** A local, visible error page: the window never stays silently black. */
function showLoadError(win, title, lines) {
  if (!win || win.isDestroyed()) return;
  const retryUrl = LIVE_URL;
  const escape = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const detail = lines.filter(Boolean).map(line => `<p dir="ltr">${escape(line)}</p>`).join("");
  const html = `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>${escape(APP_NAME)}</title><style>
    html,body{height:100%;margin:0;background:#0a0c10;color:#e7f7ff;font-family:Tahoma,"Segoe UI",sans-serif}
    .wrap{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:28px;box-sizing:border-box;text-align:center}
    h1{font-size:18px;margin:0}p{margin:0;font-size:12px;line-height:1.9;color:#a9c8d8;word-break:break-word;max-width:720px}
    button{min-height:44px;padding:0 26px;border:0;border-radius:999px;background:linear-gradient(135deg,#2563eb,#22d3ee);color:#fff;font:700 14px Tahoma,sans-serif;cursor:pointer}
  </style></head><body><div class="wrap"><img src="https://ai.skteam.ir/skteam-ring.png" width="84" height="84" alt="" onerror="this.style.display='none'"><h1>${escape(title)}</h1>${detail}<button onclick="window.location.href='${escape(retryUrl)}'">تلاش دوباره</button></div></body></html>`;
  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => undefined);
  if (!win.isVisible()) win.show();
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: "#0a0c10",
    title: APP_NAME,
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
    },
  });

  mainWindow = win;
  attachWebContentsSecurity(win);

  const showWindow = () => {
    if (win.isDestroyed() || win.isVisible()) return;
    win.show();
  };
  // ready-to-show is the normal path; the fallback makes sure a slow or failed load still opens the
  // window instead of leaving a silent black rectangle on Windows 10.
  const readyFallback = setTimeout(showWindow, 5000);
  win.once("ready-to-show", () => { clearTimeout(readyFallback); showWindow(); });
  win.on("show", () => clearTimeout(readyFallback));

  win.on("page-title-updated", event => {
    event.preventDefault();
    win.setTitle(APP_NAME);
  });

  let lastConsoleError = "";
  win.webContents.on("console-message", (event, level, message, line, sourceId) => {
    // Electron 45 may pass one details object; older signatures pass arguments.
    const details = event && typeof event === "object" && "message" in event ? event : null;
    const text = details ? details.message : message;
    const severity = details ? details.level : level;
    const source = details ? details.sourceId : sourceId;
    const lineNo = details ? details.lineNumber : line;
    if (severity === "error" || severity === 3) {
      lastConsoleError = String(text || "").slice(0, 300);
      console.error(`[renderer error] ${lastConsoleError} (${source || ""}:${lineNo || 0})`);
    }
  });

  win.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (isMainFrame === false || errorCode === -3) return; // -3 = navigated away / aborted
    console.error(`[load failed] ${errorCode} ${errorDescription} ${validatedURL}`);
    // A load failure on the live site (even after a good health check) also tries the backup once.
    if (backupUrl && !String(validatedURL || "").startsWith(backupUrl) && !String(validatedURL || "").startsWith("data:")) {
      console.warn("[load failed] trying the backup address");
      void win.loadURL(backupUrl).catch(error => {
        console.error("[backup load failed]", error && error.message ? error.message : error);
      });
      return;
    }
    showLoadError(win, "اتصال به پنل برقرار نشد", [
      `کد خطا: ${errorCode} (${errorDescription || "نامشخص"})`,
      `آدرس: ${validatedURL || LIVE_URL}`,
      lastConsoleError ? `آخرین خطای صفحه: ${lastConsoleError}` : "",
      "اینترنت یا فیلترشکن را بررسی کن و دوباره تلاش کن.",
    ]);
  });

  win.webContents.on("render-process-gone", (_event, details) => {
    const reason = details && details.reason ? details.reason : "unknown";
    console.error(`[renderer gone] ${reason} exitCode=${details && details.exitCode}`);
    showLoadError(win, "پردازش صفحهٔ برنامه متوقف شد", [
      `دلیل: ${reason}`,
      details && details.exitCode !== undefined ? `کد خروج: ${details.exitCode}` : "",
      lastConsoleError ? `آخرین خطای صفحه: ${lastConsoleError}` : "",
    ]);
  });

  win.on("closed", () => {
    clearTimeout(readyFallback);
    if (mainWindow === win) mainWindow = null;
  });

  void loadStart(win);
  return win;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    backupUrl = resolveBackupUrl({ userDataDir: app.getPath("userData") }) || "";
    setupPermissions();
    buildMenu();
    createWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
