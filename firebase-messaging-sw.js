// بيستقبل الإشعارات لما التطبيق مسكّر
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');
const cfg = JSON.parse(new URL(self.location).searchParams.get('c') || '{}');
firebase.initializeApp(cfg);
const messaging = firebase.messaging();
messaging.onBackgroundMessage(p => {
    if (p.notification) return;
  const n = p.notification || {};
  self.registration.showNotification(n.title || 'Dakka', { body: n.body || '', icon: 'icon.svg', badge: 'icon.svg', tag: (p.data && p.data.orderId) || 'rido', renotify: true, vibrate: [200, 100, 200] });
});
