// Service worker for push notifications (task and inquiry reminders). No offline caching.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))

self.addEventListener('push', event => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch { /* ignore malformed payload */ }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Simple Hearing', {
      body: data.body || '',
      icon: '/logo.png',
      badge: '/favicon.svg',
      tag: data.tag,          // same tag replaces yesterday's unread reminder instead of stacking
      renotify: true,
      data: { url: data.url || '/' },
    }),
  )
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const c of list) {
        if (c.url.startsWith(self.location.origin) && 'focus' in c) {
          return c.navigate(target).then(w => (w || c).focus())
        }
      }
      return self.clients.openWindow(target)
    }),
  )
})
