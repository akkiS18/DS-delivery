<#
Builds the signed RELEASE APKs of both apps for a production HTTPS API (Stage 8C). Run it yourself; the keystore password is typed at a hidden
prompt and lives only in this process's environment while Gradle runs.

  powershell -ExecutionPolicy Bypass -File scripts\build-release-apks.ps1 -ApiUrl https://api.example.uz -VersionCode 1 -VersionName 1.0.0

Output: <OutDir>\ds-customer-release-<versionName>.apk, ds-restaurant-release-<versionName>.apk, ds-taxi-release-<versionName>.apk,
ds-admin-release-<versionName>.apk and ds-courier-release-<versionName>.apk with SHA-256 files. Add -CustomerAab to build ONLY the customer app as a Google Play bundle (.aab, signed with the upload key; the other apps are skipped). Add -OnlyAdmin to build just the DS Admin app, -OnlyCourier for just the DS Courier app, -OnlyTaxi for just the taxi operator app, -OnlyRestaurant for just the restaurant app (the restaurant app needs no Node; the admin and courier apps build their offline map pages with it), or -OnlyCustomer for just the customer APK, or -TestInstall for a customer APK with its own id (com.dsdelivery.customer.test, name "DS Test") that installs NEXT TO the Play app.
Needs Node (customer web build), the Android SDK and a JDK (Android Studio's is found automatically). The keystore comes from
scripts\create-release-keystore.ps1. It does not install anything on a phone and never uses the debug key.
#>
param(
  [Parameter(Mandatory)][string]$ApiUrl,
  [Parameter(Mandatory)][int]$VersionCode,
  [Parameter(Mandatory)][string]$VersionName,
  [string]$Keystore = (Join-Path $env:USERPROFILE 'DS-secrets\ds-release.jks'),
  [string]$Alias = 'ds-release',
  [string]$OutDir = (Join-Path $env:USERPROFILE 'Documents\DS-backups\apk'),
  [switch]$OnlyAdmin,
  [switch]$OnlyCourier,
  [switch]$OnlyTaxi,
  [switch]$CustomerAab,
  [switch]$OnlyRestaurant,
  [switch]$OnlyCustomer,
  [switch]$TestInstall,
  # Several apps in one go: ask once in the calling window ($p = Read-Host -AsSecureString) and pass it on. Never a plain text.
  [securestring]$Password
)
$ErrorActionPreference = 'Stop'
if ($TestInstall) { $OnlyCustomer = $true }   # a test install is the customer app only
$gradleExtra = @(); if ($TestInstall) { $gradleExtra = @('-PdsTestInstall=1') }   # id com.dsdelivery.customer.test, name "DS Test": installs next to the Play app
$kind = if ($TestInstall) { 'test' } else { 'release' }
$root = Split-Path $PSScriptRoot
$ApiUrl = $ApiUrl.TrimEnd('/')
if ($ApiUrl -notmatch '^https://[a-z0-9.-]+(:\d+)?$') { throw 'ApiUrl must be https://host (no path, no trailing slash).' }
if ($VersionName -notmatch '^[0-9A-Za-z.+-]{1,30}$') { throw 'Bad VersionName.' }
if (-not (Test-Path $Keystore)) { throw "Keystore not found: $Keystore (run scripts\create-release-keystore.ps1)." }
if (-not $env:JAVA_HOME) { $env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr' }
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
if (-not (Test-Path (Join-Path $env:JAVA_HOME 'bin\java.exe'))) { throw 'No JDK found (set JAVA_HOME).' }

$s = if ($Password) { $Password } else { Read-Host -AsSecureString "Keystore password for $Alias" }
$b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
$env:DS_KEYSTORE_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b)
[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b)
$env:DS_KEYSTORE_FILE = (Resolve-Path $Keystore).Path
$env:DS_KEY_ALIAS = $Alias
$env:DS_KEY_PASSWORD = $env:DS_KEYSTORE_PASSWORD
$env:DS_API_BASE_URL = $ApiUrl
$gradle = Join-Path $root 'apps\customer-miniapp\android\gradlew.bat'
try {
  New-Item -ItemType Directory -Force $OutDir | Out-Null

  if ($CustomerAab) {
    Write-Host '== customer: web build (release mode) + Capacitor sync'
    Push-Location (Join-Path $root 'apps\customer-miniapp')
    try { npm run android:sync:release; if ($LASTEXITCODE -ne 0) { throw 'customer web build failed' } } finally { Pop-Location }
    Write-Host '== customer: signed release bundle (.aab) for Google Play'
    & $gradle -p (Join-Path $root 'apps\customer-miniapp\android') :app:bundleRelease "-PdsVersionCode=$VersionCode" "-PdsVersionName=$VersionName" --console=plain -q
    if ($LASTEXITCODE -ne 0) { throw 'customer bundle build failed' }
    $aab = Join-Path $root 'apps\customer-miniapp\android\app\build\outputs\bundle\release\app-release.aab'
    if (-not (Test-Path $aab)) { throw "Expected output missing (unsigned build?): $aab" }
    $dest = Join-Path $OutDir "ds-customer-release-$VersionName.aab"
    Copy-Item $aab $dest -Force
    $h = (Get-FileHash $dest -Algorithm SHA256).Hash
    "$h  ds-customer-release-$VersionName.aab" | Set-Content -Encoding ascii "$dest.sha256"
    Write-Host "OK  $dest`n    SHA-256 $h"
    return
  }

  if (-not $OnlyAdmin -and -not $OnlyRestaurant -and -not $OnlyCourier -and -not $OnlyTaxi) {
    Write-Host '== customer: web build (release mode) + Capacitor sync'
    Push-Location (Join-Path $root 'apps\customer-miniapp')
    try { npm run android:sync:release; if ($LASTEXITCODE -ne 0) { throw 'customer web build failed' } } finally { Pop-Location }
    Write-Host '== customer: signed release APK'
    & $gradle -p (Join-Path $root 'apps\customer-miniapp\android') :app:assembleRelease "-PdsVersionCode=$VersionCode" "-PdsVersionName=$VersionName" @gradleExtra --console=plain -q
    if ($LASTEXITCODE -ne 0) { throw 'customer APK build failed' }
  }

  if (-not $OnlyAdmin -and -not $OnlyCustomer -and -not $OnlyCourier -and -not $OnlyTaxi) {
    Write-Host '== restaurant: signed release APK'
    & $gradle -p (Join-Path $root 'apps\restaurant-android') :app:assembleRelease "-PdsApiBaseUrl=$ApiUrl/" "-PdsVersionCode=$VersionCode" "-PdsVersionName=$VersionName" --console=plain -q
    if ($LASTEXITCODE -ne 0) { throw 'restaurant APK build failed' }
  }

  if (-not $OnlyAdmin -and -not $OnlyRestaurant -and -not $OnlyCustomer -and -not $OnlyCourier) {
    Write-Host '== taxi operator: signed release APK'
    & $gradle -p (Join-Path $root 'apps\taxi-android') :app:assembleRelease "-PdsApiBaseUrl=$ApiUrl/" "-PdsVersionCode=$VersionCode" "-PdsVersionName=$VersionName" --console=plain -q
    if ($LASTEXITCODE -ne 0) { throw 'taxi APK build failed' }
  }

  if (-not $OnlyRestaurant -and -not $OnlyCustomer -and -not $OnlyCourier -and -not $OnlyTaxi) {
    Write-Host '== admin: map pages (bundled, so the maps open without a download)'
    Push-Location (Join-Path $root 'apps\customer-miniapp')
    try { npm run build:admin-map; if ($LASTEXITCODE -ne 0) { throw 'admin map pages build failed' } } finally { Pop-Location }
    Write-Host '== admin: signed release APK'
    & $gradle -p (Join-Path $root 'apps\admin-android') :app:assembleRelease "-PdsApiBaseUrl=$ApiUrl/" "-PdsVersionCode=$VersionCode" "-PdsVersionName=$VersionName" --console=plain -q
    if ($LASTEXITCODE -ne 0) { throw 'admin APK build failed' }
  }

  if (-not $OnlyAdmin -and -not $OnlyRestaurant -and -not $OnlyCustomer -and -not $OnlyTaxi) {
    Write-Host '== courier: route map page (bundled, so the route map opens without a download)'
    Push-Location (Join-Path $root 'apps\customer-miniapp')
    try { npm run build:courier-map; if ($LASTEXITCODE -ne 0) { throw 'courier map page build failed' } } finally { Pop-Location }
    Write-Host '== courier: signed release APK'
    & $gradle -p (Join-Path $root 'apps\courier-android') :app:assembleRelease "-PdsApiBaseUrl=$ApiUrl/" "-PdsVersionCode=$VersionCode" "-PdsVersionName=$VersionName" --console=plain -q
    if ($LASTEXITCODE -ne 0) { throw 'courier APK build failed' }
  }

  $pairs = @(
    @{ From = Join-Path $root 'apps\customer-miniapp\android\app\build\outputs\apk\release\app-release.apk'; To = "ds-customer-$kind-$VersionName.apk" },
    @{ From = Join-Path $root 'apps\restaurant-android\app\build\outputs\apk\release\app-release.apk'; To = "ds-restaurant-release-$VersionName.apk" },
    @{ From = Join-Path $root 'apps\taxi-android\app\build\outputs\apk\release\app-release.apk'; To = "ds-taxi-release-$VersionName.apk" },
    @{ From = Join-Path $root 'apps\admin-android\app\build\outputs\apk\release\app-release.apk'; To = "ds-admin-release-$VersionName.apk" },
    @{ From = Join-Path $root 'apps\courier-android\app\build\outputs\apk\release\app-release.apk'; To = "ds-courier-release-$VersionName.apk" }
  )
  if ($OnlyAdmin) { $pairs = @($pairs | Where-Object { $_.To -like 'ds-admin-*' }) }
  if ($OnlyTaxi) { $pairs = @($pairs | Where-Object { $_.To -like 'ds-taxi-*' }) }
  if ($OnlyCourier) { $pairs = @($pairs | Where-Object { $_.To -like 'ds-courier-*' }) }
  if ($OnlyRestaurant) { $pairs = @($pairs | Where-Object { $_.To -like 'ds-restaurant-*' }) }
  if ($OnlyCustomer) { $pairs = @($pairs | Where-Object { $_.To -like 'ds-customer-*' }) }
  foreach ($p in $pairs) {
    if (-not (Test-Path $p.From)) { throw "Expected output missing (unsigned build?): $($p.From)" }
    $dest = Join-Path $OutDir $p.To
    Copy-Item $p.From $dest -Force
    $h = (Get-FileHash $dest -Algorithm SHA256).Hash
    "$h  $($p.To)" | Set-Content -Encoding ascii "$dest.sha256"
    Write-Host "OK  $dest`n    SHA-256 $h"
  }
  Write-Host "`nVerify the signature with:  `"$env:ANDROID_HOME\build-tools\<version>\apksigner.bat`" verify --print-certs <apk>"
} finally {
  Remove-Item Env:DS_KEYSTORE_PASSWORD, Env:DS_KEY_PASSWORD, Env:DS_KEYSTORE_FILE, Env:DS_KEY_ALIAS, Env:DS_API_BASE_URL -ErrorAction SilentlyContinue
}
