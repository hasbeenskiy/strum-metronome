@echo off
setlocal DisableDelayedExpansion
set "LOG=%~dp0overlay-log.txt"
echo ---- %date% %time% > "%LOG%"

if "%~1"=="" (
    echo Перетащите файл *-color_время.mp4 на этот скрипт.
    echo Не запускайте его двойным щелчком.
    echo Перетащите color-файл на скрипт.>> "%LOG%"
    pause
    exit /b 1
)

set "COLOR_FILE=%~1"
set "BASE_NAME=%~n1"
set "DIR=%~dp1"
echo Цвет: %COLOR_FILE%
echo Цвет: %COLOR_FILE%>> "%LOG%"

rem Телефон пишет: Название-color_время.mp4 и Название-alpha_другоевремя.mp4
set "TMP=%BASE_NAME:-color_=#%"
for /f "tokens=1,2 delims=#" %%A in ("%TMP%") do (
    set "TITLE=%%A"
    set "COLOR_TS=%%B"
)
if not defined COLOR_TS (
    echo [Ошибка] Это не файл цвета. Нужен файл вида Название-color_время.mp4
    echo [Ошибка] это не файл цвета>> "%LOG%"
    pause
    exit /b 1
)

set "ALPHA_FILE="
for /f "delims=" %%F in ('dir /b "%DIR%%TITLE%-alpha_*.mp4" 2^>nul') do set "ALPHA_FILE=%DIR%%%F"
if not defined ALPHA_FILE (
    echo [Ошибка] В папке с цветным роликом нет маски %TITLE%-alpha_время.mp4
    echo [Ошибка] нет маски>> "%LOG%"
    pause
    exit /b 1
)

echo Маска: %ALPHA_FILE%
echo Маска: %ALPHA_FILE%>> "%LOG%"

rem Если Название-overlay.mov уже есть — пишем -2, -3, ... чтобы не затереть старый
set "OUT_BASE=%DIR%%TITLE%-overlay"
set "OUT_FILE=%OUT_BASE%.mov"
if not exist "%OUT_FILE%" goto :out_ready
set "OUT_N=2"
:out_try
set "OUT_FILE=%OUT_BASE%-%OUT_N%.mov"
if not exist "%OUT_FILE%" goto :out_ready
set /a OUT_N+=1
if %OUT_N% GTR 999 (
    echo [Ошибка] Слишком много файлов %TITLE%-overlay*.mov в папке.
    echo [Ошибка] слишком много overlay>> "%LOG%"
    pause
    exit /b 1
)
goto :out_try
:out_ready

rem Приоритет: рядом с bat → рядом с видео → PATH → автоскачивание
set "FFMPEG="
if exist "%~dp0ffmpeg.exe" (
    set "FFMPEG=%~dp0ffmpeg.exe"
) else if exist "%DIR%ffmpeg.exe" (
    set "FFMPEG=%DIR%ffmpeg.exe"
) else (
    where ffmpeg >nul 2>&1 && set "FFMPEG=ffmpeg"
)
if not defined FFMPEG call :download_ffmpeg
if not defined FFMPEG if exist "%~dp0ffmpeg.exe" set "FFMPEG=%~dp0ffmpeg.exe"
if not defined FFMPEG (
    echo.
    echo [Ошибка] FFmpeg недоступен. Подробности в overlay-log.txt рядом со скриптом.
    pause
    exit /b 1
)
echo FFmpeg: %FFMPEG%>> "%LOG%"
echo Выход: %OUT_FILE%>> "%LOG%"

echo.
echo Сборка ProRes. Окно не закрывайте, файл будет крупным.
echo Выход: %OUT_FILE%
"%FFMPEG%" -y -i "%COLOR_FILE%" -i "%ALPHA_FILE%" -filter_complex "[0:v]format=rgba[c];[1:v]format=gray[a];[c][a]alphamerge,unpremultiply=inplace=1" -c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le -c:a pcm_s16le "%OUT_FILE%"
echo ffmpeg_errorlevel %errorlevel%>> "%LOG%"
if errorlevel 1 (
    echo.
    echo [Ошибка] Сборка оборвалась. Подробности в overlay-log.txt рядом со скриптом.
    pause
    exit /b 1
)

echo.
echo [Готово] %OUT_FILE%
echo [Готово] %OUT_FILE%>> "%LOG%"
pause
exit /b 0

rem ---------------------------------------------------------------------------
:download_ffmpeg
echo.
echo Скачиваю актуальную сборку FFmpeg Essentials...
echo Нужен интернет. Архив с gyan.dev, проверка SHA-256.
echo Скачиваю FFmpeg essentials zip>> "%LOG%"

set "TEMP_DIR="
set "TRY=0"
:reserve_temp
set /a TRY+=1
if %TRY% GTR 30 (
    echo [Ошибка] Не удалось зарезервировать временную папку рядом со скриптом.
    echo [Ошибка] temp mkdir retry limit>> "%LOG%"
    exit /b 1
)
set "TOKEN=%RANDOM%_%RANDOM%_%RANDOM%"
set "TEMP_DIR=%~dp0temp_ff_%TOKEN%"
mkdir "%TEMP_DIR%" 2>nul
if not errorlevel 1 goto :temp_ready
if exist "%TEMP_DIR%" goto :reserve_temp
echo [Ошибка] Нет прав на создание временной папки рядом со скриптом.
echo [Ошибка] temp mkdir failed^(no write access?^)>> "%LOG%"
exit /b 1
:temp_ready

rem Пути только через env: не вшивать %~dp0 в текст PowerShell-команды.
set "FF_TEMP_DIR=%TEMP_DIR%"
set "FF_DEST=%~dp0ffmpeg.exe"
powershell -NoProfile -ExecutionPolicy Bypass -Command "& { $ErrorActionPreference='Stop'; [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; $TempDir=$env:FF_TEMP_DIR; $DestFf=$env:FF_DEST; $zipUrl='https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'; $shaUrl='https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip.sha256'; $zipPath=Join-Path $TempDir 'ffmpeg-release-essentials.zip'; $shaPath=Join-Path $TempDir 'ffmpeg-release-essentials.zip.sha256'; $code=1; try { Invoke-WebRequest -Uri $zipUrl -OutFile $zipPath -UseBasicParsing -ErrorAction Stop; Invoke-WebRequest -Uri $shaUrl -OutFile $shaPath -UseBasicParsing -ErrorAction Stop; $expected=((Get-Content -LiteralPath $shaPath -Raw).Trim() -split '\s+')[0].ToLowerInvariant(); if ($expected -notmatch '^[0-9a-f]{64}$') { throw ('Invalid SHA-256 file content: ' + $expected) }; $actual=(Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant(); if ($expected -ne $actual) { throw ('SHA-256 mismatch: expected ' + $expected + ' got ' + $actual) }; Expand-Archive -LiteralPath $zipPath -DestinationPath $TempDir -Force; $found=@(Get-ChildItem -LiteralPath $TempDir -Filter 'ffmpeg.exe' -Recurse -File); if ($found.Count -ne 1) { throw ('Expected exactly one ffmpeg.exe, found ' + $found.Count) }; $src=$found[0].FullName; try { [System.IO.File]::Move($src, $DestFf) } catch { if (-not (Test-Path -LiteralPath $DestFf)) { throw } }; if (-not (Test-Path -LiteralPath $DestFf)) { throw 'ffmpeg.exe missing after install' }; $code=0 } catch { [Console]::Error.WriteLine($_.Exception.Message); $code=1 } finally { if ($TempDir -and (Test-Path -LiteralPath $TempDir)) { Remove-Item -LiteralPath $TempDir -Recurse -Force -ErrorAction SilentlyContinue } }; exit $code }"
rem Сохранить код PS до любых set/rd — они затирают ERRORLEVEL
set "PS_ERR=%errorlevel%"
set "FF_TEMP_DIR="
set "FF_DEST="
rem На случай, если finally не успел / папка осталась
rd /s /q "%TEMP_DIR%" 2>nul

rem PowerShell не задаёт переменные BAT: FFMPEG выставляем только здесь.
if exist "%~dp0ffmpeg.exe" (
    set "FFMPEG=%~dp0ffmpeg.exe"
    echo FFmpeg установлен: %~dp0ffmpeg.exe>> "%LOG%"
    exit /b 0
)
if not "%PS_ERR%"=="0" (
    echo [Ошибка] Не удалось скачать или проверить FFmpeg. Нужен интернет; Windows 10+.
    echo [Ошибка] download/verify failed errorlevel %PS_ERR%>> "%LOG%"
) else (
    echo [Ошибка] После установки файл ffmpeg.exe рядом со скриптом не найден.
    echo [Ошибка] ffmpeg.exe missing after install>> "%LOG%"
)
exit /b 1
