param([string]$Deps="$PSScriptRoot\..\..",[string]$Out="$PSScriptRoot\..\..\Lumo.apk")
$ErrorActionPreference='Stop'
function Test-ToolResult {if($LASTEXITCODE){throw "Android build failed ($LASTEXITCODE)"}}
$root=(Resolve-Path "$PSScriptRoot\..").Path
$deps=(Resolve-Path $Deps).Path
$sdk="$deps\android-15"
$platform="$deps\platform\android-35\android.jar"
$jdk=(Get-ChildItem "$deps\jdk*\bin\javac.exe"|Select-Object -First 1).DirectoryName
$gen="$deps\android-build"
foreach($dir in 'classes','dex','extra','extra\assets'){New-Item -ItemType Directory -Force "$gen\$dir" |Out-Null}
# Explicit ZIP entry paths avoid backslashes in nested Android assets on Windows.
Copy-Item "$root\ui","$root\licenses" -Destination "$gen\extra\assets" -Recurse -Force
New-Item -ItemType Directory -Force "$gen\extra\lib" |Out-Null
Copy-Item "$deps\lib\jni\*" -Destination "$gen\extra\lib" -Recurse -Force
if(Test-Path "$gen\extra\lib\jni"){throw 'Use a fresh android-build directory for native libraries'}
& "$sdk\aapt2.exe" compile --dir "$PSScriptRoot\res" -o "$gen\res.zip"
Test-ToolResult
& "$sdk\aapt2.exe" link -I $platform --manifest "$PSScriptRoot\AndroidManifest.xml" -o "$gen\base.apk" "$gen\res.zip"
Test-ToolResult
& "$jdk\javac.exe" -encoding UTF-8 -source 8 -target 8 -bootclasspath $platform -cp "$deps\lib\classes.jar;$deps\zxing.jar;$sdk\core-lambda-stubs.jar" -d "$gen\classes" "$PSScriptRoot\MainActivity.java" "$PSScriptRoot\Tunnel.java" "$PSScriptRoot\Scanner.java" "$PSScriptRoot\Release.java" "$PSScriptRoot\UpdateProvider.java"
Test-ToolResult
& "$jdk\jar.exe" cf "$gen\app.jar" -C "$gen\classes" .
Test-ToolResult
& "$jdk\java.exe" -cp "$sdk\lib\d8.jar" com.android.tools.r8.D8 --min-api 26 --release --lib $platform --output "$gen\dex" "$gen\app.jar" "$deps\lib\classes.jar" "$deps\zxing.jar"
Test-ToolResult
Copy-Item "$gen\dex\classes.dex" -Destination "$gen\extra\classes.dex" -Force
$zip=[IO.Compression.ZipFile]::Open("$gen\base.apk",'Update')
try{
 Get-ChildItem "$gen\extra" -Recurse -File |ForEach-Object {
  $name=$_.FullName.Substring("$gen\extra\".Length).Replace('\','/')
  [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$_.FullName,$name,'Optimal')|Out-Null
 }
}finally{$zip.Dispose()}
$zip=[IO.Compression.ZipFile]::OpenRead("$gen\base.apk")
try {
 foreach($path in 'classes.dex','assets/ui/index.html','assets/ui/app.js','assets/ui/core.js','assets/ui/motion.js','assets/ui/flags/de.svg','lib/arm64-v8a/libgojni.so'){
  if(!$zip.GetEntry($path)){throw "Missing APK asset $path"}
 }
}finally{$zip.Dispose()}
& "$sdk\zipalign.exe" -f -P 16 4 "$gen\base.apk" "$gen\aligned.apk"
Test-ToolResult
$store="$deps\lumo-signing.p12"
$pwfile="$deps\lumo-signing.dpapi"
try{
 if(!(Test-Path $store)){
  $bytes=New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $env:LUMO_STORE_PASS=[Convert]::ToBase64String($bytes)
  ConvertTo-SecureString $env:LUMO_STORE_PASS -AsPlainText -Force |ConvertFrom-SecureString |Set-Content -LiteralPath $pwfile
  & "$jdk\keytool.exe" -genkeypair -alias lumo -storetype PKCS12 -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Lumo Local Build" -keystore $store -storepass:env LUMO_STORE_PASS -keypass:env LUMO_STORE_PASS
  Test-ToolResult
 }else{
  $pw=Get-Content -LiteralPath $pwfile | ConvertTo-SecureString
  $env:LUMO_STORE_PASS=[System.Net.NetworkCredential]::new('',$pw).Password
 }
 & "$jdk\java.exe" -jar "$sdk\lib\apksigner.jar" sign --ks $store --ks-pass env:LUMO_STORE_PASS --v4-signing-enabled false --out $Out "$gen\aligned.apk"
 Test-ToolResult
 & "$jdk\java.exe" -jar "$sdk\lib\apksigner.jar" verify --verbose --print-certs $Out
 Test-ToolResult
 & "$sdk\zipalign.exe" -c -P 16 4 $Out
 Test-ToolResult
}finally{$env:LUMO_STORE_PASS=$null}


