# Creates real PRODUCTION accounts on the Dakka server. Passwords are shown only in this window - write them down.
# 1 = platform admin (you), 2 = delivery contractor (manager), 3 = list accounts, 4 = reset a password
$ErrorActionPreference = 'Stop'
$site = 'https://dakka.co.il'
$check = Join-Path $env:TEMP 'dakka-login-check.txt'
# After creating/resetting: log in on the LIVE server with the new password. Only OK/FAILED is written to $check (no password).
function Test-LiveLogin($out) {
  $out | ForEach-Object { Write-Host $_ }
  $m = [regex]::Match(($out -join "`n"), '(\S+@\S+)\s+(\S+)')
  if (-not $m.Success) { "$(Get-Date -Format s) NO-PASSWORD-IN-OUTPUT" | Set-Content $check; return }
  $body = @{ action = 'login'; email = $m.Groups[1].Value; password = $m.Groups[2].Value } | ConvertTo-Json
  $ok = $false
  # Official domain first; the backup address reaches the same server if this PC's DNS has not picked up the domain yet.
  foreach ($u in @($site, 'https://188-191-147-129.sslip.io')) {
    try { $r = Invoke-RestMethod -Uri "$u/api" -Method Post -Body $body -ContentType 'application/json' -Headers @{ Origin = $u }; $ok = [bool]$r.token; break }
    catch { if ($_.Exception.Response) { break } }
  }
  $result = if ($ok) { 'LOGIN-OK' } else { 'LOGIN-FAILED' }
  "$(Get-Date -Format s) $result" | Set-Content $check
  Write-Host ''; Write-Host "Live login test: $result" -ForegroundColor $(if ($ok) { 'Green' } else { 'Red' })
}
$run = 'cd /opt/dakka/current && sudo -u dakka env $(cat /etc/dakka/env | xargs) node local/pilot-admin.cjs'
function Get-Email($prompt) { $e = (Read-Host $prompt).Trim(); if ($e -notmatch '^[^@\s''"]+@[^@\s''"]+\.[^@\s''"]+$') { throw 'Invalid email' }; $e }
Write-Host ''
Write-Host 'Dakka production accounts' -ForegroundColor Green
Write-Host '  1  Create platform admin account (first time only)'
Write-Host '  2  Add a delivery contractor (company + manager email)'
Write-Host '  3  List accounts'
Write-Host '  4  Reset a password'
switch (Read-Host 'Choose 1-4') {
  '1' { $e = Get-Email 'Admin email'; Test-LiveLogin (ssh dakka "$run setup '$e'") }
  '2' { $c = (Read-Host 'Contractor company name') -replace "[^\p{L}\p{N} .&-]", ''; $e = Get-Email 'Contractor manager email'; Test-LiveLogin (ssh dakka "$run add-manager '$c' '$e'") }
  '3' { ssh dakka "$run list" }
  '4' { $e = Get-Email 'Email to reset'; Test-LiveLogin (ssh dakka "$run reset '$e'") }
  default { Write-Host 'Nothing done.' }
}
Write-Host ''
Write-Host "Sign in at: $site" -ForegroundColor Green
Write-Host 'Save the password now - it is not stored anywhere in readable form.' -ForegroundColor Yellow
