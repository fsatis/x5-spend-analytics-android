# X5 Spend Analytics — Android (WebView-обёртка)

Android-версия расширения [x5-receipt-extension](https://github.com/fsatis/x5-receipt-extension)
(аналитика покупок X5 Клуб: Пятёрочка, Перекрёсток). Стратегия порта — **вариант «максимум
переиспользования»**: нативная оболочка на Kotlin, весь веб-слой расширения (vanilla JS)
работает внутри WebView почти без изменений.

![Архитектура](docs/architecture.png)

## Что уже работает в этом каркасе

- **Дашборд** — `MainActivity` + WebView через `WebViewAssetLoader` (origin
  `https://appassets.androidplatform.net/assets/www/`). UI — мобильный макет на дизайн-токенах
  расширения: 5 вкладок (Обзор / Расходы / Цены / Чеки / Ещё), под-экран «Наблюдения»,
  штора фильтров, тёмная тема по системе. Цифры на экранах пока демонстрационные.
- **Вход в X5 Клуб** — `LoginActivity`: WebView на x5club.ru, куки сессии оседают в общем
  `CookieManager` и переживают перезапуск. Вход устроен как SSO: кнопка «Войти» ведёт на
  Keycloak `id.x5.ru` (realm `ssox5id`), поэтому в WebView разрешена навигация по доменам
  первой стороны X5 (`x5club.ru`, `*.x5.ru`) и включены сторонние куки (silent-авторизация
  через `auth/silent` грузит `id.x5.ru` в скрытых iframe). Сессия считается активной
  только после явного «Готово» (см. `net/SessionStore.kt`): сам факт куков — не признак
  входа, сайт ставит куки аналитики уже на первый заход. Если синк ловит 401/403 —
  флаг сбрасывается, дашборд снова показывает баннер «войдите».
- **Демо-режим** — без входа цифры на экранах примерные: на «Обзоре» висит баннер
  «Демо-режим → Войти», пилюля синка показывает «демо-данные · нужен вход». После входа
  баннер исчезает, на вкладке «Ещё» появляется «Выйти из аккаунта».
- **Нативный fetch-мост** — шим `window.fetch` в `bridge.js` перехватывает запросы к
  `https://x5club.ru/*` и отдаёт их в `JsFetchBridge` → OkHttp с куками из CookieManager.
  Это решает CORS (страница из assets — другой origin) и даёт единый контроль исходящего
  трафика: белый список домена зашит в мост.
- **Фоновый синк** — `WorkManager`: периодический воркер раз в 6 часов + ручной запуск
  (кнопка «Обновить сейчас», expedited). Воркер поднимает `SyncEngine` — headless WebView
  со страницей `sync/sync.html` (строго на главном потоке: WebView нельзя создавать
  вне UI-потока — иначе IllegalStateException). Прогресс и результат пишутся в
  `SyncState`, дашборд их опрашивает.
- **IndexedDB** как хранилище данных: origin общий у дашборда и страницы синка, данные
  переживают перезапуск. В `sync/sync-core.js` сейчас демо-драйвер, который проверяет
  мост, куки и запись в IDB.

## Сборка

Требуется Android Studio (Koala+) или JDK 17+:

```bash
# CLI
./gradlew assembleDebug
# APK появится в app/build/outputs/apk/debug/app-debug.apk
adb install app/build/outputs/apk/debug/app-debug.apk
```

Минимум: Android 8.0 (API 26), цель — API 35. Зависимости: androidx.webkit, work-runtime,
OkHttp — всё стандартное, подписывать в сторы не нужно (APK для себя).

## Подключение кода расширения

Подробный контракт — `app/src/main/assets/www/ext/README.md`. Коротко:

1. Скопировать `src/logic/`, `src/vendor/`, `src/dashboard/` из репозитория расширения
   в `app/src/main/assets/www/ext/`.
2. В `sync/sync-core.js` заменить демо-драйвер на вызов вашего синка: код синка зовёт
   обычный `fetch('https://x5club.ru/…')` — шим сам отправит запрос в OkHttp с куками.
   turbo-stream декодируется вашим JS-кодом прямо в WebView.
3. Данные писать в IndexedDB (тот же origin), рендер дашборда — из IDB вместо
   демонстрационных цифр.

Соответствие MV3 → Android:

| В расширении | Здесь |
| --- | --- |
| service worker `background.js` | `SyncWorker` + headless WebView (`SyncEngine`) |
| `chrome.alarms` | WorkManager, периодика 6 ч |
| `chrome.storage` / IndexedDB | IndexedDB (origin appassets…) |
| host_permissions для x5club.ru | белый список в `JsFetchBridge` |
| попап «Обновить» | вкладка «Ещё» → «Обновить сейчас» |
| options-страница | вкладка «Ещё» (глубина истории и т.п.) |

## Ограничения (честно)

- **Headless WebView в фоне** — самый рискованный узел схемы: на части прошивок WebView
  вне UI-потока работает не идеально. Fallback уже заложен: при сбое синк отложится и
  запустится при следующем открытии приложения / по кнопке.
- Раз в 6 часов — потолок WorkManager для периодики; чаще — только ручной запуск.
- Демо-драйвер синка делает единственный GET к корню x5club.ru: реальный разбор API
  подключается в `sync-core.js` (см. контракт).
- CSV-выгрузка пока собирает демо-строку; фильтры и поиск на экране «Чеки» — UI без логики.

## Структура

```
app/src/main/
├── java/ru/fsatis/x5app/
│   ├── App.kt                    # инициализация, периодический синк
│   ├── MainActivity.kt           # WebView-дашборд, мосты, CSV, «Назад»
│   ├── LoginActivity.kt         # вход на x5club.ru
│   ├── Web.kt                    # внутренние URL
│   ├── net/ApiClient.kt          # OkHttp + куки из CookieManager
│   ├── net/SessionStore.kt       # честный флаг входа (куки ≠ сессия)
│   ├── bridge/JsFetchBridge.kt   # window.fetch → OkHttp
│   ├── bridge/JsAppBridge.kt     # X5App: синк, вход, CSV, стирание
│   └── sync/SyncEngine.kt        # headless WebView синка
│       SyncWorker.kt             # WorkManager (периодика + expedited)
│       SyncScheduler.kt          # расписание
│       SyncState.kt              # статус синка для UI
└── assets/www/
    ├── index.html                # дашборд (мобильный макет, 5 вкладок)
    ├── app.js                    # навигация, штора, кнопки
    ├── bridge.js                 # fetch-шим + X5.*
    ├── sync/sync.html            # страница headless-синка
    ├── sync/sync-core.js         # драйвер синка (сейчас демо) — точка интеграции
    └── ext/README.md             # контракт подключения src/ расширения
```
