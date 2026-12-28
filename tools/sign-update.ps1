param(
 [Parameter(Mandatory)][ValidatePattern('^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$')][string]$Version,
 [Parameter(Mandatory)][string]$BuildDir,
 [Parameter(Mandatory)][string]$KeyFile,
 [string]$OutputFile="$PSScriptRoot\..\updates\latest.txt"
)
$ErrorActionPreference='Stop'
$build=(Resolve-Path $BuildDir).Path
$rsa=[Security.Cryptography.RSA]::Create()
try {
 $key=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes((Resolve-Path $KeyFile).Path),$null,'CurrentUser')
 $read=0
 $rsa.ImportPkcs8PrivateKey($key,[ref]$read)
 $mod=[Convert]::ToBase64String($rsa.ExportParameters($false).Modulus)
 foreach($src in 'windows\Updates.cs','android\Release.java'){
  if(!(Get-Content "$PSScriptRoot\..\$src" -Raw).Contains($mod)){throw 'Wrong signing key'}
 }
 $payload="Lumo1|$Version"
 foreach($asset in 'Lumo-Setup-x64.exe','Lumo-Android.apk'){
  $item=Get-Item -LiteralPath "$build\$asset"
  if($item.Length -lt 1000000 -or $item.Length -gt 209715200){throw 'Invalid package size'}
  $payload+="|$($item.Length)|$((Get-FileHash -LiteralPath $item.FullName).Hash.ToLowerInvariant())"
 }
 $sig=$rsa.SignData([Text.Encoding]::ASCII.GetBytes($payload),[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)
 $out=[IO.Path]::GetFullPath($OutputFile)
 [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($out))|Out-Null
 [IO.File]::WriteAllLines($out,@($payload,[Convert]::ToBase64String($sig)),[Text.Encoding]::ASCII)
}finally{
 if($key){[array]::Clear($key,0,$key.Length)}
 $rsa.Dispose()
}
