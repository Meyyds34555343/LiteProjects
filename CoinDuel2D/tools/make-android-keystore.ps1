<#
.SYNOPSIS
  Generate the Google Play upload keystore (coinduel-upload.jks) outside the git repo
  and print SHA-1 / SHA-256 fingerprints for Play App Signing.
#>
param(
    [string]$OutPath = "$env:USERPROFILE\Documents\CoinDuel-Release\coinduel-upload.jks",
    [string]$Alias = "coinduel"
)

$keytool = Get-Command keytool -ErrorAction SilentlyContinue
if (-not $keytool) {
    Write-Error "keytool not found in PATH. Install Eclipse Temurin JDK 17 (with JAVA_HOME enabled) or Android Studio first."
    exit 1
}

$dir = Split-Path -Parent $OutPath
New-Item -ItemType Directory -Force $dir | Out-Null

if (Test-Path $OutPath) {
    Write-Warning "Keystore already exists at $OutPath (skipping generation so we never overwrite your signing key)."
} else {
    Write-Host "Generating RSA 2048 upload keystore at: $OutPath" -ForegroundColor Cyan
    & keytool -genkeypair -v `
        -keystore "$OutPath" `
        -alias "$Alias" `
        -keyalg RSA `
        -keysize 2048 `
        -validity 10000 `
        -dname "CN=Shadow Candle Studio, OU=Games, O=Shadow Candle Studio, L=Hong Kong, S=HK, C=HK"
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host "`nFingerprint summary (save in your password manager):" -ForegroundColor Green
& keytool -list -v -keystore "$OutPath" -alias "$Alias" | Select-String -Pattern "Alias name|Valid from|SHA1:|SHA256:"
