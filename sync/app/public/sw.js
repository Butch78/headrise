// Shows a reminder when one arrives, also while the app is closed, and opens its page. It keeps no pages for later:
// the app still needs a connection.
self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))

self.addEventListener("push", (event) => {
  const { title, body, page, tag } = event.data.json()
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      // One that replaces another still makes itself heard.
      renotify: true,
      icon: "/icon-192.png",
      badge: "/badge.png",
      data: { page }
    })
  )
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const address = new URL(event.notification.data.page, self.location.origin).href
  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: "window" })
      // A window that cannot be moved, such as one that is still loading, is left alone.
      const there = await open?.navigate(address).catch(() => null)
      return there ? there.focus() : self.clients.openWindow(address)
    })()
  )
})
