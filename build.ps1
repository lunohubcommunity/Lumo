param([ValidateSet('All','Windows','Android')][string]$Target='All')
$ErrorActionPreference='Stop'
$deps=Join-Path $PSScriptRoot '.build'
New-Item -ItemType Directory -Force $deps | Out-Null
function Get-LumoDependency([string]$Name,[string]$Uri,[string]$Hash,[string]$Folder,[string]$Marker){
 $file=Join-Path $deps $Name
 if(!(Test-Path $file)){
  & curl.exe --proto '=https' --proto-redir '=https' -fL --retry 2 $Uri -o $file
  if($LASTEXITCODE){throw "Не удалось скачать $Name"}
 }
 if((Get-FileHash $file -Algorithm SHA256).Hash -ne $Hash){throw "Ошибка контрольной суммы $Name"}
 if($Marker -and !(Test-Path (Join-Path $deps $Marker))){
  $dest=Join-Path $deps $Folder
  New-Item -ItemType Directory -Force $dest|Out-Null
  & tar.exe -xf $file -C $dest
  if($LASTEXITCODE){throw "Ошибка распаковки $Name"}
 }
}
if($Target -ne 'Android'){
 Get-LumoDependency 'win.zip' 'https://github.com/XTLS/Xray-core/releases/download/v26.12.22/Xray-windows-64.zip' 911102B2E68F91E38C44A54081657C25C586A1F4119A809B68E24C2E382A369D win 'win\xray.exe'
 Get-LumoDependency 'webview.zip' 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.3537.50/microsoft.web.webview2.1.0.3537.50.nupkg' 5EA526BBD728ADDA0DA4D31219267E96460494A427E4894C4E09D9F320F4B9AA webview 'webview\lib\net462\Microsoft.Web.WebView2.Core.dll'
 & "$PSScriptRoot\windows\build.ps1" -Deps $deps -Out "$deps\Lumo"
 Copy-Item "$PSScriptRoot\README.md" "$deps\Lumo\README.md" -Force
 Get-LumoDependency 'inno.nupkg' 'https://api.nuget.org/v3-flatcontainer/tools.innosetup/6.7.3/tools.innosetup.6.7.3.nupkg' F780898E402FF80612CC8D9FCB8C6E02932BD1CB4C900FFDAA31F9341CFB49F4 inno 'inno\tools\ISCC.exe'
 & "$deps\inno\tools\ISCC.exe" /Qp "/DPayload=$deps\Lumo" "/DTargetDir=$deps" "$PSScriptRoot\windows\Lumo.iss"
 if($LASTEXITCODE){throw 'Не удалось собрать установщик Windows'}
}
if($Target -ne 'Windows'){
 Get-LumoDependency 'jdk.zip' 'https://corretto.aws/downloads/resources/17.0.21.1.2/amazon-corretto-17.0.21.1.2-windows-x64-jdk.zip' 2C8F079D861A42574718085186DCCD0A15376DD6922F6ABD395B4BE436D780C2 '.' 'jdk17.0.21_1\bin\java.exe'
 Get-LumoDependency 'platform.zip' 'https://dl.google.com/android/repository/platform-35_r02.zip' 0988CACAD01B38A18A47BAC14A0695F246BC76C1B06C0EEB8EB0DC825AB0C8E0 platform 'platform\android-35\android.jar'
 Get-LumoDependency 'tools.zip' 'https://dl.google.com/android/repository/build-tools_r35_windows.zip' 5753C679A1B90BCF6FBC9945A2CE39DFB9E74F1DF0831A1E1866AE5B594326F0 '.' 'android-15\aapt2.exe'
 Get-LumoDependency 'lib.aar' 'https://github.com/2dust/AndroidLibXrayLite/releases/download/v26.12.22/libv2ray.aar' 6DD2E2A0D7A07713790B96109020667594DB920153C5A0E924A7DBFA166330E0 lib 'lib\classes.jar'
 Get-LumoDependency 'zxing.jar' 'https://repo.maven.apache.org/maven2/com/google/zxing/core/3.5.3/core-3.5.3.jar' 8D8064C1636FDAEF7189DD9055C7D59950A8940A12F2293956446EC3C109FD82 '' ''
 & "$PSScriptRoot\android\build.ps1" -Deps $deps -Out "$deps\Lumo.apk"
}
Write-Output "Готово. Результаты в $deps"
