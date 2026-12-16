param([string]$RestoreTo, [string]$Folder="$HOME\Desktop\Dakka-Signing-Backup")
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$key=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes("$Folder\android-recovery.dpapi"),$null,'CurrentUser')
$archive="$Folder\android-20261216.dakkabk"
$tool="$Folder\restore-backup.cjs"
try {
    if ($RestoreTo) {
        if (Test-Path -LiteralPath $RestoreTo) { throw 'Choose a new folder' }
        [Convert]::ToBase64String($key) | node $tool restore $archive $RestoreTo
        if ($LASTEXITCODE) { throw 'Restore failed' }
    } else {
        $RestoreTo="$PSScriptRoot\..\local\secrets\android"
    }
    [Convert]::ToBase64String($key) | node $tool verify $archive $RestoreTo
    if ($LASTEXITCODE) { throw 'Verification failed' }
} finally {
    [Array]::Clear($key,0,$key.Length)
}
