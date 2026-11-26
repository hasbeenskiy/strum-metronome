#!/bin/bash

if [ -z "$1" ]; then
    echo "Перетащите файл *-color_время.mp4 на этот скрипт!"
    exit 1
fi

COLOR_FILE="$1"
DIR="$(dirname "$COLOR_FILE")"
BASE="$(basename "$COLOR_FILE" .mp4)"

if [[ ! "$BASE" =~ ^(.+)-color_([0-9]+)$ ]]; then
    echo "[Ошибка] Это не файл цвета. Нужен файл вида Название-color_время.mp4"
    read -p "Нажмите Enter для выхода..."
    exit 1
fi

TITLE="${BASH_REMATCH[1]}"
COLOR_TS="${BASH_REMATCH[2]}"

ALPHA_FILE=""
BEST_DIFF=""
shopt -s nullglob
for f in "$DIR/${TITLE}-alpha_"*.mp4; do
    name="$(basename "$f" .mp4)"
    ts="${name##*_}"
    diff=$(( ts > COLOR_TS ? ts - COLOR_TS : COLOR_TS - ts ))
    if [ -z "$BEST_DIFF" ] || [ "$diff" -lt "$BEST_DIFF" ]; then
        BEST_DIFF="$diff"
        ALPHA_FILE="$f"
    fi
done

if [ -z "$ALPHA_FILE" ]; then
    echo "[Ошибка] Рядом нет маски ${TITLE}-alpha_время.mp4"
    read -p "Нажмите Enter для выхода..."
    exit 1
fi

# Если Название-overlay.mov уже есть — пишем -2, -3, ... чтобы не затереть старый
OUT_BASE="$DIR/${TITLE}-overlay"
OUT_FILE="${OUT_BASE}.mov"
if [ -e "$OUT_FILE" ]; then
    n=2
    while [ -e "${OUT_BASE}-${n}.mov" ]; do
        n=$((n + 1))
        if [ "$n" -gt 999 ]; then
            echo "[Ошибка] Слишком много файлов ${TITLE}-overlay*.mov в папке."
            read -p "Нажмите Enter для выхода..."
            exit 1
        fi
    done
    OUT_FILE="${OUT_BASE}-${n}.mov"
fi

FFMPEG="ffmpeg"
if [ -x "$(dirname "$0")/ffmpeg" ]; then
    FFMPEG="$(dirname "$0")/ffmpeg"
fi

if [ "$FFMPEG" = "ffmpeg" ]; then
    if ! command -v ffmpeg >/dev/null 2>&1; then
        echo "[Ошибка] FFmpeg не найден."
        echo "Установите FFmpeg или положите исполняемый файл ffmpeg рядом со скриптом."
        read -p "Нажмите Enter для выхода..."
        exit 1
    fi
elif [ ! -x "$FFMPEG" ]; then
    echo "[Ошибка] FFmpeg не найден."
    echo "Установите FFmpeg или положите исполняемый файл ffmpeg рядом со скриптом."
    read -p "Нажмите Enter для выхода..."
    exit 1
fi

echo "Цвет:  $COLOR_FILE"
echo "Маска: $ALPHA_FILE"
echo "Выход: $OUT_FILE"
"$FFMPEG" -y -i "$COLOR_FILE" -i "$ALPHA_FILE" -filter_complex "[0:v]format=rgba[c];[1:v]format=gray[a];[c][a]alphamerge,unpremultiply=inplace=1" -c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le -c:a pcm_s16le "$OUT_FILE"

if [ $? -eq 0 ]; then
    echo "[Готово] $OUT_FILE"
else
    echo "[Ошибка] Сборка оборвалась."
    read -p "Нажмите Enter для выхода..."
    exit 1
fi
