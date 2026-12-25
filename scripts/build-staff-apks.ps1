# Builds the admin, courier and restaurant APKs one after another; the keystore password is asked once and never written anywhere.
#   powershell -ExecutionPolicy Bypass -File scripts\build-staff-apks.ps1 -Admin 2.13.0:41 -Courier 1.3.0:7 -Restaurant 2.1.0:26      (versionName:versionCode; leave out an app to skip it)
param([string]$Admin, [string]$Courier, [string]$Restaurant, [string]$ApiUrl = 'https://api.sultonxoja.uz')
$ErrorActionPreference = 'Stop'
$jobs = @(@('OnlyAdmin', $Admin), @('OnlyCourier', $Courier), @('OnlyRestaurant', $Restaurant)) | Where-Object { $_[1] }
foreach ($j in $jobs) { if ($j[1] -notmatch '^[0-9A-Za-z.+-]{1,30}:\d{1,9}$') { throw "Bad version for $($j[0]): $($j[1])" } }
$pw = Read-Host -AsSecureString 'Keystore password'
foreach ($j in $jobs) {
  $name, $code = $j[1] -split ':'
  $flag = @{ $j[0] = $true }
  & (Join-Path $PSScriptRoot 'build-release-apks.ps1') -ApiUrl $ApiUrl -VersionCode ([int]$code) -VersionName $name -Password $pw @flag
}
Write-Host "`nHAMMASI TAYYOR"
