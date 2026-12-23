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
  штора фильтров, тёмная тема по системе. Все экраны считают реальные данные из IndexedDB:
  analytics.js (порт src/dashboard расширения) строит KPI, график по месяцам, пончик
  категорий, точки, часы, индекс Ласпейреса, серии цен и наблюдения (аномалии).
- **Вход в X5 Клуб** — `LoginActivity`: WebView на x5club.ru, куки сессии оседают в общем
  `CookieManager` и переживают перезапуск.
- **Нативный fetch-мост** — шим `window.fetch` в `bridge.js` перехватывает запросы к
  `https://x5club.ru/*` и отдаёт их в `JsFetchBridge` → OkHttp с куками из CookieManager.
  Это решает CORS (страница из assets — другой origin) и даёт единый контроль исходящего
  трафика: белый список домена зашит в мост.
- **Фоновый синк** — `WorkManager`: периодический воркер раз в 6 часов + ручной запуск
  (кнопка «Обновить сейчас», expedited). Воркер поднимает `SyncEngine` — headless WebView
  на HandlerThread со страницей `sync/sync.html`. Прогресс и результат пишутся в
  `SyncState`, дашборд их опрашивает.
- **IndexedDB** как хранилище данных: origin общий у дашборда и страницы синка, данные
  переживают перезапуск. В `sync/sync-core.js` — настоящий драйвер синка из рабочего
  расширения (ext/logic/sync.js + store.js + normalize.js): POST /lk/history.data,
  месяцы/страницы, turbo-stream decode; мёртвая сессия (202+redirect/401/403/429)
  не гоняет месяцы впустую. Рендер «Чеков» — из IndexedDB (ext/dashboard/app-reader.js).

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
2. `sync/sync-core.js` уже обвязка над настоящим синком: `import { sync, check, X5AuthError }`
   из `ext/logic/sync.js` (код расширения), тот же fetch-шим (`bridge.js`) с куками из
   CookieManager, turbo-stream декодируется JS-кодом прямо в WebView.
   Данные пишутся в IndexedDB (тот же origin), рендер дашборда — из IDB.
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
- Глубина истории подключена: чипы 12/24/36/60 в «Ещё → Глубина истории» пишут window.__x5SyncMonths + localStorage 'x5-sync-months' (тот же origin у дашборда и headless-синка — headless-драйвер читает выбор; sync-core.js зовёт нативный X5Sync.setMonths, таймаут SyncEngine масштабируется: база 15 мин для 12 мес + 90 с за месяц сверх 12).
  перекрывает). Раз в 6 часов — потолок WorkManager для периодики; чаще — только ручной запуск.
- CSV-выгрузка собирает строки из IndexedDB с учётом активных фильтров и экранированием
  RFC 4180. Фильтры и поиск подключены: filters.js — единое состояние (период, тип чека
  «магазин/доставка», категория, поисковая строка), им подчинены «Чеки» и все аналитические
  экраны; категории в шторе генерируются из фактических данных, счётчик «Показать N чеков»
  живой. Бэкпорт логики синка из расширения: форма первой страницы isNewData=true,
  режим «вся история» (creationDate → назад до двух пустых месяцев), normalize с 23
  категориями, purchaseType и списанием баллов по строкам. Кнопка «Готово» в экране входа
  проверяет сессию живым запросом (202+redirect = не вошли), а не по факту любых кук.

## Структура

```
app/src/main/
├── java/ru/fsatis/x5app/
│   ├── App.kt                    # инициализация, периодический синк
│   ├── MainActivity.kt           # WebView-дашборд, мосты, CSV, «Назад»
│   ├── LoginActivity.kt         # вход на x5club.ru
│   ├── Web.kt                    # внутренние URL
│   ├── net/ApiClient.kt          # OkHttp + куки из CookieManager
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
    ├── sync/sync-core.js         # драйвер синка: ESM-обвязка над ext/logic/sync.js
    └── ext/README.md             # контракт подключения src/ расширения
```
