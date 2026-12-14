# ext/ — точка интеграции кода расширения

В эту папку кладётся веб-слой расширения [x5-receipt-extension](https://github.com/fsatis/x5-receipt-extension).
Нативная оболочка (Kotlin) уже берёт на себя всё то, что в браузере делал Chrome:
origin, куки, фоновые задачи. Ниже — точный контракт, по которому ваш JS-код
запускается внутри приложения без переделки логики.

## Что даёт оболочка страницам из assets/www

| Было в расширении (MV3) | Стало в приложении |
| --- | --- |
| origin `chrome-extension://…` | origin `https://appassets.androidplatform.net` (WebViewAssetLoader) |
| service worker `background.js` | `SyncWorker` (WorkManager) → headless WebView со страницей `sync/sync.html` |
| `chrome.storage` / IndexedDB | тот же IndexedDB (общий для дашборда и синка — origin один) |
| куки сессии x5club.ru | общий `android.webkit.CookieManager`: логин в `LoginActivity` → куки видны и OkHttp, и fetch-шему |
| `chrome.alarms` (автообновление) | WorkManager: периодический воркер каждые 6 ч |
| CORS-запросы host_permissions | шим `window.fetch` → нативный `X5Fetch` (OkHttp), см. `../bridge.js` |
| попап «Обновить сейчас» | вкладка «Ещё» → кнопка «Обновить сейчас» (`X5App.syncNow()`) |

## Нативные объекты (инжектируются через addJavascriptInterface)

- `window.X5Fetch.request(payloadJson) → envelopeJson` — синхронный HTTP-мост.
  `payloadJson`: `{url, method, headers, body}`. Ответ:
  `{status, contentType, body}` или `{status: 0, error}` (сетевая ошибка —
  шим бросает `TypeError`, как настоящий fetch).
  **Разрешён только `https://x5club.ru/`** — любые другие домены отсекаются.
- `window.X5Sync` (только в headless-странице синка): `progress(done, total, label)`,
  `done(ok, message)`, `log(msg)`.
- `window.X5App` (только в дашборде): `hasSession()`, `openLogin()`, `syncNow()`,
  `getSyncState()`, `exportCsv(fileName, content)`, `eraseData()`, `toast(msg)`,
  `appVersion()`.

## Порядок подключения (сделано в этом дереве)

Веб-слой расширения уже скопирован и подключён — шаги ниже выполнены, не «сделай сам»:

```
assets/www/ext/
├── logic/            ← src/logic/ расширения (sync.js, normalize.js, store.js)
│   store.js: DB_NAME x5spend (общий origin с дашбордом), DB_VERSION 2
│   (receipts keyPath id · items autoIncrement index receipt · meta keyPath k)
├── vendor/           ← src/vendor/ расширения (turbo-stream.mjs)
└── dashboard/
    └── app-reader.js ← рендер «Чеки» (index.html → #recs) из IndexedDB x5spend:
                        receipts + items одним проходом, сортировка по дате,
                        разметка .rec/.item как у демо-строк (CSS/CSV из app.js работают),
                        пустой склад — демо-разметка остаётся заглушкой
```

`sync/sync-core.js` — ES-модуль (`<script type="module" src="sync-core.js">` в
`sync/sync.html`) вокруг настоящего драйвера из `ext/logic/sync.js`:

```js
import { sync, check, X5AuthError } from './ext/logic/sync.js';
// POST https://x5club.ru/lk/history.data · страницы/месяцы/turbo-stream decode
// мёртвая сессия: 202 + сырой текст с "redirect"/"/auth/" проверяется ДО decode
// 401/403 — куки отвергнуты · 429 — лимит частоты (пауза 2 мин)
// receipts + items (DELETE+insert) пишутся в IndexedDB origin appassets.androidplatform.net
```

`index.html` подключает `ext/dashboard/app-reader.js` (классический скрипт, после
`bridge.js`, до `app.js`); заголовок «Чеки» — `#recsCount`, reader обновляет его
счётчиком. `app.js` вызывает `window.X5Reader.render()` при загрузке и в
`window.__onResume`.

Нативный интерфейс тот же (`window.X5Sync.progress/done/log` headless-синк,
`window.X5Fetch` — мост только `https://x5club.ru/`); fetch-шим в `bridge.js`
отдаёт запросы `https://x5club.ru/*` в OkHttp с куками `CookieManager` — без CORS.

Данные лежат в IndexedDB на том же origin — дашборд читает их напрямую рендером
в `#recs`, а не заменой секций `#scr-*` (экраны остаются штатными).

## Проверка без Android Studio

`index.html` и `sync/sync.html` открываются в обычном браузере: без нативных
объектов включается демо-режим (`window.X5.native === false`, значок «ДЕМО»),
fetch-мост не активен. Так можно верстать экраны без сборки APK.
