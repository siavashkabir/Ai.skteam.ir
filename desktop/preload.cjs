const { contextBridge } = require("electron");

// Only a small read-only marker is shared with the page.
// The page never receives Node.js or Electron APIs.
contextBridge.exposeInMainWorld(
  "skDesktop",
  Object.freeze({
    isDesktop: true,
    platform: process.platform,
    version: process.versions.electron,
  }),
);
