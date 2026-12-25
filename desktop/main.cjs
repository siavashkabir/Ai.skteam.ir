const { app, BrowserWindow, Menu, dialog, session, shell } = require("electron");
const path = require("node:path");
const { LIVE_URL, isInternalUrl, externalLink, buildMenuTemplate } = require("./appConfig.cjs");

const APP_NAME = "SK Team Panel";
const TRUSTED_ORIGIN = "https://ai.skteam.ir";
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
    if (isInternalUrl(url)) {
      void win.loadURL(url);
    } else {
      openInSystemBrowser(url);
    }
    return { action: "deny" };
  });

  webContents.on("will-navigate", (event, url) => {
    if (isInternalUrl(url)) return;
    event.preventDefault();
    openInSystemBrowser(url);
  });
}

function setupPermissions() {
  const isTrusted = (requestingUrl, webContents) => {
    if (isInternalUrl(requestingUrl)) return true;
    try {
      return Boolean(webContents && isInternalUrl(webContents.getURL()));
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

function reloadFresh() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  void session.defaultSession.clearCache().finally(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      void mainWindow.loadURL(LIVE_URL, { extraHeaders: "Cache-Control: no-cache\nPragma: no-cache\n" });
    }
  });
}

function clearSiteData() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  void session.defaultSession.clearStorageData({ origin: TRUSTED_ORIGIN }).finally(() => {
    void session.defaultSession.clearCache().finally(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        void mainWindow.loadURL(LIVE_URL, { extraHeaders: "Cache-Control: no-cache\nPragma: no-cache\n" });
      }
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
      "این برنامه سایت زندهٔ ai.skteam.ir را باز می‌کند و با هر به‌روزرسانی، نسخهٔ تازه را نشان می‌دهد.",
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

  win.on("page-title-updated", event => {
    event.preventDefault();
    win.setTitle(APP_NAME);
  });

  win.once("ready-to-show", () => win.show());
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
  });

  void win.loadURL(LIVE_URL);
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
