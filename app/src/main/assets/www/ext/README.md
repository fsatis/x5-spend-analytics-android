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

## Порядок подключения

1. Скопируйте из репозитория расширения:

```
assets/www/ext/
├── logic/            ← src/logic/ (sync.js, normalize.js, store.js, …)
├── vendor/           ← src/vendor/ (turbo-stream.mjs)
└── dashboard/        ← src/dashboard/ (если хотите показывать десктопный дашборд)
```

2. В `sync/sync-core.js` замените `runDemoSync()` на драйвер вокруг вашей логики:

```js
// ES-модули в WebView работают: <script type="module" src="…"></script>
import { syncMonths } from '../ext/logic/sync.js';   // ваша функция синка

async function runSync() {
  X5Sync.progress(0, months.length, 'старт');
  for (const [i, m] of months.entries()) {
    const receipts = await syncMonths(m);  // внутри — обычный fetch('https://x5club.ru/api/…'):
                                           // шим перехватит и отдаст в OkHttp с куками
    await store.putMonth(m, receipts);     // пишем в IndexedDB как обычно
    X5Sync.progress(i + 1, months.length, 'месяц ' + m);
  }
  X5Sync.done(true, 'синхронизировано ' + months.length + ' мес.');
}
```

Если `sync.js` — ES-модуль, подключайте его через `<script type="module">`
(как в `background.js` расширения), а не `import` из классического скрипта.

3. Данные должны лежать в IndexedDB на том же origin — дашборд (`index.html`)
   читает их напрямую. Сейчас на экранах демонстрационные цифры из макета;
   рендер реальных данных — замена секций `#scr-*` на генерацию из IDB.

## Проверка без Android Studio

`index.html` и `sync/sync.html` открываются в обычном браузере: без нативных
объектов включается демо-режим (`window.X5.native === false`, значок «ДЕМО»),
fetch-мост не активен. Так можно верстать экраны без сборки APK.
