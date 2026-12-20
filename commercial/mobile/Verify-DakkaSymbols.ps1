param([Parameter(Mandatory)][string]$Ipa,[Parameter(Mandatory)][string]$Folder,[string]$Suffix='')
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Read-DakkaArmUuid($archive,$entry,[int]$type){
 $z=[IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $archive).Path)
 try {
  $hits=@($z.Entries | Where-Object FullName -ceq $entry)
  if($hits.Count -ne 1 -or $hits[0].Length -lt 56 -or $hits[0].Length -gt 134217728){throw "Missing or invalid $entry"}
  $reader=[IO.BinaryReader]::new($hits[0].Open())
  try{
   if($reader.ReadUInt32() -ne 4277009103 -or $reader.ReadUInt32() -ne 16777228){throw 'Expected thin arm64 Mach-O'}
   $subtype=$reader.ReadUInt32()
   if($reader.ReadUInt32() -ne $type){throw 'Unexpected Mach-O type'}
   $n=$reader.ReadUInt32()
   $size=$reader.ReadUInt32()
   if(!$n -or $n -gt 4096 -or $size -gt 4194304 -or $size+32 -gt $hits[0].Length){throw 'Invalid load command bounds'}
   [void]$reader.ReadUInt64()
   $cmds=$reader.ReadBytes($size)
   if($cmds.Length -ne $size){throw 'Truncated commands'}
   $offset=0
   $uuid=$null
   for($i=0;$i -lt $n;$i++){
    if($offset+8 -gt $size){throw 'Invalid command header'}
    $kind=[BitConverter]::ToUInt32($cmds,$offset)
    $length=[BitConverter]::ToUInt32($cmds,($offset+4))
    if($length -lt 8 -or $length%8 -or $length -gt ($size-$offset)){throw 'Invalid command length'}
    if($kind -eq 27){
     if($uuid -or $length -ne 24){throw 'Invalid LC_UUID'}
     $uuid=[BitConverter]::ToString($cmds,($offset+8),16)
    }
    $offset+=$length
   }
   if($offset -ne $size -or !$uuid -or $uuid -match '^[0-]+$'){throw 'Missing UUID'}
   return "$subtype/$uuid"
  }finally{$reader.Dispose()}
 }finally{$z.Dispose()}
}
foreach($name in 'App','Capacitor','CapacitorGeolocation','CapacitorPushNotifications','Cordova','IONGeolocationLib'){
 $base="$name.framework"
 $path="Payload/App.app/Frameworks/$base/$name"
 $type=6
 if($name -eq 'App'){$base='App.app';$path='Payload/App.app/App';$type=2}
 $file=Join-Path $Folder "$base.dSYM$Suffix.zip"
 $bin=Read-DakkaArmUuid $Ipa $path $type
 $sym=Read-DakkaArmUuid $file "$base.dSYM/Contents/Resources/DWARF/$name" 10
 if($bin -cne $sym){throw "Symbol mismatch $name"}
 Write-Output "PASS arm64 UUID $name"
}
