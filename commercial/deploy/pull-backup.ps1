# Off-server backup: copies the newest server backup to this PC over SSH and keeps the last 30.
# Registered as a daily Windows scheduled task by deploy\register-backup-task.ps1 (runs when the PC is on; catches up after).
$ErrorActionPreference = 'Stop'
$dest = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Dakka-Backups'
New-Item -ItemType Directory -Force $dest | Out-Null
$latest = (ssh -o BatchMode=yes dakka "ls -1t /var/lib/dakka/backups/dakka-*.sqlite | head -n1").Trim()
if (-not $latest) { throw 'No backup found on server' }
$name = Split-Path $latest -Leaf
if (-not (Test-Path (Join-Path $dest $name))) { scp -o BatchMode=yes "dakka:$latest" (Join-Path $dest $name) }
Get-ChildItem $dest -Filter 'dakka-*.sqlite' | Sort-Object LastWriteTime -Descending | Select-Object -Skip 30 | Remove-Item
"$(Get-Date -Format s)  $name" | Add-Content (Join-Path $dest 'pull.log')
