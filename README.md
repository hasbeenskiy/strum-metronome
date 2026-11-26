# Умный Блокнот-Метроном

Офлайн-метроном с разбором боя и подбором аккордов. Веб-интерфейс (`web/`) и Android-обёртка (`metronome-android/`).

**Лицензия:** [GNU AGPL v3](LICENSE)  
**Репозиторий:** https://github.com/hasbeenskiy/strum-metronome

> Ключ подписи никогда не коммитится. `keystore.properties` и `*.jks` в `.gitignore`. Потеря ключа = невозможность обновить приложение в сторе.

---

## Что в репозитории

| Папка / файл | Что это |
|---|---|
| `web/` | Интерфейс: HTML, CSS, JS, данные аккордов |
| `metronome-android/` | Android-проект (Gradle, Java, ресурсы) |
| `bats/` | Скрипт сборки ProRes-overlay (FFmpeg скачивается сам) |
| `КАК_СОБРАТЬ_APK_WINDOWS.txt` | Сборка релизного APK на Windows |
| `LICENSE` | GNU Affero General Public License v3.0 |

Всё остальное (архивы, wav, локальные гайды, утилиты) в git не входит.

---

## Веб (браузер)

```powershell
python -m http.server 5173 --directory web
```

Открыть http://127.0.0.1:5173/

### GitHub Pages

В настройках репозитория: **Pages → Deploy from a branch → Folder `/web`**.  
Все пути к ассетам относительные — приложение работает и в корне Pages, и в подпапке.

---

## Сборка APK

Полная инструкция: **[КАК_СОБРАТЬ_APK_WINDOWS.txt](КАК_СОБРАТЬ_APK_WINDOWS.txt)**.

Коротко:

```powershell
.\metronome-android\sync-web-assets.ps1
Set-Location metronome-android
.\gradlew.bat assembleRelease
```

**Требования:** JDK 17 (`JAVA_HOME`), Android SDK, `local.properties` с `sdk.dir`.

---

## Overlay после экспорта видео (Windows)

Перетащите файл `*-color_*.mp4` на `bats\make-overlay.bat`.  
Если `ffmpeg.exe` нет рядом и не в PATH — скрипт скачает сборку с gyan.dev.

---

## Первый запуск на новой машине

1. JDK 17 + `JAVA_HOME`
2. Android SDK
3. `metronome-android\local.properties` → `sdk.dir=...`
4. Ключ подписи — см. гайд по сборке APK
