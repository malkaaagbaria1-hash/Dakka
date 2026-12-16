// Network-only for authenticated data. Never queue delivery changes offline.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
self.addEventListener('fetch',event=>{
 if(event.request.mode==='navigate')event.respondWith(fetch(event.request).catch(()=>new Response('דקה · אין חיבור / Dakka · Offline',{headers:{'Content-Type':'text/plain; charset=utf-8'}})))
})

// Push notifications (Web Push). The payload is encrypted end-to-end to this browser.
self.addEventListener('push',event=>{
 let n={title:'דקה',body:''}
 try{n=event.data.json()}catch{}
 event.waitUntil(self.registration.showNotification(n.title,{body:n.body,tag:n.tag||'dakka',icon:'/icon-192.png',badge:'/icon-192.png',data:{orderId:n.orderId||null},renotify:true}))
})
self.addEventListener('notificationclick',event=>{
 event.notification.close()
 event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
  const open=list.find(c=>new URL(c.url).origin===self.location.origin)
  return open?open.focus():self.clients.openWindow('/')
 }))
})
