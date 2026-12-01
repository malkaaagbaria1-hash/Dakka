// Dry-run by default. Run with explicit --apply only after backup and stopping old clients.
const {initializeApp,applicationDefault}=require('firebase-admin/app');
const {getFirestore}=require('firebase-admin/firestore');
const {randomInt}=require('node:crypto');
const projectId=process.env.GCLOUD_PROJECT;
if(!projectId) throw new Error('Set GCLOUD_PROJECT explicitly.');
initializeApp({projectId,credential:applicationDefault()});
const db=getFirestore();
const apply=process.argv.includes('--apply');
(async()=>{let count=0;for(const doc of await db.collection('orders').listDocuments()){
 const snap=await doc.get();if(!snap.exists||snap.get('privacyVersion')===2)continue;count++;
 if(!apply)continue;
 await db.runTransaction(async t=>{const s=await t.get(doc);if(!s.exists||s.get('privacyVersion')===2)return;const d=s.data();const contact=doc.collection('private').doc('contact'), secret=doc.collection('secret').doc('code');const c=await t.get(contact), k=await t.get(secret);
 t.set(contact,{phone:'',courierPhone:'',...(c.data()||{}),from:d.from||'',to:d.to||'',notes:d.notes||'',fromGeo:d.fromGeo||null,toGeo:d.toGeo||null});
 if(!k.exists)t.set(secret,{code:String(randomInt(10000)).padStart(4,'0')});
 const approx=d.fromGeo?{lat:Math.round(d.fromGeo.lat*100)/100,lng:Math.round(d.fromGeo.lng*100)/100}:null;
 t.update(doc,{from:'',to:'',notes:'',fromGeo:approx,toGeo:null,privacyVersion:2});});
 }console.log(`${apply?'Migrated':'Would migrate'} ${count} orders in ${projectId}`);})().catch(e=>{console.error(e.message);process.exitCode=1;});
