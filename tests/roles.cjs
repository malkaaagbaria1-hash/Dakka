const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, query, where } = require('firebase/firestore');
const { readFileSync } = require('node:fs');
(async()=>{
 const env=await initializeTestEnvironment({projectId:process.env.DAKKA_TEST_PROJECT||'demo-dakka',firestore:{rules:readFileSync('firestore.rules','utf8'),host:'127.0.0.1',port:8080}});
 try {
 await env.clearFirestore();
 await env.withSecurityRulesDisabled(async c=>{
  const db=c.firestore();
  for(const [id,role] of [['a','rest'],['b','rest'],['c','drv'],['d','drv']]) await setDoc(doc(db,'users',id),{name:id,phone:'',adult:true,role});
  await setDoc(doc(db,'orders','one'),{by:'a',courier:null,status:'open',privacyVersion:2});
  await setDoc(doc(db,'orders','two'),{by:'b',courier:'c',status:'taken',privacyVersion:2});
  await setDoc(doc(db,'orders','two','private','contact'),{phone:'test'});
  await setDoc(doc(db,'orders','two','msgs','m'),{text:'private'});
 });
 const db=id=>env.authenticatedContext(id,{email_verified:true}).firestore();
 const a=db('a'), b=db('b'), c=db('c'), d=db('d'), x=db('x');
 await assertSucceeds(getDoc(doc(a,'orders','one')));
 await assertFails(getDoc(doc(b,'orders','one')));
 await assertFails(getDocs(query(collection(b,'orders'),where('status','==','open'),where('privacyVersion','==',2))));
 await assertSucceeds(getDocs(query(collection(a,'orders'),where('by','==','a'))));
 await assertFails(updateDoc(doc(b,'orders','one'),{status:'cancelled',cancelReason:'',cancelledAt:1}));
 await assertFails(deleteDoc(doc(b,'orders','one')));
 await assertFails(updateDoc(doc(b,'orders','one'),{status:'taken',courier:'b',courierName:'b',takenAt:1}));
 await assertFails(updateDoc(doc(b,'users','b'),{role:'drv'}));
 await assertFails(getDoc(doc(a,'orders','two','private','contact')));
 await assertFails(getDoc(doc(a,'orders','two','msgs','m')));
 await assertSucceeds(getDocs(query(collection(c,'orders'),where('status','==','open'),where('privacyVersion','==',2))));
 await assertSucceeds(getDoc(doc(c,'orders','two','private','contact')));
 await assertFails(getDoc(doc(d,'orders','two','private','contact')));
 await assertFails(getDoc(doc(x,'orders','one')));
 await assertFails(getDoc(doc(env.authenticatedContext('a',{email_verified:false}).firestore(),'orders','one')));
 await assertSucceeds(updateDoc(doc(d,'orders','one'),{status:'taken',courier:'d',courierName:'d',takenAt:1}));
 await assertSucceeds(updateDoc(doc(d,'orders','one'),{status:'picked',pickedAt:Date.now()}));
 await assertFails(updateDoc(doc(d,'orders','one'),{status:'delivered',deliveredAt:Date.now()}));
 await assertFails(updateDoc(doc(a,'orders','one'),{status:'delivered',deliveredAt:Date.now()}));
 await assertFails(updateDoc(doc(c,'orders','one'),{deliveryRequestedAt:Date.now()}));
 await assertSucceeds(updateDoc(doc(d,'orders','one'),{deliveryRequestedAt:Date.now()}));
 await assertFails(updateDoc(doc(b,'orders','one'),{status:'delivered',deliveredAt:Date.now()}));
 await assertFails(updateDoc(doc(d,'orders','one'),{status:'delivered',deliveredAt:Date.now()}));
 await assertSucceeds(updateDoc(doc(a,'orders','one'),{status:'delivered',deliveredAt:Date.now()}));
 await assertFails(deleteDoc(doc(a,'orders','one')));
 console.log('Role isolation and Spark delivery tests passed');
 } finally {await env.cleanup();}
})().catch(e=>{console.error(e);process.exitCode=1;});
