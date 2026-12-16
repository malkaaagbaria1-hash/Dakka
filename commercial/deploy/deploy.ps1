# Dakka - deploy from Windows to the VPS (uses the OpenSSH client built into Windows).
#   First time:   .\deploy\deploy.ps1 -Server root@1.2.3.4 -Install -Domain dakka.co.il -Email you@example.com
#   Every update: .\deploy\deploy.ps1 -Server root@1.2.3.4
#   Secrets:      .\deploy\deploy.ps1 -Server root@1.2.3.4 -Secrets   (uploads local\secrets\* to /etc/dakka/secrets)
# Runs the full test suite first and refuses to deploy if anything fails (unless -SkipTests).
param([Parameter(Mandatory)][string]$Server,[switch]$Install,[string]$Domain,[string]$Email,[switch]$Secrets,[switch]$SkipTests)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
Set-Location $root
if($Install){
  if(-not $Domain -or -not $Email){throw 'Use -Domain and -Email with -Install'}
  scp "$root\deploy\install.sh" "${Server}:/root/dakka-install.sh"
  ssh $Server "bash /root/dakka-install.sh $Domain $Email"
}
if($Secrets){
  $files=Get-ChildItem "$root\local\secrets" -File
  if(-not $files){throw 'local\secrets is empty'}
  foreach($f in $files){scp $f.FullName "${Server}:/etc/dakka/secrets/$($f.Name)"}
  ssh $Server "chown -R root:dakka /etc/dakka/secrets && chmod 640 /etc/dakka/secrets/* && systemctl restart dakka"
  Write-Host 'Secrets uploaded and service restarted.'
  if(-not $Install){return}
}
if(-not $SkipTests){
  npm test
  if($LASTEXITCODE -ne 0){throw 'Tests failed - not deploying'}
}
$tgz=Join-Path $env:TEMP 'dakka-release.tgz'
if(Test-Path $tgz){Remove-Item $tgz}
tar -czf $tgz --exclude=node_modules --exclude=data --exclude=evidence --exclude=local/secrets --exclude=.claude --exclude=*.zip functions local operations store deploy package.json
scp $tgz "${Server}:/tmp/dakka-release.tgz"
ssh $Server "/usr/local/bin/dakka-activate /tmp/dakka-release.tgz"
if($LASTEXITCODE -ne 0){throw 'Activation failed - previous version restored'}
Write-Host 'Deployed.'
