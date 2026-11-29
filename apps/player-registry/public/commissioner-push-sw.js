// No network interception, caching, or authentication storage. Background alerts only.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{
 let payload={};try{payload=event.data?.json()??{};}catch{}
 const tag=typeof payload.tag==='string'&&/^century-[0-9a-f]{32}$/.test(payload.tag)?payload.tag:'century-operational';
 event.waitUntil(self.registration.showNotification(payload.test===true?'Century League — test alert':'Century League — commissioner attention',{body:payload.test===true?'Background device delivery test. No sporting action required.':'Open the Registry to review an urgent operational notice.',tag,renotify:false,data:{url:self.registration.scope}}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const existing=windows.find(client=>client.url.startsWith(self.registration.scope));
  if(existing)return existing.focus();
  return self.clients.openWindow(self.registration.scope);
 })());
});
