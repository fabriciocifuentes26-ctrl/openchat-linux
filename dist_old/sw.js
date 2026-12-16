/* OpenChat service worker: Web Push notifications even with no tab open. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let data = { title: 'OpenChat', body: 'You have a new notification', url: '/' };
  try { data = Object.assign(data, e.data.json()); } catch {}
  e.waitUntil((async () => {
    const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
    const visible = clients.find(c => c.visibilityState === 'visible');
    if (visible) { visible.postMessage({ type: 'oc-push', payload: data }); return; }
    await self.registration.showNotification(data.title, {
      body: data.body,
      icon: data.icon || '/assets/aistudio/admin-icon.png',
      badge: '/assets/aistudio/admin-icon.png',
      tag: data.tag || 'openchat',
      renotify: true,
      data: { url: data.url || '/' },
    });
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const url = (e.notification.data && e.notification.data.url) || '/';
    const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
    for (const c of clients) {
      if ('focus' in c) { await c.focus(); if (c.navigate) { try { await c.navigate(url); } catch {} } return; }
    }
    await self.clients.openWindow(url);
  })());
});
