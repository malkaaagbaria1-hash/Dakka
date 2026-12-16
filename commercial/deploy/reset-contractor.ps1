# Resets the password of the EXISTING delivery-contractor manager account on the PRODUCTION server.
# Nothing is deleted or created: only the password changes, and the account is signed out on all devices.
# A database backup is taken first. The new password is shown only in this window - write it down.
# Only LOGIN-OK / LOGIN-FAILED (no password, no email) is written to %TEMP%\dakka-login-check.txt.
$ErrorActionPreference = 'Stop'
$check = Join-Path $env:TEMP 'dakka-login-check.txt'

# The server script (/usr/local/bin/dakka-reset-contractor) backs up the database, finds the single manager
# account that is not on @dakka.co.il (those are internal/demo accounts) and resets only its password.
$out = ssh dakka 'dakka-reset-contractor'
$out | Where-Object { $_ -notmatch '^New password' } | ForEach-Object { Write-Host $_ }

$m = [regex]::Match(($out -join "`n"), 'New password\s+(\S+@\S+)\s+(\S+)')
if (-not $m.Success) { "$(Get-Date -Format s) NO-RESET" | Set-Content $check; Write-Host 'Password was NOT changed.' -ForegroundColor Red; exit 1 }
$body = @{ action = 'login'; email = $m.Groups[1].Value; password = $m.Groups[2].Value } | ConvertTo-Json
$ok = $false
foreach ($u in @('https://dakka.co.il', 'https://188-191-147-129.sslip.io')) {
  try { $r = Invoke-RestMethod -Uri "$u/api" -Method Post -Body $body -ContentType 'application/json' -Headers @{ Origin = $u }; $ok = [bool]$r.token; break }
  catch { if ($_.Exception.Response) { break } }
}
$result = if ($ok) { 'LOGIN-OK' } else { 'LOGIN-FAILED' }
# Same login through the real website form (Chrome, phone size). Password passed only via environment variables.
$pwCore = 'C:\Users\fadou\AppData\Local\Temp\claude\s\445065953509\scratchpad\snap3\node_modules\playwright-core'
if (Test-Path $pwCore) {
  $env:DAKKA_UI_EMAIL = $m.Groups[1].Value; $env:DAKKA_UI_PW = $m.Groups[2].Value
  $ui = node (Join-Path $PSScriptRoot 'ui-login-check.cjs') $pwCore
  Remove-Item Env:DAKKA_UI_PW, Env:DAKKA_UI_EMAIL
  $result = "$result / $ui"
}
"$(Get-Date -Format s) $result" | Set-Content $check
Write-Host ''
Write-Host "Live login test with the new password: $result" -ForegroundColor $(if ($ok) { 'Green' } else { 'Red' })
Write-Host ''
Write-Host ('Email:     ' + $m.Groups[1].Value)
Write-Host 'Password (type it exactly; it has no spaces):'
Write-Host ''
Write-Host ('    ' + $m.Groups[2].Value + '    ') -ForegroundColor Black -BackgroundColor Yellow
Write-Host ''
Write-Host 'On the login screen you can tap the Show button under the password to check what you typed.'
Write-Host 'Write the password down now, then close this window.'
