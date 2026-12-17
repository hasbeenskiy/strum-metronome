@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul

set "LOG=%~dp0overlay-log.txt"
> "%LOG%" echo ---- %date% %time%

if "%~1"=="" (
    echo Перетащите файл *-color_время.mp4 на этот скрипт.
    echo Не запускайте его двойным щелчком.
    >> "%LOG%" echo Ошибка: скрипт запущен без входного файла.
    pause
    exit /b 1
)

set "COLOR_FILE=%~1"
set "BASE_NAME=%~n1"
set "DIR=%~dp1"

echo Цвет: "%COLOR_FILE%"
>> "%LOG%" echo Цвет: "%COLOR_FILE%"

rem Телефон пишет: Название-color_время.mp4 и Название-alpha_другоевремя.mp4
set "TMP=%BASE_NAME:-color_=#%"
for /f "tokens=1,2 delims=#" %%A in ("%TMP%") do (
    set "TITLE=%%A"
    set "COLOR_TS=%%B"
)

if not defined COLOR_TS (
    echo [Ошибка] Имя файла должно содержать -color_
    >> "%LOG%" echo Ошибка: имя файла не содержит -color_.
    pause
    exit /b 1
)

set "ALPHA_FILE="
for /f "delims=" %%F in ('dir /b "%DIR%%TITLE%-alpha_*.mp4" 2^>nul') do set "ALPHA_FILE=%DIR%%%F"

if not defined ALPHA_FILE (
    echo [Ошибка] Не найдена маска "%TITLE%-alpha_*.mp4"
    >> "%LOG%" echo Ошибка: файл маски не найден.
    pause
    exit /b 1
)

echo Маска: "%ALPHA_FILE%"
>> "%LOG%" echo Маска: "%ALPHA_FILE%"

rem Не перезаписываем уже существующий результат
set "OUT_BASE=%DIR%%TITLE%-overlay"
set "OUT_FILE=%OUT_BASE%.mov"
set "OUT_N=2"

:out_loop
if not exist "%OUT_FILE%" goto :out_ready
set "OUT_FILE=%OUT_BASE%-%OUT_N%.mov"
set /a OUT_N+=1
if %OUT_N% GTR 1001 (
    echo [Ошибка] Слишком много файлов overlay в этой папке.
    >> "%LOG%" echo Ошибка: превышен лимит имён выходных файлов.
    pause
    exit /b 1
)
goto :out_loop

:out_ready
echo Выход: "%OUT_FILE%"
>> "%LOG%" echo Выход: "%OUT_FILE%"

rem Ищем FFmpeg: рядом со скриптом, рядом с видео, затем в PATH
set "FFMPEG="
if exist "%~dp0ffmpeg.exe" set "FFMPEG=%~dp0ffmpeg.exe"

if not defined FFMPEG (
    if exist "%DIR%ffmpeg.exe" set "FFMPEG=%DIR%ffmpeg.exe"
)

if not defined FFMPEG (
    where ffmpeg >nul 2>&1
    if not errorlevel 1 set "FFMPEG=ffmpeg"
)

if not defined FFMPEG (
    echo.
    echo [Ошибка] Файл ffmpeg.exe не найден.
    echo Положите ffmpeg.exe рядом со скриптом или видео либо добавьте FFmpeg в PATH.
    >> "%LOG%" echo Ошибка: ffmpeg.exe не найден.
    pause
    exit /b 1
)

echo FFmpeg: "%FFMPEG%"
>> "%LOG%" echo FFmpeg: "%FFMPEG%"

echo.
echo Сборка ProRes. Не закрывайте это окно.
echo Выход: "%OUT_FILE%"
echo.

"%FFMPEG%" -y -i "%COLOR_FILE%" -i "%ALPHA_FILE%" -filter_complex "[0:v]format=rgba[c];[1:v]format=gray[a];[c][a]alphamerge,unpremultiply=inplace=1" -c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le -c:a pcm_s16le "%OUT_FILE%"

set "FFMPEG_RC=%ERRORLEVEL%"
>> "%LOG%" echo ffmpeg_errorlevel %FFMPEG_RC%

if not "%FFMPEG_RC%"=="0" (
    echo.
    echo [Ошибка] Сборка завершилась с ошибкой. Код: %FFMPEG_RC%
    echo Подробности смотрите в сообщении FFmpeg выше.
    >> "%LOG%" echo Ошибка: сборка FFmpeg завершилась неуспешно.
    pause
    exit /b 1
)

echo.
echo [Готово] "%OUT_FILE%"
>> "%LOG%" echo Готово: "%OUT_FILE%"
pause
exit /b 0
