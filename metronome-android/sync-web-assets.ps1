# Copies ../web -> app/src/main/assets/www (no CDN fonts, strip ?v=).
# guide.md / about.md (+ .en) -> js/help-content.js (embedded for APK; fetch .md fails in WebView).
$ErrorActionPreference = "Stop"
$android = $PSScriptRoot
$proj = Split-Path $android -Parent
$web = Join-Path $proj "web"
$www = Join-Path $android "app\src\main\assets\www"
if (-not (Test-Path (Join-Path $web "index.html"))) {
  throw "web folder not found: $web"
}

function Read-Md([string]$path) {
  if (-not (Test-Path $path)) { throw "missing: $path" }
  return [System.IO.File]::ReadAllText($path)
}

$guide = Read-Md (Join-Path $web "guide.md")
$about = Read-Md (Join-Path $web "about.md")
$guideEn = Read-Md (Join-Path $web "guide.en.md")
$aboutEn = Read-Md (Join-Path $web "about.en.md")
$guideJson = ConvertTo-Json -InputObject ([string]$guide) -Compress
$aboutJson = ConvertTo-Json -InputObject ([string]$about) -Compress
$guideEnJson = ConvertTo-Json -InputObject ([string]$guideEn) -Compress
$aboutEnJson = ConvertTo-Json -InputObject ([string]$aboutEn) -Compress
$nl = [Environment]::NewLine
$helpJs = "/** Generated from guide.md / about.md (+ .en) - edit .md, then run sync-web-assets.ps1 */$nl"
$helpJs += "export const HELP_START_MD = $guideJson;$nl"
$helpJs += "export const HELP_ABOUT_MD = $aboutJson;$nl"
$helpJs += "export const HELP_START_MD_EN = $guideEnJson;$nl"
$helpJs += "export const HELP_ABOUT_MD_EN = $aboutEnJson;$nl"
[System.IO.File]::WriteAllText((Join-Path $web "js\help-content.js"), $helpJs, [System.Text.UTF8Encoding]::new($false))

New-Item -ItemType Directory -Force -Path (Join-Path $www "js") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $www "js\studio") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $www "data") | Out-Null
Copy-Item (Join-Path $web "styles.css") (Join-Path $www "styles.css") -Force
# Top-level js (exclude nested dirs handled below)
Get-ChildItem (Join-Path $web "js") -File | ForEach-Object {
  Copy-Item $_.FullName (Join-Path $www "js\$($_.Name)") -Force
}
if (Test-Path (Join-Path $web "js\studio")) {
  Copy-Item (Join-Path $web "js\studio\*") (Join-Path $www "js\studio") -Force -Recurse
}
# Drop legacy Pro module path if present
$legacyPro = Join-Path $www "js\pro"
if (Test-Path $legacyPro) {
  Remove-Item $legacyPro -Recurse -Force
}
if (Test-Path (Join-Path $web "data")) {
  Copy-Item (Join-Path $web "data\*") (Join-Path $www "data") -Force
}
# Voice samples: web/audio -> assets/www/audio (ru/en, webm/mp3/wav)
if (Test-Path (Join-Path $web "audio")) {
  New-Item -ItemType Directory -Force -Path (Join-Path $www "audio") | Out-Null
  Copy-Item (Join-Path $web "audio\*") (Join-Path $www "audio") -Force -Recurse
}
foreach ($name in @("favicon.svg", "favicon.png", "favicon.ico", "apple-touch-icon.png")) {
  $src = Join-Path $web $name
  if (Test-Path $src) {
    Copy-Item $src (Join-Path $www $name) -Force
  }
}
$html = [System.IO.File]::ReadAllText((Join-Path $web "index.html"))
$html = $html -replace '(?s)\s*<link rel="preconnect"[^>]*>', ''
$html = $html -replace '(?s)\s*<link href="https://fonts\.googleapis\.com[^>]*>', ''
$html = $html -replace 'href="styles\.css\?v=[^"]+"', 'href="styles.css"'
$html = $html -replace 'src="js/app\.js\?v=[^"]+"', 'src="js/app.js"'
[System.IO.File]::WriteAllText((Join-Path $www "index.html"), $html, [System.Text.UTF8Encoding]::new($false))
$css = [System.IO.File]::ReadAllText((Join-Path $www "styles.css"))
$css = $css -replace '"Outfit", sans-serif', 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
$css = $css -replace '"Instrument Serif", Georgia, serif', 'Georgia, "Times New Roman", serif'
[System.IO.File]::WriteAllText((Join-Path $www "styles.css"), $css, [System.Text.UTF8Encoding]::new($false))
Write-Host "OK -> $www (help embedded in js/help-content.js)"
