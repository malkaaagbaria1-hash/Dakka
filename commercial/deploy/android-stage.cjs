// Prepare a fresh, unconfigured copy from a reviewed source bundle.
'use strict'
const fs=require('node:fs'), path=require('node:path'), cp=require('node:child_process')
const archive=path.resolve(process.argv[2])
const out=path.resolve('evidence/rc17',process.argv[3]||'android-stage')
if(path.dirname(out)!==path.resolve('evidence/rc17')||fs.existsSync(out))throw Error('Use a fresh staging directory')
fs.mkdirSync(out)
cp.execFileSync('tar.exe',['-xf',archive,'-C',out,'mobile'])
process.chdir(path.join(out,'mobile'))
const host='staging-188-191-147-129.sslip.io',origin='https://'+host
if(fs.existsSync('android/app/google-services.json')||process.env.DAKKA_ANDROID_SIGNING)throw Error('Use a clean copy without signing or Firebase')
const config=JSON.parse(fs.readFileSync('capacitor.config.json'))
config.appId='app.dakka.delivery.staging'
config.appName='Dakka Stage'
config.server.url=origin
config.server.allowNavigation=[host]
fs.writeFileSync('capacitor.config.json',JSON.stringify(config,null,2))
function update(f,a,b){
 const s=fs.readFileSync(f,'utf8')
 if(!s.includes(a))throw Error('Unexpected source '+f)
 fs.writeFileSync(f,s.replace(a,b))
}
update('android/app/build.gradle','applicationId "app.dakka.delivery"','applicationId "app.dakka.delivery.staging"')
update('android/app/src/main/java/app/dakka/delivery/ShiftRequest.java','("https://dakka.co.il".equals(origin) || "https://188-191-147-129.sslip.io".equals(origin))','"'+origin+'".equals(origin)')
update('www/index.html',"const targets=['https://dakka.co.il','https://188-191-147-129.sslip.io']","const targets=['"+origin+"']")
const strings='android/app/src/main/res/values/strings.xml'
fs.writeFileSync(strings,fs.readFileSync(strings,'utf8').replace(/(<string name="(?:app_name|title_activity_main)">)[^<]*/g,'$1Dakka Stage').replaceAll('app.dakka.delivery','app.dakka.delivery.staging'))
console.log('Prepared staging-only Android debug source',out)
