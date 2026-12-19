# apps/mobile — приложение Cryven (поток B)

Expo / React Native на TypeScript: iOS, Android и веб из одного кода. ТЗ — `docs/TZ-B-app.md`.

Сейчас здесь **B0.1** — проверка связки Skia + Reanimated + жестов: экран с 30 движущимися точками,
сдвигом и масштабом поля и счётчиком кадров (кадров/с и самый долгий кадр за полсекунды).

## Версии (Expo SDK 58)

| Пакет | Версия | Зачем |
|---|---|---|
| `expo` | 58.1.4 | платформа, сборка |
| `react`, `react-dom` | 19.3.0 | ровно та версия, под которую собран рендерер React Native 0.88 (иначе ошибка «Incompatible React versions»); поэтому и `apps/playground` на 19.3.0 — в монорепозитории одна копия React |
| `react-native` | 0.88.2 | |
| `react-native-web`, `@expo/metro-runtime` | 0.21.4, 58.0.19 | веб-сборка |
| `@shopify/react-native-skia` | 2.14.0 | рисование схемы и пакетов (в вебе — CanvasKit/WebAssembly) |
| `react-native-reanimated`, `react-native-worklets` | 4.7.1, 0.13.3 | анимация на UI-потоке |
| `react-native-gesture-handler` | 3.3.0 | жесты (API v3: `usePanGesture`, `usePinchGesture`) |
| `react-native-safe-area-context`, `expo-status-bar` | 5.11.1, 58.0.6 | отступы под вырез и строку состояния |
| `expo-updates` | 58.0.24 | обновления по воздуху (EAS Update) |
| `@types/react` (dev) | 19.3.4 | |

Версии взяты из `bundledNativeModules.json` пакета `expo@58.1.4` — с ними работает Expo Go.

## Команды

```bash
npm install                          # в корне репозитория
npm start -w @cryven/mobile          # Metro: QR-код для Expo Go на телефоне
npm run export:web -w @cryven/mobile # веб-сборка в apps/mobile/dist
npm test -w @cryven/mobile           # тесты логики (vitest)
npm run typecheck -w @cryven/mobile
```

## Проверка на Android (критерий B0.1: 60 кадров/с)

1. Установить **Expo Go** из Google Play.
2. На компьютере в той же Wi-Fi сети: клонировать репозиторий, `npm install`, `npm start -w @cryven/mobile`.
3. Отсканировать QR-код в Expo Go. Вверху экрана — «N кадров/с · худший кадр M мс»: на среднем Android
   должно быть 60 и не больше ~20 мс, в том числе пока двигаешь и масштабируешь поле.

## Сборки и обновления по воздуху (EAS)

Проект привязан к EAS: в `app.json` — `owner`, `extra.eas.projectId` и `updates.url` (сервер обновлений Expo).
Эти значения не секретные. EAS CLI не входит в зависимости — запускать `npx eas-cli@28.5.0 …` из `apps/mobile`;
для команд нужен вход в аккаунт-владелец (`eas login` или токен в `EXPO_TOKEN`).

| Профиль (`eas.json`) | Для чего | Канал обновлений |
|---|---|---|
| `preview` | установка на свои устройства без магазинов: Android — APK по ссылке, iPhone — ad hoc (UDID устройства должен быть зарегистрирован) | `preview` |
| `production` | App Store и Google Play | `production` |

- Обновления: `npx eas-cli@28.5.0 update --channel preview --message "…"` — новый JS и картинки приходят в уже
  установленное приложение при следующем запуске.
- По воздуху **нельзя**: новые нативные модули и разрешения, переход на новый Expo SDK — нужна новая сборка.
  `runtimeVersion` считается по отпечатку нативной части (`policy: fingerprint`): обновление попадает только в
  сборки с той же нативной частью, несовместимое просто не установится.
- iPhone: любая сборка для устройства требует платного Apple Developer Program (подпись). Собирает облако Expo,
  Mac не нужен. Вход в Apple при первой сборке делает владелец аккаунта сам.
- Ключи (токен Expo, данные Apple) — не в репозитории. Токен для сервера — в переменной `EXPO_TOKEN`.

## Устройство

- `index.ts` — вход для iOS/Android; `index.web.ts` — для веба (сначала загружает CanvasKit для Skia).
- `src/App.tsx` — корень: обработчик жестов, безопасные отступы, тема.
- `src/demo/` — экран B0.1; вся логика (траектории, счётчик кадров) — в `motion.ts`: чистые функции с
  `"worklet"`, они работают и в UI-потоке, и в тестах.
- `src/i18n/` — тексты интерфейса: только ключи, никаких строк в компонентах.
- `src/theme.ts` — цвета светлой и тёмной темы.
- `assets/` — иконки (из логотипа Cryven): `icon.png` — iOS и favicon, знак ≈ 60 % высоты;
  `adaptive-icon.png` — передний слой Android, знак внутри безопасного круга, фон `#020112`.
  Замена — PNG 1024×1024 без прозрачности; проверяет `src/app-config.test.ts`. Иконка — нативная часть:
  по воздуху не обновляется, нужна новая сборка.

Логика сети, разбор пакетов и тренажёры — только из пакетов потока A (`@cryven/netsim`, `@cryven/trainers`).
