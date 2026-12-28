param([string]$Deps="$PSScriptRoot\..\..",[string]$Out="$PSScriptRoot\..\..\bin")
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot\..").Path
$deps=(Resolve-Path $Deps).Path
New-Item -ItemType Directory -Force $Out|Out-Null
$out=(Resolve-Path $Out).Path
Copy-Item "$deps\webview\lib\net462\Microsoft.Web.WebView2.Core.dll","$deps\webview\lib\net462\Microsoft.Web.WebView2.WinForms.dll","$deps\webview\runtimes\win-x64\native\WebView2Loader.dll","$deps\win\xray.exe","$deps\win\wintun.dll" -Destination $Out -Force
Copy-Item "$root\ui","$root\licenses" -Destination $Out -Recurse -Force
$csc="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $csc /nologo /target:exe /platform:x64 /optimize+ /codepage:65001 "/out:$Out\LumoHost.exe" "$PSScriptRoot\Host.cs"
if($LASTEXITCODE){throw 'Host build failed'}
& $csc /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /nowarn:0649 "/win32icon:$PSScriptRoot\lumo.ico" "/out:$Out\Lumo.exe" /r:System.Security.dll /r:System.Web.Extensions.dll "/r:$Out\Microsoft.Web.WebView2.WinForms.dll" "/r:$Out\Microsoft.Web.WebView2.Core.dll" "$PSScriptRoot\Lumo.cs" "$PSScriptRoot\Updates.cs"
if($LASTEXITCODE){throw 'Client build failed'}
