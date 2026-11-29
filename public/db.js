
import { firebaseConfig, vapidKey } from './firebase-config.js';

const V = '10.12.2';
const SDK = n => import(`https://www.gstatic.com/firebasejs/${V}/firebase-${n}.js`);

export async function connect() {
  if (!firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith('PASTE')) {
    throw new Error('CONFIG');
  }

  const { initializeApp } = await SDK('app');
  const A = await SDK('auth');
  const fs = await SDK('firestore');

  const localTest = ['localhost', '127.0.0.1'].includes(location.hostname);

  const app = initializeApp(localTest
    ? { ...firebaseConfig, projectId: 'demo-dakka', apiKey: 'demo-key' }
    : firebaseConfig);

  const auth = A.getAuth(app);

  if (localTest) {
    A.connectAuthEmulator(auth, 'http://127.0.0.1:9099');
  }

  await A.setPersistence(auth, A.browserLocalPersistence);

  try {
    auth.languageCode = localStorage.getItem('shlihli-lang') || 'ar';
  } catch (e) {}

  let user = await new Promise(ok => {
    const u = A.onAuthStateChanged(auth, x => {
      u();
      ok(x);
    });
  });

  if (!user) {
    user = (await A.signInAnonymously(auth)).user;
  }

  const uid = () => auth.currentUser.uid;

  const acct = () => ({
    isAnon: auth.currentUser.isAnonymous,
    email: auth.currentUser.email || '',
    verified: !!auth.currentUser.emailVerified
  });

  const db = fs.getFirestore(app);

  if (localTest) {
    fs.connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }

  const col = fs.collection(db, 'orders');
  const pub = id => fs.doc(db, 'orders', id);
  const priv = id => fs.doc(db, 'orders', id, 'private', 'contact');
  const secret = id => fs.doc(db, 'orders', id, 'secret', 'code');

  const docs = s => s.docs.map(d => ({
    id: d.id,
    ...d.data()
  }));

  const ratingCache = {};

  return {
    get uid() {
      return uid();
    },

    get account() {
      return acct();
    },

    pushReady: !!(vapidKey && !vapidKey.startsWith('PASTE')),

    // Account management

    async signUp(email, pass, profile) {
      const cred = A.EmailAuthProvider.credential(email, pass);

      await A.linkWithCredential(auth.currentUser, cred);

      await fs.setDoc(fs.doc(db, 'users', uid()), {
        name: profile.name,
        phone: profile.phone,
        adult: !!profile.adult,
        createdAt: Date.now()
      });

      await A.sendEmailVerification(auth.currentUser, {
        url: location.origin + '/'
      });
    },

    async signIn(email, pass) {
      await A.signInWithEmailAndPassword(auth, email, pass);
    },

    resetPass(email) {
      return A.sendPasswordResetEmail(auth, email, {
        url: location.origin + '/'
      });
    },

    resendVerify() {
      return A.sendEmailVerification(auth.currentUser, {
        url: location.origin + '/'
      });
    },

    async refreshUser() {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      return acct();
    },

    async signOut() {
      const currentUid = uid();

      await fs.setDoc(
        fs.doc(db, 'online', currentUid),
        { at: 0, available: false },
        { merge: true }
      );

      await fs.deleteDoc(fs.doc(db, 'tokens', currentUid));
      await A.signOut(auth);
    },

    async loadProfile() {
      const s = await fs.getDoc(fs.doc(db, 'users', uid()));
      return s.exists() ? s.data() : null;
    },

    saveProfile(p) {
      return fs.setDoc(
        fs.doc(db, 'users', uid()),
        {
          name: p.name,
          phone: p.phone,
          adult: !!p.adult
        },
        { merge: true }
      );
    },

    // SECURITY: Open orders only.
    // Private details are never fetched here.

    listen(onData, onErr) {
      let stop = () => {};

      const authStop = A.onIdTokenChanged(auth, user => {
        stop();
        onData([]);

        if (!user || user.isAnonymous || !user.emailVerified) {
          return;
        }

        const q = fs.query(
          col,
          fs.where('status', '==', 'open'),
          fs.orderBy('createdAt', 'desc'),
          fs.limit(100)
        );

        stop = fs.onSnapshot(
          q,
          snap => onData(docs(snap)),
          onErr
        );
      });

      return () => {
        authStop();
        stop();
      };
    },

    // SECURITY: Only orders owned by or assigned to the user.

    listenMine(onData, onErr) {
      let stops = [];
      let generation = 0;

      const authStop = A.onIdTokenChanged(auth, user => {
        stops.forEach(fn => fn());
        stops = [];
        generation++;

        onData([]);

        if (!user || user.isAnonymous || !user.emailVerified) {
          return;
        }

        let a = [];
        let b = [];
        let revision = 0;

        const g = generation;

        const push = async () => {
          const r = ++revision;

          const list = [
            ...new Map(
              [...a, ...b].map(o => [o.id, o])
            ).values()
          ];

          try {
            const full = await Promise.all(
              list.map(async o => {
                const snap = await fs.getDoc(priv(o.id));
                const d = snap.exists() ? snap.data() : {};
                const details = {};

                for (const k of [
                  'rest',
                  'from',
                  'to',
                  'notes',
                  'byName',
                  'fromGeo',
                  'toGeo',
                  'courierName'
                ]) {
                  if (k in d) {
                    details[k] = d[k];
                  }
                }

                return { ...o, ...details };
              })
            );

            if (g === generation && r === revision) {
              onData(full);
            }

          } catch (err) {
            if (g === generation && r === revision && onErr) {
              onErr(err);
            }
          }
        };

        stops = [
          fs.onSnapshot(
            fs.query(
              col,
              fs.where('by', '==', user.uid),
              fs.limit(200)
            ),
            snap => {
              a = docs(snap);
              push();
            },
            onErr
          ),

          fs.onSnapshot(
            fs.query(
              col,
              fs.where('courier', '==', user.uid),
              fs.limit(200)
            ),
            snap => {
              b = docs(snap);
              push();
            },
            onErr
          )
        ];
      });

      return () => {
        generation++;
        authStop();
        stops.forEach(fn => fn());
      };
    },

    // SECURITY: Separate public and private order data.

    async add(order, contact) {
      const ref = fs.doc(col);

      const code = String(
        Math.floor(1000 + Math.random() * 9000)
      );

      
const senderType = order.senderType ?? 'individual';

if (!['restaurant', 'shop', 'individual'].includes(senderType)) {
  throw new Error('Invalid sender type.');
}

const businessName = senderType === 'individual'
  ? ''
  : String(order.businessName ?? '')
      .replace(/[\r\n\t]+/g, ' ')
      .trim();

if (senderType !== 'individual' && (!businessName || businessName.length > 60)) {
  throw new Error('Invalid business name.');
}

const publicOrder = { senderType, businessName };


      const privateOrder = {
        phone: contact.phone || '',
        courierPhone: '',
        courierName: ''
      };

      // Public fields

      for (const k of [
        'by',
        'courier',
        'status',
        'createdAt',
        'time',
        'day',
        'price',
        'cash',
        'km',
        'fromArea',
        'toArea'
      ]) {
        if (order[k] !== undefined) {
          publicOrder[k] = order[k];
        }
      }

      // Private fields

      for (const k of [
        'rest',
        'from',
        'to',
        'notes',
        'byName',
        'fromGeo',
        'toGeo'
      ]) {
        if (order[k] !== undefined) {
          privateOrder[k] = order[k];
        }
      }

      const b = fs.writeBatch(db);

      b.set(ref, publicOrder);
      b.set(priv(ref.id), privateOrder);
      b.set(secret(ref.id), { code });

      await b.commit();

      return {
        id: ref.id,
        code
      };
    },

    // Private order details

    async contact(id) {
      const s = await fs.getDoc(priv(id));
      return s.exists() ? s.data() : {};
    },

    // Secret delivery code

    async code(id) {
      const s = await fs.getDoc(secret(id));
      return s.exists() ? s.data().code : '';
    },

    // Accept order using a transaction.

    take(id, profile) {
      return fs.runTransaction(db, async t => {
        const snap = await t.get(pub(id));

        if (!snap.exists() || snap.data().status !== 'open') {
          return false;
        }

        t.update(pub(id), {
          status: 'taken',
          courier: uid(),
          takenAt: Date.now()
        });

        t.update(priv(id), {
          courierPhone: profile.phone || '',
          courierName: profile.name || ''
        });

        return true;
      });
    },

    // Delivery status

    async step(id, status, code) {
      if (status === 'delivered') {
        const {
          getFunctions,
          httpsCallable,
          connectFunctionsEmulator
        } = await SDK('functions');

        const functions = getFunctions(app, 'europe-west1');

        if (localTest) {
          connectFunctionsEmulator(functions, '127.0.0.1', 5001);
        }

        const deliverOrder = httpsCallable(
          functions,
          'deliverOrder'
        );

        const result = await deliverOrder({
          id,
          code: String(code || '')
        });

        if (!result.data.success) {
          throw new Error('Incorrect delivery code.');
        }

        return result.data;
      }

      const data = {
        status,
        [status + 'At']: Date.now()
      };

      return fs.updateDoc(pub(id), data);
    },

    // Courier rating

    rate(id, courier, stars) {
      const cref = fs.doc(db, 'couriers', courier);

      return fs.runTransaction(db, async t => {
        const c = await t.get(cref);

        const prev = c.exists()
          ? c.data()
          : { sum: 0, count: 0 };

        t.update(pub(id), {
          rating: stars,
          ratedAt: Date.now()
        });

        t.set(cref, {
          sum: prev.sum + stars,
          count: prev.count + 1,
          lastOrder: id
        });

        delete ratingCache[courier];
      });
    },

    async rating(courier) {
      if (ratingCache[courier]) {
        return ratingCache[courier];
      }

      const s = await fs.getDoc(
        fs.doc(db, 'couriers', courier)
      );

      const r = s.exists() && s.data().count
        ? {
            avg: s.data().sum / s.data().count,
            count: s.data().count
          }
        : { avg: 0, count: 0 };

      ratingCache[courier] = r;

      return r;
    },

    listenRating(courier, callback) {
      return fs.onSnapshot(
        fs.doc(db, 'couriers', courier),
        s => {
          const r = s.exists() && s.data().count
            ? {
                avg: s.data().sum / s.data().count,
                count: s.data().count
              }
            : { avg: 0, count: 0 };

          ratingCache[courier] = r;
          callback(r);
        },
        err => console.error(err)
      );
    },

    // Sender rating

    rateSender(id, sender, stars) {
      const sref = fs.doc(db, 'senders', sender);

      return fs.runTransaction(db, async t => {
        const c = await t.get(sref);

        const prev = c.exists()
          ? c.data()
          : { sum: 0, count: 0 };

        t.update(pub(id), {
          courierRating: stars
        });

        t.set(sref, {
          sum: prev.sum + stars,
          count: prev.count + 1,
          lastOrder: id
        });

        delete ratingCache['s:' + sender];
      });
    },

    async senderRating(sender) {
      const k = 's:' + sender;

      if (ratingCache[k]) {
        return ratingCache[k];
      }

      const s = await fs.getDoc(
        fs.doc(db, 'senders', sender)
      );

      const r = s.exists() && s.data().count
        ? {
            avg: s.data().sum / s.data().count,
            count: s.data().count
          }
        : { avg: 0, count: 0 };

      ratingCache[k] = r;

      return r;
    },

    // Cancel order

    cancel(id, reason) {
      return fs.updateDoc(pub(id), {
        status: 'cancelled',
        cancelReason: String(reason || '').slice(0, 200),
        cancelledAt: Date.now()
      });
    },

    // Private chat

    listenChat(id, onData) {
      const q = fs.query(
        fs.collection(db, 'orders', id, 'msgs'),
        fs.orderBy('at', 'asc'),
        fs.limit(200)
      );

      return fs.onSnapshot(
        q,
        s => onData(docs(s)),
        () => onData([])
      );
    },

    sendChat(id, text, name) {
      return fs.addDoc(
        fs.collection(db, 'orders', id, 'msgs'),
        {
          from: uid(),
          name: name || '',
          text: String(text).slice(0, 500),
          at: Date.now()
        }
      );
    },

    // Reports

    report(orderId, reason) {
      return fs.addDoc(
        fs.collection(db, 'reports'),
        {
          by: uid(),
          orderId,
          reason: String(reason).slice(0, 500),
          at: Date.now()
        }
      );
    },

    // Courier availability

    ping() {
      return fs.setDoc(
        fs.doc(db, 'online', uid()),
        {
          at: Date.now(),
          available: true
        }
      );
    },

    offline() {
      return fs.setDoc(
        fs.doc(db, 'online', uid()),
        {
          at: 0,
          available: false
        }
      );
    },

    async onlineCount() {
      const q = fs.query(
        fs.collection(db, 'online'),
        fs.where('at', '>', Date.now() - 120000)
      );

      const r = await fs.getCountFromServer(q);

      return r.data().count;
    },

    // Live location

    setLive(id, lat, lng) {
      return fs.setDoc(
        fs.doc(db, 'orders', id, 'live', 'pos'),
        {
          lat,
          lng,
          at: Date.now()
        }
      ).catch(() => {});
    },

    listenLive(id, onData) {
      return fs.onSnapshot(
        fs.doc(db, 'orders', id, 'live', 'pos'),
        s => onData(s.exists() ? s.data() : null),
        () => onData(null)
      );
    },

    // Blocked users

    async isBlocked() {
      try {
        const s = await fs.getDoc(
          fs.doc(db, 'blocked', uid())
        );

        return s.exists();

      } catch (e) {
        return false;
      }
    },

    // Delete order

    async del(id) {
      const b = fs.writeBatch(db);

      b.delete(priv(id));
      b.delete(secret(id));
      b.delete(pub(id));

      await b.commit();
    },

    // Push notifications

    async enablePush(asCourier) {
      if (
        !('Notification' in window) ||
        !('serviceWorker' in navigator)
      ) {
        return 'unsupported';
      }

      const {
        getMessaging,
        getToken,
        isSupported,
        onMessage
      } = await SDK('messaging');

      if (!(await isSupported())) {
        return 'unsupported';
      }

      if (!vapidKey || vapidKey.startsWith('PASTE')) {
        return 'noKey';
      }

      const perm = await Notification.requestPermission();

      if (perm !== 'granted') {
        return 'denied';
      }

      const reg = await navigator.serviceWorker.register(
        'firebase-messaging-sw.js?c=' +
        encodeURIComponent(JSON.stringify(firebaseConfig))
      );

      const messaging = getMessaging(app);

      const token = await getToken(messaging, {
        vapidKey,
        serviceWorkerRegistration: reg
      });

      let lang = 'ar';

      try {
        lang = localStorage.getItem('shlihli-lang') || 'ar';
      } catch (e) {}

      const data = {
        token,
        lang,
        updatedAt: Date.now()
      };

      if (asCourier) {
        data.courier = true;
      }

      await fs.setDoc(
        fs.doc(db, 'tokens', uid()),
        data,
        { merge: true }
      );

      onMessage(messaging, () => {});

      return 'ok';
    },

    async disablePush() {
      await fs.deleteDoc(
        fs.doc(db, 'tokens', uid())
      );
    }
  };
}
