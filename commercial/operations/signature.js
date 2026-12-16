// Recipient signature pad for proof of delivery. Kept per order across re-renders (the screen redraws on live updates).
const pads=new Map()
export function signaturePad(id,lang){
 if(pads.has(id))return pads.get(id)
 const t=(he,en)=>lang==='en'?en:he
 const box=document.createElement('div');box.className='sigBox'
 const label=document.createElement('p');label.textContent=t('חתימת המקבל (באצבע)','Recipient signature (finger)');box.append(label)
 const c=document.createElement('canvas');c.width=600;c.height=220;c.className='sigPad';c.setAttribute('aria-label',t('אזור חתימה','Signature area'));box.append(c)
 const clear=document.createElement('button');clear.type='button';clear.className='zmBtn';clear.textContent=t('ניקוי חתימה','Clear signature');box.append(clear)
 const g=c.getContext('2d');g.lineWidth=4;g.lineCap='round';g.lineJoin='round';g.strokeStyle='#111'
 const paper=()=>{g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height)};paper()
 let drawing=false,ink=0,last=null
 const at=e=>{const r=c.getBoundingClientRect();return [(e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height]}
 c.style.touchAction='none'
 c.addEventListener('pointerdown',e=>{drawing=true;last=at(e);c.setPointerCapture(e.pointerId)})
 c.addEventListener('pointermove',e=>{if(!drawing)return;const p=at(e);g.beginPath();g.moveTo(...last);g.lineTo(...p);g.stroke();ink+=Math.hypot(p[0]-last[0],p[1]-last[1]);last=p})
 const stop=()=>{drawing=false};c.addEventListener('pointerup',stop);c.addEventListener('pointercancel',stop)
 clear.onclick=()=>{paper();ink=0}
 // A signature needs some real ink (not a single tap).
 const pad={box,value:()=>ink>=60?c.toDataURL('image/png'):undefined,done:()=>pads.delete(id)}
 pads.set(id,pad);return pad
}
