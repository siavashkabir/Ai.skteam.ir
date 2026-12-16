/* Ai.Skteam push service worker: shows one message when a server job or an admin notice arrives. */
self.addEventListener("push", event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
  const title = payload.title || "Ai.Skteam";
  const body = payload.body || "پیام تازه‌ای داری.";
  const url = typeof payload.url === "string" && payload.url.startsWith("/") ? payload.url : "/inbox";
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: "/skteam-ring.png",
    badge: "/skteam-ring.png",
    tag: payload.tag || "sk-inbox",
    data: { url },
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const url = event.notification.data?.url || "/inbox";
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    for (const client of list) {
      if ("focus" in client) {
        if ("navigate" in client && url) void client.navigate(url).catch(() => undefined);
        return client.focus();
      }
    }
    return clients.openWindow(url);
  }));
});
