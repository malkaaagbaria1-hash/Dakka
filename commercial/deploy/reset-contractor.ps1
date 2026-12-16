# Resets the password of the EXISTING delivery-contractor manager account on the PRODUCTION server.
# Nothing is deleted or created: only the password changes, and the account is signed out on all devices.
# A database backup is taken first. The new password is shown only in this window - write it down.
# Only LOGIN-OK / LOGIN-FAILED (no password, no email) is written to %TEMP%\dakka-login-check.txt.
$ErrorActionPreference = 'Stop'
$check = Join-Path $env:TEMP 'dakka-login-check.txt'

# The server script (/usr/local/bin/dakka-reset-contractor) backs up the database, finds the single manager
# account that is not on @dakka.co.il (those are internal/demo accounts) and resets only its password.
$out = ssh dakka 'dakka-reset-contractor'
$out | ForEach-Object { Write-Host $_ }

$m = [regex]::Match(($out -join "`n"), 'New password\s+(\S+@\S+)\s+(\S+)')
if (-not $m.Success) { "$(Get-Date -Format s) NO-RESET" | Set-Content $check; Write-Host 'Password was NOT changed.' -ForegroundColor Red; exit 1 }
$body = @{ action = 'login'; email = $m.Groups[1].Value; password = $m.Groups[2].Value } | ConvertTo-Json
$ok = $false
foreach ($u in @('https://dakka.co.il', 'https://188-191-147-129.sslip.io')) {
  try { $r = Invoke-RestMethod -Uri "$u/api" -Method Post -Body $body -ContentType 'application/json' -Headers @{ Origin = $u }; $ok = [bool]$r.token; break }
  catch { if ($_.Exception.Response) { break } }
}
$result = if ($ok) { 'LOGIN-OK' } else { 'LOGIN-FAILED' }
"$(Get-Date -Format s) $result" | Set-Content $check
Write-Host ''
Write-Host "Live login test with the new password: $result" -ForegroundColor $(if ($ok) { 'Green' } else { 'Red' })
Write-Host 'Write the password down now, then close or clear this window (Clear-Host).'
