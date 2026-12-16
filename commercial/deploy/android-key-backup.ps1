# Creates an encrypted (AES-256-GCM) backup of the Android signing key on the Desktop.
# The password is typed here only, never saved, never shown to anyone else.
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$src = Join-Path $project 'local\secrets\android'
$dir = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Dakka-Signing-Backup'
$out = Join-Path $dir 'Dakka-Android-Signing.dakkabk'
$tool = Join-Path $project 'deploy\secure-backup.cjs'
$check = Join-Path $env:TEMP 'dakka-backup-check.txt'
Remove-Item $check -ErrorAction SilentlyContinue
if (Test-Path $out) { Write-Host "A backup already exists: $out (it was not changed)"; 'EXISTS' | Set-Content $check; return }
Write-Host ''
Write-Host 'Dakka: encrypted backup of the Android signing key' -ForegroundColor Green
Write-Host '[1] Type my own password   [2] Generate a strong password for me'
$choice = Read-Host 'Choose 1 or 2'
function Plain($s){ [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)) }
if ($choice -eq '2') {
  $alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'
  $bytes = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $chars = $bytes | ForEach-Object { $alphabet[$_ % $alphabet.Length] }
  $pw = (($chars[0..5] -join ''), ($chars[6..11] -join ''), ($chars[12..17] -join ''), ($chars[18..23] -join '')) -join '-'
  Write-Host ''
  Write-Host 'YOUR BACKUP PASSWORD (shown once; write it down or save it in a password manager now):' -ForegroundColor Yellow
  Write-Host "    $pw" -ForegroundColor Cyan
  Read-Host 'Press Enter after you have saved it' | Out-Null
  Clear-Host
  $again = Plain (Read-Host 'Type the password again to confirm you saved it correctly' -AsSecureString)
  if ($again -ne $pw) { Write-Host 'Does not match. Nothing was created. Run again.' -ForegroundColor Red; 'MISMATCH' | Set-Content $check; return }
} else {
  $pw = Plain (Read-Host 'Password (16+ characters, mix of letters, digits, symbols)' -AsSecureString)
  $classes = @('[a-z]','[A-Z]','[0-9]','[^a-zA-Z0-9]' | Where-Object { $pw -match $_ }).Count
  if ($pw.Length -lt 16 -or $classes -lt 3) { Write-Host 'Too weak: use 16+ characters with at least 3 of: lowercase, uppercase, digits, symbols.' -ForegroundColor Red; 'WEAK' | Set-Content $check; return }
  $again = Plain (Read-Host 'Repeat password' -AsSecureString)
  if ($again -ne $pw) { Write-Host 'Passwords do not match. Nothing was created.' -ForegroundColor Red; 'MISMATCH' | Set-Content $check; return }
}
New-Item -ItemType Directory -Force $dir | Out-Null
Write-Host 'Encrypting (a few seconds)...'
$pw | node $tool backup $src $out
Write-Host 'Verifying: decrypting the new file and comparing with the original keys...'
$result = ($pw | node $tool verify $out $src) -join "`n"
$pw = $null; $again = $null
Write-Host $result
if ($result -match 'VERIFY-OK') { Write-Host "`nDONE. Backup: $out" -ForegroundColor Green; 'VERIFY-OK' | Set-Content $check }
else { Write-Host 'VERIFY FAILED' -ForegroundColor Red; 'VERIFY-FAILED' | Set-Content $check }
