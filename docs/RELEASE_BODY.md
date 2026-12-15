# X5 Spend Analytics · Android · тег подставляется шагом релиза

Дашборд «Аналитика покупок X5» (Пятёрочка, Перекрёсток): WebView-обёртка поверх веб-слоя из рабочего
расширения x5-receipt-extension. Синк чеков с x5club.ru (headless WebView, fetch-мост через OkHttp с
общим CookieManager), запись в IndexedDB `x5spend` на том же origin — дашборд рендерит те же данные.
Данные живут только на устройстве; серверной части нет.

Что в этом теге (коротко, по факту кода):
- Синк: настоящий драйвер из рабочего расширения (POST /lk/history.data, страницы/месяцы, turbo-stream
  до декодирования — мёртвая сессия ловится до decode, 401/403/429 классифицируются в тексте результата
  и не крутят retry: auth → сброс флага входа, fail → повтор, 429 → пауза 2 мин).
- Схема IndexedDB — один источник: `ext/logic/store.js` (openDb: receipts keyPath id + индексы date/network,
  items autoIncrement + receipt/norm/plu, meta keyPath k, v2). app-reader берёт openDb оттуда (ESM),
  своей копии схемы не держит.
- «Чеки»: пагинация (страница 50, навигация ‹ › генерируется JS), демо-строки рендерятся JS-ом при пустом
  хранилище (статической разметки в index.html больше нет, CSS вынесен в dashboard.css).
- CSV «Выгрузка» собирается из IndexedDB (не из DOM — пагинация не ломает выгрузку). Выживает при смерти
  процесса (pending-csv.json в cache dir вместо in-memory).
- Состояние синка: push из SyncState.flow (MainActivity → evaluateJavascript) вместо опроса каждые 20 с;
  в дашборде остаётся медленный тик 60 с только для старения «N мин назад». nextPeriodicHours берётся из
  константы SyncScheduler.PERIODIC_HOURS, не из хардкода в toJson().
- Вход: домен режется точным именем или суффиксом через точку (x5club.ru / .x5club.ru / x5.ru / .x5.ru,
  схема http/https), системное «Назад» внутри WebView входа. Кнопка «Выйти» (SessionStore.clear + куки +
  перезапуск на экран входа).
- Глубина истории 12/24/36/60 из UI → нативный X5Sync.setMonths (таймаут прогона растёт с месяцами).
- Отмена воркера: invokeOnCancellation гасит WebView и поток; HandlerThread в try/catch (SyncState не
  застревает в running).
- Сборка APK — GitHub Actions (build.yml: node-проверки JS + юнит-тесты чистых функций normalize.js/sync.js,
  `./gradlew lintDebug assembleDebug`); релизный APK крепится к тегу этим workflow (release.yml). На телефон
  ставит владелец (экран «Беспроводная отладка» `192.168.3.247:<порт>` — шаг владельца, не часть сборки).

Проверено записанной проверкой на точных коммитах этой линии: пуш принимается (ls-remote main == HEAD после
пуша), байты дерева сверены SHA-256 между клоном и рабочими копиями Desktop (MISMATCHES=0), JS прогнан
`node --check` + `node --test` локально. Компиляция Kotlin и живой прогон на телефоне — сторона CI после
пуша и экран владельца; честная граница названа в записи результата задачи, а не спрятана.
