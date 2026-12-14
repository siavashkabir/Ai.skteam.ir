/* Ai.Skteam push service worker: shows one message when a server job finishes. */
self.addEventListener("push", event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
  const title = payload.title || "Ai.Skteam";
  const body = payload.body || "کار تمام شد.";
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: "/skteam-ring.png",
    badge: "/skteam-ring.png",
    tag: payload.tag || "sk-job",
    data: { url: "/chat" },
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    for (const client of list) {
      if ("focus" in client) return client.focus();
    }
    return clients.openWindow("/chat");
  }));
});
