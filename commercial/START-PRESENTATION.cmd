@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 goto backup
node -e "process.exit(Number(process.versions.node.split('.')[0]) >=24 ? 0 : 1)"
if errorlevel 1 goto backup
set PORT=4288
node -e "fetch('http://127.0.0.1:4288/join.json',{signal:AbortSignal.timeout(1200)}).then(r=>r.json()).then(x=>process.exit(typeof x.phoneURL==='string'?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 (
 start "" "http://127.0.0.1:4288/"
 exit /b
)
echo Dakka-Presentation - Keep this window open. Ctrl+C to stop.
echo Use a trusted local Wi-Fi network and fictional data only.
node local/server.cjs --lan --open
if errorlevel 1 (
 echo Server failed. Close any previous FIXED presentation window and retry.
 pause
)
exit /b
:backup
echo Node.js 24+ not found. Opening the offline version.
start "" "%~dp0Dakka-Presentation.html"
