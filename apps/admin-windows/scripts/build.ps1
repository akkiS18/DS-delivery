# DS Admin for Windows: screens -> program -> (with -Setup) installer. Nothing is signed or published here.
param([switch]$Setup)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$web = Join-Path (Split-Path $root -Parent) 'customer-miniapp'
function Assert-Done([string]$what) { if ($LASTEXITCODE -ne 0) { throw "$what failed" } }

Push-Location $web
try { npx --no-install vite build --mode admin-desktop; Assert-Done 'Screens' } finally { Pop-Location }
$out = Join-Path $root 'src\DsAdmin.App\bin\publish'
if (Test-Path $out) { Remove-Item -Recurse -Force $out }
dotnet publish (Join-Path $root 'src\DsAdmin.App') -c Release -r win-x64 --self-contained true -o $out --nologo -v q; Assert-Done 'Program'
if ($Setup) {
    & "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe" /Q (Join-Path $root 'installer\setup.iss'); Assert-Done 'Installer'
    Get-FileHash (Join-Path $root 'installer\Output\DsAdminSetup.exe') -Algorithm SHA256 | Format-List Path, Hash
}
