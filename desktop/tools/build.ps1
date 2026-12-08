# Builds desktop/OpenChat.exe with the .NET Framework 4.x C# compiler.
# No SDK, no NuGet, no external packages: only csc.exe and GAC assemblies.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (!(Test-Path $csc)) { $csc = 'C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (!(Test-Path $csc)) { throw 'csc.exe not found. Install .NET Framework 4.x.' }

$icon = Join-Path $root 'OpenChat.ico'
if (!(Test-Path $icon)) {
    & (Join-Path $PSScriptRoot 'make-icon.ps1')
}

$src = Get-ChildItem (Join-Path $PSScriptRoot '..\src\*.cs') | ForEach-Object { $_.FullName }
$out = Join-Path $PSScriptRoot '..\OpenChat.exe'
$manifest = Join-Path $PSScriptRoot '..\app.manifest'

$cscArgs = @(
    '/nologo', '/target:winexe', '/platform:anycpu', '/optimize+', '/codepage:65001',
    ('/out:' + $out),
    ('/win32manifest:' + $manifest),
    ('/win32icon:' + $icon),
    '/reference:System.dll',
    '/reference:System.Core.dll',
    '/reference:System.Drawing.dll',
    '/reference:System.Windows.Forms.dll',
    '/reference:System.Web.Extensions.dll'
) + $src

& $csc $cscArgs
if ($LASTEXITCODE -ne 0) { throw "Compilation failed with exit code $LASTEXITCODE" }
Write-Host ("Built " + (Resolve-Path $out) + " (" + ((Get-Item $out).Length) + " bytes)")

