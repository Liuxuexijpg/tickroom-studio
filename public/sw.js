// Account data, session endpoints and HTML containing the app are never cached.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (e) => {
  if (
    e.request.mode !== 'navigate' ||
    new URL(e.request.url).origin !== self.location.origin
  )
    return
  e.respondWith(
    fetch(e.request).catch(
      () =>
        new Response(
          '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>刻间工作室</title><main style="font:16px/1.6 system-ui;max-width:340px;margin:22vh auto;padding:20px"><h2>暂时离线</h2><p>连接网络后即可查看云端日程。</p><a href="/">重新连接</a></main></html>',
          {
            headers: {
              'Content-Type': 'text/html;charset=utf-8',
              'Cache-Control': 'no-store',
            },
          },
        ),
    ),
  )
})
