/*
 * Lab Dash service worker. Its only job is to show the notifications the server
 * pushes when a service goes down or comes back.
 *
 * It has no `fetch` handler on purpose: it never caches or answers a request,
 * so it cannot keep an old version of the dashboard alive.
 */

self.addEventListener('install', () => {
    self.skipWaiting();
});

self.addEventListener('activate', event => {
    event.waitUntil(self.clients.claim());
});

self.addEventListener('push', event => {
    let message = {};
    try {
        message = event.data ? event.data.json() : {};
    } catch {
        message = { title: event.data ? event.data.text() : '' };
    }

    // The server sends the moment a service stopped answering; the time is written here, the way this device writes times
    let body = typeof message.body === 'string' ? message.body : undefined;
    if (!body && typeof message.since === 'number') {
        const time = new Date(message.since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        body = `Not responding since ${time}`;
    }

    const tag = typeof message.tag === 'string' && message.tag ? message.tag : undefined;

    // Every push must show a notification: browsers revoke the permission of a site that pushes silently
    event.waitUntil(self.registration.showNotification(message.title || 'Lab Dash', {
        body,
        tag,
        // A service that comes back replaces its "down" notification, and still alerts
        renotify: Boolean(tag),
        icon: '/icon192.png',
        data: { url: typeof message.url === 'string' ? message.url : '/' }
    }));
});

self.addEventListener('notificationclick', event => {
    event.notification.close();

    // Only ever a page of the dashboard itself
    let target = new URL('/', self.location.origin);
    try {
        const requested = new URL(event.notification.data?.url || '/', self.location.origin);
        if (requested.origin === self.location.origin) target = requested;
    } catch {
        // Not a URL: the dashboard's home page it is
    }

    event.waitUntil((async () => {
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        const open = windows.find(client => 'focus' in client);
        if (open) return open.focus();
        return self.clients.openWindow(target.href);
    })());
});
