# One-time: installs this PC's Dakka deploy key on the server.
# After the first install the server accepts KEY LOGIN ONLY (password login is disabled for security),
# so this script first checks the key and stops if it already works.
ssh -o BatchMode=yes -o ConnectTimeout=15 dakka "echo ok" *> $null
if ($LASTEXITCODE -eq 0) {
  Write-Host ''
  Write-Host 'The SSH key already works - nothing to do. Connect with:  ssh dakka' -ForegroundColor Green
  Write-Host 'Password login is disabled on the server on purpose. Emergency access: Kamatera web console.'
  return
}
$pub = Get-Content "$env:USERPROFILE\.ssh\dakka_ed25519.pub" -Raw
Write-Host ''
Write-Host "Connecting to 188.191.147.129 - type the root password from Kamatera when asked (nothing appears while typing)." -ForegroundColor Green
$pub | ssh -o StrictHostKeyChecking=accept-new -o PubkeyAuthentication=no root@188.191.147.129 "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys && echo KEY-INSTALLED"
if ($LASTEXITCODE -eq 0) { Write-Host "Done. You can close this tab." -ForegroundColor Green }
else { Write-Host "Failed. If the server already has the key, password login is disabled by design - use the Kamatera web console to re-add a key." -ForegroundColor Red }
