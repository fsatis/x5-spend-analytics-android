# ТЗ: Android-приложение X5 Spend Analytics (гибрид WebView)

Статус: план v1.2 · 09.12.2026 · приватный репо `fsatis/x5-receipt-android` (создать, см. §13).
Автор логики: ПК-проект `D:\Hermes\gmail_receipts` (x5_client.py / x5_sync.py::normalize /
categories.py / build_dashboard.py::anomalies / nightly.py). Эталон порта: расширение
`fsatis/x5-receipt-extension`, рабочая копия `D:\PythonProjects\x5-spend-analytics\extension`
(в этой сессии приведена к origin/main: `f5a35c8 → da24ac2 → cfea7b0`, «Этап 1: вся история» +
«Этап 2: тип чека (purchaseType)» + «Этап 3: первая страница истории — isNewData=true вместо
page=0 (как сайт X5; ответ байт-в-байт совпал, разница только в эхо-флаге)»; дерево чистое,
`git pull --ff-only` в этой сессии подтянул cfea7b0, +49 строк). Manifest расширения: **1.7.9**
(ни Этап 2, ни Этап 3 его не бампали; version-якорь остаётся). Старое (корневой `PLAN.md` от 27.11 со статусом «v1.0.0 / 13 тестов /
Android не начат» и мусорные релизные zip v1.0.x из рабочей копии расширения) удалено в этой
сессии — файл-источник правды теперь этот; репо расширения живой, коммиты приходят в тот же
день: перед каждой правкой §9 — `git -C extension pull --ff-only` и проверка чистого дерева.

Факты ТЗ проверены из кода cfea7b0, не по памяти. Привязка по символу, не по строке: строки
дрейфуют каждым коммитом расширения (da24ac2 сдвинул шаблон +5 строк — cfea7b0 шаблон НЕ трогал,
только src/logic/sync.js + tests/run_tests.js, +49/−0; f5a35c8→cfea7b0 = 13 файлов, +403/−34).
Текущий дрейф якорей от Этапа 2 остаётся (+5 строк шаблона: wrapper-инъекция «≈строка 382»
после тега script, не номер). Перепроверенные якоря в свежем checkout: boot-контракт `main.js:2,4`
(`globalThis.__X5_DATA__ || window.__X5_INLINE_DATA__`, полинг 120мс, guard `__X5BOOTED`);
`del: isDelivery(r.purchaseType)` — `loader.js:216-218`, импорт `isDelivery` — `loader.js:4`;
`#pt` select «Тип чека» + csv-колонка «Тип чека» (позиция 5) + badge «доставка» в строке
реестра + state.pt/resetFilters/renderActiveFilters — в `template.extension.html` и `main.js`
уже В НАЛИЧИИ (da24ac2, правки §9 их не добавляют, только мобильные правки поверх); version
якорь `manifest.json` `"version": "1.7.9"`. Свежие символы для сверки при реализации (grep):
`isNewData`/`page === 0` params (sync.js:57-64, 302; первая страница без параметра page) —
src/logic/sync.js; `LOGIC_VERSION` — src/logic/normalize.js (после cfea7b0 всё ещё
`x5-2026-12-09-purchase-type`: Этап 3 меняет транспорт первой страницы, не семантику
нормализации — version-бамп не требуется); `LOADER_URL`/`parseCreationMonth`/`historyStart`/
`monthHasReceipts`/`PROBE_*`/`HISTORY_FLOOR` — src/logic/sync.js; `getHistoryMode`/`allHistory` —
src/background.js, src/options/options.js; 36 тестов — tests/run_tests.js (по note коммита
cfea7b0 «36 тестов»; сверять прогоном `node tests/run_tests.js`, async-часть требует
fake-indexeddb; Этап 3 добавил parity-тест «isNewData=true vs page=0» — ответы идентичны,
разница только эхо-флаг в ответе).

---

## 1. Цель и границы

Перенести ту же аналитику (история покупок X5 Клуб → категории → дашборд → аномалии → CSV)
на телефон **как автономное приложение**: логин, синк, база, расчёт, рендер — на устройстве.
Никакого сервера, никакого ПК-ночного синка как зависимости. Приложение — самостоятельный
клиент наравне с расширением.

**Входит** (v1.0 + da24ac2 «Этап 1+2» — всё ниже попадает в assets-копию через §13 и в
контракт §7, потому является объёмом приложения, а не «фичей расширения»):

1. **Тип чека.** `purchaseType` из ответа X5 → `isDelivery()` (normalize.js, da24ac2):
   терпимое сравнение `/deliver|достав/i` по `String(purchaseType || "")`; `null/undefined/""/`
   `offline`/`OFFLINE` → **false** (чеки старых синков без поля считаются покупкой в магазине,
   фильтр «только магазин» их не теряет; fixture-формат без поля → `rec.purchaseType` null →
   не доставка — тест run_tests da24ac2 это фиксирует). Дашборд (уже в шаблоне da24ac2):
   `<select id="pt">` Все чеки / Только магазин / Только доставка в `#filters` (строки 282-286
   свежего template.extension.html); фильтр в `filteredPeriod()` влияет на KPI И на графики
   (комментарий main.js: «доставка — не поход в магазин»); бейдж
   `<span class="pill">доставка</span>` в строке реестра (`r.del`); сброс в `resetFilters`
   (`state.pt='all'`), активная строка «тип: доставка / тип: покупка в магазине»
   (`renderActiveFilters`). CSV: колонка «Тип чека» позиция 5 (после «Точка»), значение
   `r.del ? 'доставка' : 'магазин'` (csvExport fresh main.js — head/порядок 1:1, §10 натив
   обязан совпасть байт-в-байт на тех же recs — golden §12.8).
2. **Режим «вся история»** (галочка в настройках, storage-ключ `allHistory`, UI: чекбокс +
   disabled поля глубины — parity options.js da24ac2). `sync({allHistory})` вместо месячной
   глубины: GET лоадер маршрута истории
   `history.data?_routes=routes%2F_auth%2Croutes%2F_auth.lk%2Croutes%2F_auth.lk.history`
   (заголовки буквально: `accept: */*`, `x-remix-response: yes`, `origin: https://x5club.ru`,
   `referer: https://x5club.ru/`, тот же UA, credentials include — портировать заголовки 1:1,
   не выдумывать: X5 может требовать remix-заголовок именно на лоадере) → `parseCreationMonth`
   (regex `\"creationDate\",\"(\d{4})-(\d{2})-`, валидно y≥2000, m 1..12, мусор → null,
   тесты: `1999-05-01`→null, месяц 13→null) → от месяца регистрации назад до **двух пустых
   месяцев подряд** (`PROBE_EMPTY_STOP=2`, `PROBE_LIMIT=240`, пол `HISTORY_FLOOR="2010-01-01"`;
   `monthHasReceipts` = fetchPage(0, monthStart, monthLastDay, networks), today-кап monthLastDay;
   has → empties=0, earliest=cur; !has → empties++; cur=shiftMonth(-1));
   лоадер недоступен/ошибка → null → **fallback 60 месяцев без падения** (тест: loader бросает →
   loaderAttempts==1, res.partial false, чеки записались). Во время probe прогресс с
   `month: "…"` (UX «Подготовка…», не номер месяца). Глубина в режиме не используется.
3. **Тесты расширения**: по note cfea7b0 «36 тестов» (Этап 3 добавил parity-тест первой
   страницы isNewData=true vs page=0 — ответы байт-в-байт, разница только эхо-флаг); число
   сверять прогоном в репо (plain-run даёт 32 ok + skip-группы без fake-indexeddb; полный
   счёт — с fake-indexeddb). Новые наборы, которые обязаны получить Kotlin-копии (§12):
   isDelivery-терпимость (DELIVERY/Доставка true; offline/OFFLINE/""/null/undefined false;
   отсутствие поля → null → не доставка), parseCreationMonth (живой формат + мусор-границы),
   интеграция «вся история» на стабе fetch (от creationDate 2026-03, чеки с 2025-10, пустые
   2025-09/08, 2025-07 не запрашивается, from==2025-10-01, loaderCalls==1, posts содержит
   2025-09 и 2025-08, countAll()==1 — идемпотентность: fixture-чек перезаписывается месяцами,
   одна запись; тот же стаб-файл, та же входная точка, §3.2), fallback-тест 60 мес,
   **parity первой страницы**: `page === 0` → `{isNewData:"true",...}` без параметра page,
   ответ той же формы, что старый page=0 (эхо-флаг isNewData в ответе игнорируется портом,
   как sync.js:59 — «разница только эхо-флаг»).

**Не входит:** Play Store / FCM / автообновление (неофициальный API X5 — расширение тоже не
через магазины; sideload из GitHub release); серверная часть; email-слой (на ПК удалён в ноль —
в приложении не появляется никогда); нативная переписка рендера (вариант 3 — отвергнут:
теряется готовая адаптивность §5); правка логики руками в трёх местах (§3).

**Решение по аномалиям (v1.0, подтверждено):** приложение считает `anomalies()` на устройстве
(порт loader.js:64-180; автономность телефона). Правило порта §3 жёстче: Python / extension JS /
Kotlin обязаны совпадать на одном входе — golden-тест (§12), не ревью. Замер buildData на
слабом устройстве в Фазе 4: T>2с на 60 мес → вариант «предрасчёт в WorkManager + JSON в
meta.last_dashboard_json»; §3.2 не отменяется — golden сравнивает и предрасчёт с эталоном.

---

## 2. Стек (зафиксирован; изменения da24ac2)

v1.0 без изменений: Kotlin + Jetpack Compose (4 нативных экрана: логин, синхронизация,
настройки, CSV-share); системный WebView для дашборда (CCT только для «войти на x5club.ru»
наружу — CCT не даёт document.cookie того же процесса); minSdk 24 / targetSdk 35, без GMS
(WorkManager + локальные уведомления без Play services — телефоны РФ без GMS; ESP min API 23 ок);
OkHttp 4.x + CookieJar (cookie из памяти процесса, не файл; `/auth/refresh`-логика x5_client.py
1:1); EncryptedSharedPreferences ключ `x5_session` (правило №3: cookie не в открытом виде; из
нативного приложения X5 cookie **не доставать** — pinning, защищённое хранилище); Room (§6);
WorkManager PeriodicWorkRequest 6ч (flex 30м), Constraints NETWORK_CONNECTED+BATTERY_NOT_LOW,
окно 09–21 гейтится в worker по `ZoneId("Europe/Moscow")` (фикс. зона, не локаль устройства);
канал `x5_sync_errors`, только ошибки, tap → SyncActivity; Gradle/AGP8/JDK21, ubuntu-latest CI;
unsigned APK + опция keystore secret; `blockNetworkLoads=true` (дашборд из assets не ходит
в сеть; сеть только Kotlin→x5club.ru); json: kotlinx.serialization или JSONObject (§17).

**Дополнения da24ac2:**
- Настройки: + чекбокс «Вся история» (Room `meta.whole_history` INTEGER, parity
  options.js:16-34 `depthNote()` — при включении поле глубины disabled, текст «Режим: вся
  история — синк идёт от реального начала покупок до сегодня»; отключение возвращает глубину);
  «Стереть локальные данные» — danger-zone с подтверждением текстом (v1.0).
- Room `meta`: + `creation_month` TEXT (YYYY-MM из parseCreationMonth; NULL при fallback —
  тогда UI не врёт «вся история» а говорит «начало не найдено, загружено 60 мес» §14 п.15),
  + `logic_version` (для баннера §2 v1.0).
- `LOGIC_VERSION` константа Kotlin = **`x5-2026-12-09-purchase-type`** (fresh normalize.js;
  v1.0 писал x5-2026-12-02-cat23-markers — устарело). Баннер расхождения: JSON `meta.logicVersion`
  (wrapper `window.__X5_META__.logicVersion` — app-side envelope, НЕ часть buildData: loader.js
  buildData не имеет ключа meta, проверено по diff da24ac2 — он не трогал buildData кроме `del`)
  против скомпилированной константы; расхождение → жёлтый баннер SyncActivity, не фатально.
- Сеть: + GET лоадер URL с remix-заголовками (§11.1) — новый эндпоинт в порту sync, не только
  POST history.data; + первая страница POST идёт как сайт X5: `isNewData=true` без параметра
  `page` (sync.js:63-64, cfea7b0; ответ байт-в-байт как у page=0, разница только эхо-флаг —
  Kotlin повторяет буквально, §11.2), заголовок `x-remix-response` на POST измерен инертным и
  не добавляется (в отличие от GET-лоадера §11.1, где он часть буквально портированных
  заголовков).

Запрещено добавлять без правки этого раздела: FCM, Play services, серверные SDK, аналитика,
краш-репорты — любая сеть с устройства кроме x5club.ru (Kotlin) и CCT-ссылки логина.

---

## 3. Правило порта (v1.0, ужесточено da24ac2)

1. Логика правится в Python-эталоне → перенос 1:1 в extension JS и Kotlin. Порт: `LOGIC_VERSION`.
2. Расхождение порта с эталоном — сначала эталон на том же входе (golden §12 делает это в CI).
3. Пороги не менять без правки эталона: 15%/3 покупки (2 точки — шум), 40% медианы, ±0.05,
   ÷10, «сальдо за период» (не «баланс»), маркеры СТМ (`[М+]`/`ТМ`/`ДП`/`К.Ц.`) срезаются и в
   категоризации, и в группировке серий. `isDelivery` — ПОРОГ СМЫСЛА, не трогать regex без
   правки эталона (da24ac2 добавил его как часть логики: `purchaseType: r.purchaseType || null`
   в normalize — порт не должен «нормализовать» offline→null руками, отсутствие поля = null).
4. «Починить» порт без сверки эталона — запрещено («Печенье овсяное»→Бакалея: порядок правил).
5. **da24ac2, переносится 1:1 (офлайн-тест §12 до живого прогона — обязательное условие):**
   isDelivery терпимость и NULL-семантика (§1 п.1); parseCreationMonth regex+валидация;
   historyStart: anchor = creation month (НЕ от today), walk назад через monthHasReceipts,
   стоп 2 пустых подряд / HISTORY_FLOOR / 240 итераций, ошибки probe → log+break (не поднимать
   в sync: настоящий прогон сообщит сам, включая auth-ошибку), fallback 60 мес без падения;
   `month:"…"` прогресс фазы probe (соответствует UX «Подготовка…»); LOADER_URL заголовки
   буквально (remix-ответ может требовать именно их на лоадере — не выдумывать свои).

---

## 4. Флоу экранов (v1.0 + da24ac2-правки)

Структура v1.0 без изменений (LoginActivity singleTask → SyncActivity → DashboardActivity;
назад из дашборда → Sync, не логин; configChanges orientation|screenSize|uiMode на
DashboardActivity — поворот не пересоздаёт WebView). Правки da24ac2:
- SyncActivity: чекбокс «Вся история» (§2); во время probe текст «Подготовка…» вместо номера
  месяца (progress month "…" из WorkData/StateFlow — parity background.js onProgress);
  после успешного РУЧНОГО «Обновить» — авто-открытие DashboardActivity (после ночного — нет);
  «Выгрузка CSV» (§10, колонка «Тип чека»); баннер logicVersion (нативный из Room meta, §2);
  постоянная ссылка «войти на x5club.ru» (CCT) видна при ошибке/пустой базе.
- DashboardActivity: `#pt` select приходит из assets (уже в разметке da24ac2), ведёт себя как
  десктоп (KPI+графики+аномалии пересчитываются — «Наблюдения» пересчитываются при смене
  периода/типа чека по README da24ac2: пресеты 30/90/365/месяц/«Тип чека»), фильтр сбрасывается
  через `#reset` (state.pt='all'), активная строка «тип: …» в `#afbox`.

---

## 5. Что в шаблоне уже готово к телефону (проверено по da24ac2, не трогать)

Все пункты v1.0 остаются (viewport meta dashboard.html:8 + template.extension.html:5;
900px-коллапс g2/g2b/g3+скелетон; auto-fit KPI 160px/22px; SVG viewBox + `.chscroll`
горизонтальный скролл месяцев; клик-взаимодействия без hover-функций; sticky `#dashnav`;
`.scroll`+sticky-шапка+ellipsis «Точка»; авто-тема light/dark `prefers-color-scheme` +
токены; ветка `ui-modernization` не влитая — про попап/настройки, для приложения нерелевантна).
**Дополнение cfea7b0:** `#pt` select с `aria-label="Тип чека"` уже в разметке
(template.extension.html:282-286) — фильтр «Тип чека», бейдж «доставка» в строке, колонка CSV
«Тип чека» приходят через §13 автоматически. Правки §9 — только мобильные (5 пунктов), НЕ
функциональные: da24ac2 (diff не трогал эти места) и cfea7b0 (тронул только sync.js+tests —
template/manifest/html не сдвинулись) их не вносили, значит §9 валиден поверх свежего шаблона
как есть. wrapper-инъекция якорится по тегу `<script src="main.js">` (≈строка 382 после сдвига
+5 Этапа 2 — Этап 3 строки шаблона не двигал).

---

## 6. Room-схема (v1.0 + da24ac2)

- receipts (v1.0: PK id, индексы receiptDate/network, колонки проекции §7 + gate_mismatch REAL)
  **+ `purchase_type` TEXT NULL** (семантика: NULL старых синков = «не доставка», не «offline» —
  isDelivery получает null → false; порт normalize хранит `r.purchaseType || null` без дефолта).
  `del` НЕ хранить (вычисляется в BuildData.kt: `isDelivery(purchaseType)` — та же функция, что
  в loader.js:218, единый regex, единый смысл — не два правила).
- items (v1.0 без изменений: PK autoincrement, UNIQUE(receipt_id,line_no), индексы
  receipt/norm/plu, колонки n,q,p,t,c,norm,pr,disc,plu,u,pts + receipt_id без enforcement).
- meta (v1.0: last_sync, sync_progress JSON-массив месяцев, depth 1..60, logic_version,
  pending_alerts_path, nightly_log_path) **+ `whole_history` INTEGER 0/1, `creation_month` TEXT**.
- Идемпотентность v1.0 без изменений (INSERT OR IGNORE по id + явный UPDATE всех колонок кроме
  id — НЕ REPLACE: REPLACE стирает поля, добавленные другим источником; источник сейчас один —
  x5, дисциплина сохраняется; items delete-by-receipt+insert). Refresh = та же команда с более
  широким диапазоном (в т.ч. probe-диапазон «всей истории» — дозагрузка недостающего, не
  «двойные чеки»; тест §12.7: countAll()==1 после перезаписи месяцев fixture'ом).

---

## 7. Контракт данных JSON (buildData формы loader.js:189-229 после сдвига +5; менять нельзя)

Объект как v1.0 (generated ru-RU / source «X5 Клуб · N чеков» / stats{discount,regular_total,
points_paid,points_count,bonus,bonus_spent} / period{from,to} ISO / months строковые YYYY-MM
без Date-танцев / cats sorted / receipts[...] / series[...≤60 по длине] / anomalies[lvl/icon/
title/text]), **плюс da24ac2:**
- receipts[].**`del`** boolean = `isDelivery(r.purchaseType)` — null→false (fixture без поля →
  не доставка; тест run_tests da24ac2). Kotlin: порт isDelivery ТОЙ ЖЕ функцией, что CSV (§10) —
  значения X5 не документированы (offline/delivery/…), сравниваем терпимо, не выдумываем enum.
- anomalies: структура v1.0; «Самое дорогое» всегда qty×цена (loader.js:144-146); перевод строки
  в text, не `<br>` (аномалии через esc() — внешние данные X5); пустая база → [] + errbox
  «Данные не загружены» (шаблон скрывает секции при body.data-missing сам, не из Kotlin).
- **envelope app-side (НЕ из loader.js — у buildData ключа meta нет, проверено по diff da24ac2):**
  wrapper (§8) до main.js ставит
  `window.__X5_META__ = {logicVersion:"x5-2026-12-09-purchase-type", templateRev:"cfea7b0/1.7.9"}`
  (templateRev — диагностика устаревшей копии assets, §13) и `window.__X5_APP__ = true`.
  Баннер logicVersion — нативный (Room meta.logic_version против константы Kotlin), main.js для
  этого не трогается (он про meta ничего не знает — не добавлять ему код).

Правила сборки v1.0 сохраняются: пересчёт категорий из названия при buildData (23 правила,
loader.js:183-185 — при смене LOGIC_VERSION дашборд показывает текущие категории, не старые
из БД; порт: категория пересчитывается в Kotlin buildData тем же правилом, не из Room), series:
бонусные чеки с реальной ценой (unitPrice+pts, normalize-сторона), строки без i.points у
бонусных пропускаются (loader.js:34-35), unitPrice<=0 skip, лимит 60. **da24ac2:** pt-фильтр
применяется нативно в Room-запросе для CSV (§10) с тем же результатом, что `state.pt` в
main.js filteredPeriod — обе ветви == golden §12.8 (CSV Room-фильтра == CSV расширения на тех
же recs; единый isDelivery).

---

## 8. WebView-интеграция (wrapper, не переписывание рендера; v1.0 + правки da24ac2)

assets/www: `template.extension.html` + `main.js` + `icons/` (копия из репо расширения через
syncTemplate §13) + `wrapper.html` (генерится задачей: копия template.extension.html + две
вставки перед `<script src="main.js">` — якорь по тегу в конце body, НЕ по номеру строки: в
f5a35c8 это строка 377, после +5 сдвига da24ac2 ≈382; задача ищет тег):

```html
<script>window.__X5_APP__ = true; window.__X5_META__ = {logicVersion:"…", templateRev:"cfea7b0/1.7.9"};</script>
<script>window.__X5_INLINE_DATA__ = <JSON из Room, экранирован: \/script, control chars>;</script>
```

- `loadDataWithBaseURL("file:///android_asset/www/", html, "text/html", "UTF-8", null)` —
  baseURL обязателен (src="main.js" резолвится от вызывающей страницы; ловушка «404 из popup» →
  здесь «404 из ниоткуда»). Инлайн ДАННЫХ до main.js — допустим: в assets нет CSP meta
  (head шаблона без CSP, проверено). Инлайн КОДА запрещён (prepare.js-discipline: main.js
  внешний; если когда-либо появится CSP meta → переход на addJavascriptInterface bridge,
  полинг 120мс подхватит). **§15: не добавлять CSP meta в wrapper.**
- `window.__X5_APP__` управляет: скрытие `#csv` (§9.1, blob-скачивание в WebView не делать —
  `WebViewDownloadListener` blob не ловит), строки «попап»→«экран Синхронизация» (§9.2 —
  grep идёт по assets-копии после syncTemplate, НЕ по репо расширения: там «попап» корректное
  слово — это браузерное расширение; у приложения нативные экраны).
- WebView-настройки v1.0 (wideViewPort/loadWithOverviewMode/domStorage/blockNetworkLoads=true/
  mixed off/configChanges). ru-RU QA-пункт v1.0 остаётся (money() ru-RU литералом в loader;
  num()/Intl в main.js — греп `toLocaleString` по свежему файлу; где локаль не зашита →
  заменить на ru-RU; wrapper `<html lang="ru">` не лечит Intl — только замена вызовов;
  проверка на не-ru системе устройства: «1 234,56 ₽» независимо от системной локали).

---

## 9. Правки шаблона (5 пунктов v1.0, валидны поверх da24ac2 — diff их не трогал)

Вносятся в репо расширения: `extension/src/dashboard/template.html` (источник) →
`tests/prepare.js` перегенерирует `template.extension.html` + `main.js` ПОСЛЕ КАЖДОЙ правки
(конвейер ловушки CSP) → commit пары в репо расширения → syncTemplate (§13) копирует пару в
assets/www (якорь wrapper по тегу script, не строке; version-сверка §13). Привязка по
селекторам, не строкам (дрейф f5a35c8→da24ac2 уже +5). Греп-сверка после копирования по
assets-копии.

1. **CSV.** `body.android #csv { display:none }` (либо guard в main.js при `__X5_APP__` —
   blob-скачивание никогда не вызывается в WebView); нативный share §10. **da24ac2: нативная
   CSV обязана давать «Тип чека» позицию 5 (§7) — расширение csvExport её уже имеет, натив
   догоняет байт-в-байт (golden §12.8).**
2. **Строки «попап».** Греп `попап` по assets-копии main.js + template.extension.html (НЕ по
   репо расширения — там слово корректно и живёт в README/options, в приложение не попадает).
   Замена функцией: `window.__X5_APP__ ? «экран Синхронизация и нажмите „Обновить“» :
   «попап расширения…»`. Чек-лист §14 п.8 — ноль вхождений в assets-копии.
3. **Фильтры на узком экране.** `@media(max-width:480px){ #q{min-width:120px} }`; скрыть
   колонку «Точка» `#recs th:nth-child(4), td:nth-child(4)` на <480px (7 колонок на 360px
   тесно, ellipsis спасает, но колонка не несёт ценности на телефоне; title-тултип остаётся
   десктопу). `#pt` select на <480px — нативный Android picker, тап-таргет системный, ок.
4. **Resize.** `main.js`: `window.addEventListener('resize', debounce150 → rebuildCharts())`
   для ch-month, ch-avg, ch-place, ch-hours, ch-price, infl (viewBox и `min-width:${need}px`
   считаются при boot один раз; в свежем main.js поиск resize/matchMedia/innerWidth дал ноль —
   подтверждено и для da24ac2: diff слушатель не добавлял). Поворот + клавиатура на `#q` —
   оба дают resize; WebView не пересоздаётся (configChanges, §8).
5. **Тап-таргеты и плотность.** `@media(max-width:480px){ th,td{padding:10px 10px}
   .lgrow{padding:10px 10px} .chip,.tb,.fh,.pgbtn,.navlink{padding:10px 14px}
   .af button{width:32px;height:32px} h1{font-size:20px} }` — минимум 44dp для th[data-key]
   (сортировка), .lgrow (фильтр категории) и `#pt` (нативный picker — ок, 44dp системный).
   `.af button` 17px сейчас — ниже 44dp. Ховеры на 480px не трогать (десктоп, безвредны).

---

## 10. Выгрузка CSV (нативная; v1.0 + колонка da24ac2)

- Кнопка в SyncActivity (и тулбар DashboardActivity — одна реализация, ACTION_SEND из cache).
- Файл `x5-receipts-<period>.csv` в app_cache, utf-8-sig (первые 3 байта EF BB BF — тест §12.8),
  разделитель `;`, head/порядок 1:1 с csvExport fresh da24ac2 (main.js:1047-1050):
  «Дата,Время,Магазин,Точка,**Тип чека**,Позиций,Чек: сумма,Чек: без скидок,Чек: скидка,
  Оплачено баллами,Баллы начислено,Баллы списано,Товар,Кол-во,Ед.,Цена за ед.,Строка: сумма,
  Строка: скидка,Строка: списано баллами,Категория». Значение типа чека: `del ? 'доставка' :
  'магазин'` — ЕДИНЫЙ isDelivery (§7), не второе правило.
- Фильтры/сортировка (месяц/категория/поиск/тип чека) применяются к Room-запросу ДО сборки
  CSV — тот же результат, что `filtered()` при `state.pt` в main.js (golden §12.8: CSV
  Room-фильтра == CSV расширения на тех же recs при pt=delivery и pt=shop).
- Нейтрализация формул v1.0 (= / + / - / @ префикс `'`; отрицательные числа остаются числами;
  колонка «Строка: списано баллами» v1.0).
- `Intent(ACTION_SEND)` type text/csv, EXTRA_STREAM FileProvider (provider в manifest,
  grantUriPermissions), chooser «Поделиться» → Telegram/Почта/Сохранить; в Downloads самим
  не писать (FileProvider-путь снимает установку чужих разрешений на Downloads).

---

## 11. Синк (v1.0 + «вся история» da24ac2 — шаг 1 переписан, остальное 1:1)

Источник поведения: x5_sync.py (ПК), extension/src/logic/sync.js (JS-порт da24ac2), это ТЗ
(Kotlin-порт). Расхождение → §3.2: сначала эталон на том же входе (JUnit-копия стаба §12 —
механика, не слова).

1. **Диапазон (da24ac2).** Если `whole_history` (Room meta; parity storage.allHistory):
   (а) прогресс «Подготовка…» (month "…", onProgress parity background.js);
   (б) GET LOADER_URL (`history.data` + `_routes=routes%2F_auth%2Croutes%2F_auth.lk%2Croutes%2F_auth.lk.history`),
       заголовки буквально: accept `*/*`, `x-remix-response: yes`, origin `https://x5club.ru`,
       referer `https://x5club.ru/`, UA как у history.data, credentials include (браузер в
       расширении прикладывает cookie сам — здесь cookie из CookieJar/ESP §11.8);
   (в) `parseCreationMonth(text)` → {y,m} → anchor `${y}-${mm}-01` (regex как в sync.js, не
       расширять: `"creationDate","2019-03-15T10:00:00"` → {2019,3});
   (г) walk назад: monthHasReceipts(cur) (fetchPage(0, monthStart, monthLastDay, networks);
       monthLastDay = Date.UTC(y,m,0) — НЕ 1-индексный месяц, ловушка «2026-02-31»; today-кап
       как в sync.js), has → empties=0, earliest=cur; !has → empties++; cur=shiftMonth(-1);
       стоп: empties==2 (два пустых подряд — данные кончились; тест: 2025-07 не запрашивается)
       | cur < HISTORY_FLOOR 2010-01-01 | 240 итераций;
   (д) ошибки probe → log + break (не поднимать: настоящий прогон сообщит сам, включая
       auth-ошибку), fromD = что найдено;
   (е) лоадер упал совсем (сеть/сессия/!ok) → null → **fallback 60 мес без падения**
       (тест §12: loaderAttempts==1, res.partial false, чеки записались); лог
       «вся история: данные с ${fromD}» (или «начало не найдено, 60 мес»).
   Без whole_history: `now − months×30.44 дн` (months из meta, 1..60). Тест границ §12.4:
   01-15..03-05, 12-20..01-10, февраль 28/29 (строковое сравнение YYYY-MM из loader.js:20 —
   портировать буквально, не «улучшать» на Date).
2. POST `/lk/history.data` по месяцам диапазона (пагинация/антицикл/заголовки как x5_sync.py /
   sync.js cfea7b0 — порт буквальный, включая первую страницу: `page === 0` шлёт
   `{ isNewData: "true", type: "receipts", from, to, codeTc }` БЕЗ параметра page (sync.js:63-64)
   — живой замер X5: ответ байт-в-байт совпал со старым page=0, разница только в эхо-флаге
   isNewData в ответе; Kotlin повторяет это буквально, не «упрощать» обратно на page=0;
   эхо-флаг из ответа порт игнорирует — как sync.js:59). Заголовок `x-remix-response` на POST
   измерен инертным и НЕ добавляется (комментарий sync.js:60, cfea7b0) — в отличие от
   GET-лоадера §11.1, где `x-remix-response: yes` остаётся частью буквально портированных
   заголовков (лоадер маршрута истории — отдельный запрос, его требование remix-заголовка не
   переносится на POST-страницы). 202-redirect-ветка §11.6 до extractPayload.
3. Декод → normalize 1:1 (23 категории: паттерн→new RegExp, алкоголь перед напитками, заморозка
   перед мясом, печень(?!е), маркеры СТМ срезаются; `purchaseType: r.purchaseType || null`
   без дефолта — isDelivery терпит сам; НЕ «нормализовать» offline→null руками) → upsert Room
   (§6) в транзакции по месяцу.
4. Гейт чека sum(items)==total ±0.05 → лог (id+дата+brand), gate_mismatch=1, исключение из
   buildData/CSV (raw в базе остаётся), синк жив. «Дашборд на несовпавших чеках не строится» —
   wrong answer that looks finished.
5. Частичный провал месяца — НЕ исключение: одна повторная попытка через 60с (антибот: разовый
   отказ апстрима ~30с вместо ~75с неотличим от «нет данных»), затем флаг
   «частично: загружено N, месяц X» (уже загруженное в базе), повтор идемпотентен (§6).
   **Режим «вся история»:** probe-сбой (лоадер/сеть) = НЕ тревога и НЕ partial-флаг успеха —
   fallback 60 мес + лог; тревоги только от сам прогон месяцев.
6. Сессия: 202 + `{"redirect":"/auth/refresh","status":302}` ДО extractPayload (Kotlin: поле
   redirect в декодированном dict до распаковки payload), GET /auth/refresh (redirect manual,
   302 норма), новый `__keycloak_session` из Set-Cookie, повторить запрос ОДИН раз; редирект
   остался → «нужен свежий логин» (SyncActivity: текст + ссылка), не искать баг в коде.
7. Классификация сбоев: точные маркеры (HTTP 401/403, «cookie устарел», «страница логина»),
   НИКОГДА подстрока `cookie` (штатная строка «cookie взят из свежего HAR» и аналоги); хвост
   12 строк в nightly.log всегда.
8. CookieJar из ESP (в памяти процесса, не диск на запрос), подставляется только x5club.ru;
   401/403 → §6 refresh-ветка, не молча повторять; cookie отдельно не хранится (правило №3).
9. TLS HARICA: системный стор Android (проверить на устройстве §14 п.10 — современные API имеют
   HARICA; если есть, fallback не срабатывал ни разу — зафиксировать в nightly.log при первом
   живом синке). При SSLHandshakeException/CERTIFICATE_VERIFY_FAILED — одна попытка TrustManager
   системные корневые + бандл `harica.pem` (assets). CERT_NONE запрещён (дыра, не фикс). Лог
   какой стор сработал; выбор не кэшировать навсегда (сессия может переключить сертификат).
10. Прогресс по месяцам → Room meta.sync_progress (StateFlow SyncActivity) — «прогресс синка по
    месяцам» из UX-правил (v1.0); probe-фаза — month "…" → «Подготовка…».
11. Идемпотентность refresh: upsert не REPLACE (§6); один источник x5, мержа по ФПД нет никогда
    (email-слой удалён на ПК; в приложении не появляется).

---

## 12. Декод + golden-тесты (v1.0 + da24ac2-обязательные; всё offline ДО живого прогона)

- Эталон: `extension/vendor/turbo-stream.mjs` 2.4.1 + `D:\Hermes\gmail_receipts\x5node\decode.js`;
  плагины не подключать (подтверждено декодером ПК). Фикстура: `extension/tests/fixture.turbo`
  (run_tests da24ac2 импортирует encode из того же пакета для инлайн-сборки в async-тестах;
  пайплайн fixture — `node tests/make_fixture.js`).
- Golden декод: `node x5node/decode.js fixture` → `android/test-fixtures/decoded-golden.json`;
  Kotlin `decode(fixture)` deep-equals golden (тол 1e-9, порядок ключей не важен).
- Golden buildData (**исправлено против v1.0 — там «скрипт вызовет buildData» не работало:
  buildData в loader.js НЕ экспортируется; diff da24ac2 не добавил экспорт**): один строкой
  PR в репо расширения `export { buildData }` в loader.js (test-only экспорт, поведение и
  LOGIC_VERSION не трогаются; запасной путь, если отклонят — Node-хернес с fake-indexeddb по
  образцу run_tests.js, дороже; по умолчанию — экспорт). Затем
  `extension/tests/gen_android_golden.js`: decode fixture → extractPayload → recs.map(normalize)
  → buildData(recs) → `android/test-fixtures/builddata-golden.json`, включая `del` (fixture без
  purchaseType → del=false, сверено с тестом isDelivery run_tests da24ac2). Kotlin BuildData.kt
  deep-equals golden. Это механика §3.2 в CI.
- Категорийный регресс: ожидания run_tests.js (cat23, 36 по note cfea7b0 — число сверять
  прогоном; Этап 3 добавил parity-тест первой страницы isNewData=true vs page=0 — в порту
  это §1 п.3 parity-набор: page 0 без параметра page, эхо-флаг игнорируется) 1:1
  параметризованным Kotlin-тестом (порядок правил: «Печенье овсяное»→Бакалея; СТМ: «ТМ Кофе
  Jacobs»→«Чай, кофе, какао», не «Прочее»; та же серия склеивается с «Кофе Jacobs»).
- monthRanges 01-15..03-05 / 12-20..01-10 / февраль 28/29 (строковое сравнение буквально).
- Баллы ÷10: payments[3208] 540=54₽; бонусные чеки в series с реальной ценой (unitPrice+pts,
  normalize-сторона), строки без i.points у бонусных пропускаются (loader.js:34-35 порт).
- isDelivery: копия run_tests da24ac2 (DELIVERY/Доставка true; offline/OFFLINE/""/null/undefined
  false; отсутствие поля → null). parseCreationMonth: живой формат + 1999-год + месяц 13 → null.
- redirect: `{"redirect":"/auth/refresh","status":302}` не проходит extractPayload → refresh →
  один retry; 302 норма.
- **probe/«вся история» JUnit-копии двух atest'ов run_tests (da24ac2) как fixture-файл JSON стаба**
  (механика §3.2 — тот же вход, тот же выход): (а) лоадер → creationDate 2026-03, чеки from>=2025-10,
  пустые 2025-09/08 → from==2025-10-01, loaderCalls==1, posts содержит 2025-09 и 2025-08, НЕ
  содержит 2025-07, countAll()==1 (идемпотентность перезаписи месяцев fixture'ом — НЕ REPLACE);
  (б) лоадер бросает → fallback 60 мес, loaderAttempts==1, res.partial false, recs записались.
- CSV golden: fixture recs → BuildData+CsvExport → байты BOM EF BB BF, head «Тип чека» позиция 5,
  `=1+2`/`+1`/`-1`/`@SUM` нейтрализованы, «Строка: списано баллами»; CSV Room-фильтра pt=delivery
  == CSV расширения на тех же recs при state.pt=delivery (единый isDelivery) — §10.
- Гейт чека: ±0.05 проходит; 0.06 → лог+gate_mismatch=1+исключение из buildData, синк жив.
- Ротация/окно/429: v1.0 §11.10-11.13 (256/128 КБ, close→move никогда move открытого
  дескриптора — паттерн Android тот же, тест именно это ловит; три прогона окна; 429 текст без
  уведомления вне окна; баннер logicVersion §12: подмена meta.logic_version на старое значение
  → баннер, вернуть x5-2026-12-09-purchase-type → нет).

---

## 13. Репозиторий, syncTemplate (переписан против v1.0: без hardcode 1.7.9 — revision из git),
CI, релиз

- `gh repo create fsatis/x5-receipt-android --private --confirm` (gh=fsatis, scope repo — доступ
  уже есть, в сессии проверено: `gh auth status` ok, `git pull --ff-only`/`ls-remote` работают;
  запрашивать не у кого, владелец fsatis). Git-инициализировать в
  `D:\PythonProjects\x5-spend-analytics\android\` (корень репо приложения; `extension/` —
  отдельный репо, не вкладывать).
- Структура: app/src/main/assets/www (копия пары файлов из ../extension через syncTemplate),
  app/src/main/java/... (LoginActivity, SyncActivity, DashboardActivity, Settings, X5SyncWorker,
  TurboStream.kt, Normalize.kt (isDelivery+parseCreationMonth+normalize+LOGIC_VERSION),
  Categories.kt, BuildData.kt (buildData+monthRanges+series+anomalies порт, ЕДИНАЯ isDelivery —
  та же функция, что CsvExport), CsvExport.kt, Gates.kt), app/src/test (JUnit §12 без
  Robolectric), test-fixtures (turbo.json, decoded-golden, builddata-golden — коммитятся),
  scripts/sync_assets.ps1 + check_golden_fresh.ps1, .github/workflows/android.yml, README.md
  (§15), PLAN.md (этот файл).
- **syncTemplate (v1.0 «hardcode 1.7.9 + ошибка расхождения» заменён — честный вариант):**
  1. Gradle inputs на файлы копии `D:/PythonProjects/x5-spend-analytics/extension/src/dashboard/`
     (template.extension.html, main.js) + icons + manifest.json — задача перезапускается при
     изменении копии; грязное/отстающее дерево расширения → **предупреждение сборки**
     «extension checkout отстаёт от origin/main / грязный» (не тихая устаревшая копия; репо
     живой — в сессии f5a35c8→da24ac2 одним днём, коммиты могут прийти ещё; дисциплина: перед
     правками §9 `git -C extension pull --ff-only`, грязное дерево — стоп).
  2. копирует пару в assets/www;
  3. генерирует wrapper.html: копия template.extension.html + две вставки перед тегом
     `<script src="main.js">` (__X5_APP__, __X5_META__ с templateRev, __X5_INLINE_DATA__
     placeholder — якорь по тегу, не строке);
  4. `git -C extension rev-parse --short HEAD` + manifest version → `templateRev="cfea7b0/1.7.9"`
     в wrapper (диагностика старины assets; Settings показывает templateRev + logicVersion).
- CI (ubuntu-latest): checkout android-repo (golden приходят коммитом; fixture-обновление —
  коммит в оба репо, см. ниже), setup-java 21, `./gradlew test lint assembleDebug` (golden §12
  включая probe-копии, категории, CSV, ротация, окно, 429); на тег `v*`: `gh release create
  vX.Y.Z app/build/outputs/apk/debug/*.apk` (+assembleRelease когда keystore secret дадут —
  опция ANDROID_KEYSTORE, jarsigner в CI; по умолчанию unsigned) notes: sideload + неизвестные
  источники, источник обновлений release (автообновления нет), вход, окно 09–21 МСК, CSV
  share, таблица «симптом → что делать» (§15), приватность.
- Обновление fixture/golden (обязательный шаг при любом изменении extension/tests/make_fixture.js,
  decode.js, normalize.js, loader.js — логики, касающейся fixture): на машине разработчика
  (Windows) `node extension/tests/make_fixture.js > android/test-fixtures/turbo.json`,
  декод-golden, buildData-golden (после PR `export {buildData}`), коммит пары в оба репо. CI
  node не держит — golden в репо; `scripts/check_golden_fresh.ps1` — предупреждение CI (не
  блокер) при расхождении с fixture (расхождение ловит и test: buildData-golden глубокого
  сравнения).
- Упаковка (локальная сборка APK разработчиком, не CI): gradle zip сам; `Compress-Archive` из
  ловушки расширения не нужен здесь; «manifest.json в корне архива» — правило для ручных zip
  релиза расширения, к APK неприменимо (manifest внутри). Коммиты на русском (github skill);
  remote-состояние — свежим `gh release view`, не памятью (CI green без checks не заявлять;
  PR нет — правило «не заявлять remote-состояние без свежего чтения»).
- **extension-side PR обязателен для golden (одна строка): `export { buildData }` в loader.js.**
  Без него — запасной Node-хернес fake-indexeddb (§12, дороже). Решение по умолчанию: экспорт.

---

## 14. Приёмка (живой прогон; v1.0 14 пунктов + 5 da24ac2; все с выводом adb/скриншотом)

0. Устройство: Android 7+ arm64, USB debugging (adb); модель не специфицирована — до Фазы 1
   зафиксировать в §17 (модель/API/GMS да-нет). Пункты 1-12 v1.0 без изменений (свежий логин
   → cookie ESP → Sync, errbox «Данные не загружены» не «0 чеков + ошибка»; ручной «Обновить»
   12 мес → авто-дашборд, KPI «X5 Клуб · N чеков», разделы 5+Наблюдения; поворот: чарты
   пересчитаны §9.4, скролл не в начало; тёмная тема; тапы легенда/строка чека (qty×цена)/
   сортировка Сумма/кириллический поиск IME; CSV share байты BOM 3 + `;` + `=1+2` нейтрализация +
   «Строка: списано баллами»; частичный провал сети 40с → «частично…», повтор дозагружает,
   дублей нет; греп «попап» по assets-копии = 0 после §9.2; ночная схема три прогона (03:00
   файл+тишина, 09:05 уведомление «как починить» с tap→Sync, пустая очередь тишина); TLS на
   устройстве без HARICA системного → цепочка бандл, CERT_NONE нигде; подмена
   meta.logic_version → баннер; ротация 256/128 close→move, .1 не пуст; 429 текст без
   уведомления вне окна; скриншоты 360-420dp светлая+тёмная «чисто»).
   **da24ac2 добавляет:**
13. Фильтр «Тип чека» (`#pt`): «только доставка» при базе с del=true → в реестре только он,
    бейдж «доставка» виден в строке (pill шаблона da24ac2), KPI и графики пересчитаны (не
    только таблица — комментарий main.js «доставка — не поход в магазин»); «только магазин» →
    чек без поля (старый синк) остаётся (не теряется); сброс `#reset` чистит state.pt, активная
    строка «тип: …» исчезает из `#afbox`.
14. CSV колонка «Тип чека» позиция 5: del=true → «доставка», иначе «магазин»; нативная выгрузка
    совпадает байт-в-байт с расширением на тех же recs (golden §12.8 уже в CI; живой пункт —
    файл из приложения открывается Excel'ом: utf-8-sig, `;`, формулы нейтрализованы).
15. Режим «вся история»: чекбокс в настройках → поле глубины disabled (parity options.js
    da24ac2); ручной «Обновить» с whole_history: сначала «Подготовка…» (probe, месяц не
    показывается), затем синк от creation_month (живой ответ X5 через лоадер на устройстве;
    null → fallback 60 мес, лог «вся история: данные с <fromD>», UI «начало не найдено,
    загружено 60 мес» — не врать); повторный «Обновить» probe один раз, не на каждый месяц
    (loaderCalls==1 в стабе §12; вживую — nightly.log); meta.creation_month записан (или NULL
    при fallback); probe-сбой (выключить сеть на время probe) → не тревога, fallback, синк
    продолжается месяцами с их собственными ошибками («частично: …» для упавшего месяца).
16. LOGIC_VERSION da24ac2: подмена meta.logic_version на x5-2026-12-02-cat23-markers → жёлтый
    баннер SyncActivity; вернуть x5-2026-12-09-purchase-type → баннера нет; Settings показывает
    templateRev cfea7b0/1.7.9 (диагностика старины assets) и logicVersion.
17. Golden на устройстве не гоняется (CI); живой прогон подтверждает probe-стаб §12 уже
    зелёный ДО прогона (обязательное условие «Ловушек»: офлайн-тесты порта до живого прогона);
    36/36 прогона `node tests/run_tests.js` в репо расширения (с fake-indexeddb для async —
    без него plain-run даёт 32 ok + skip-группы; Этап 3 добавил parity-тест первой страницы) —
    сверить число перед живым прогоном (в note коммита cfea7b0 «36»; факт по сводке прогона,
    не по памяти; CLI-сводка этой сессии: 32 ok, 0 fail, 2 skip-группы).

---

## 15. README.md приложения (обязательная часть приёмки, ru; v1.0 + da24ac2-разделы)

v1.0 целиком (установка sideload из release fsatis/x5-receipt-android, неизвестные источники,
нет автообновления, почему не Play: неофициальный API X5, персональный инструмент; вход
номер→код в окне приложения, cookie в ESP, «войти на x5club.ru» внешняя ссылка; ручной синк
с прогрессом по месяцам, авто-открытие дашборда после ручного «Обновить», ночной 6ч 09–21 МСК
только ошибки, уведомление → экран Синхронизация, «частично: …» что делать; окно не будит
ночью, ошибки копятся, дайджест 09:05; CSV share utf-8-sig `;` для Excel; семантика цифр 1:1
README расширения — pricePromo сумма строки, баллы ÷10, СТМ-маркеры, бонусные чеки реальная
цена, сэкономлено=промо не баллы, сальдо≠баланс (проверка по карте, «баланс по чекам»
запрещена), самое дорогое qty×цена; таблица «симптом → что делать» БЕЗ слова «попап»:
«Откройте экран Синхронизация…» / «частично: … 2026-07: …» / «HTTP 429 — 10–15 мин» /
«в ответе не найден список чеков — обновить приложение» / «жёлтый баннер версии логики —
обновить приложение»; приватность: всё локально Room, сеть только https://x5club.ru из Kotlin,
WebView сеть заблокирована blockNetworkLoads, cookie в ESP, стирание данных кнопкой с
подтверждением текстом; разработка: структура, syncTemplate, golden-пайплайн, LOGIC_VERSION,
тесты §12, приёмка §14, ссылки на репо расширения и ПК-проект).
**da24ac2 добавляет разделы:**
- «Тип чека»: фильтр все/магазин/доставка (доставка не искажает разбивку по категориям —
  доставка это не поход в магазин: комментарий main.js), бейдж «доставка» в реестре, колонка
  «Тип чека» в CSV; чеки старых синхронизаций без поля purchaseType считаются покупкой в
  магазине — фильтр «только магазин» их не теряет; значения X5 не документированы
  (offline/delivery/…) — сравниваем терпимо, «offline» ≠ доставка.
- «Вся история»: галочка в настройках; лоадер маршрута истории отдаёт дату регистрации
  аккаунта, приложение отступает назад до двух пустых месяцев подряд, пол 2010-01-01, не
  больше 20 лет (PROBE_LIMIT 240); лоадер недоступен → последние 60 месяцев без ошибки; режим
  не гарантирует «все чеки» — только то, что отдаёт X5 (покупки до регистрации бывают —
  формулировка из sync.js: не врать «вся история»); поле глубины в этом режиме отключается.
- «Версия логики»: x5-2026-12-09-purchase-type; расхождение баннер — обновить приложение;
  templateRev cfea7b0/1.7.9 в настройках — диагностика устаревшей копии assets (syncTemplate
  предупреждает при отставании/грязном дереве репо расширения).

---

## 16. Фазы и порядок (v1.0 + правки da24ac2; часы — ОЦЕНКА, не план работ)

| Фаза | v1.0 содержание | Правка da24ac2 | Оценка |
|---|---|---|---|
| 0. Контракт+golden | репо+структура, fixture/golden закоммичены, wrapper с фейковым JSON грузится в эмуляторе (без сети/X5 — «рисует мусорные данные правильно») |    fixture/golden ПЕРЕГЕНЕРИРОВАТЬ из cfea7b0 (encode в run_tests — пайплайн тот же; Этап 3 не
    трогал make_fixture.js/x5node/decode.js/normalize.js — fixture-сет не изменился, перегон
    нужен при будущем коммите, тронувшем их); PR `export {buildData}` в репо расширения (одна
    строка loader.js) либо запасной Node-хернес (fake-indexeddb); wrapper + `__X5_META__`
    (templateRev cfea7b0/1.7.9); syncTemplate: inputs на копию + предупреждение об отставании/грязном
    дереве расширения, якорь wrapper по тегу script | 6–8 ч |
| 1. Нативные экраны | LoginActivity (WebView+cookie+ESP, CCT), SyncActivity (прогресс, «Обновить», авто-открытие, settings depth/wipe/version), DashboardActivity (§8) | + чекбокс «Вся история» (meta.whole_history, depth disabled parity options.js), probe-фаза «Подготовка…» (month "…") в прогрессе, баннер logicVersion нативный из Room (main.js не трогать), Settings: templateRev+logicVersion | 10–12 ч |
| 2. Room+синк | v1.0 (upsert не REPLACE, refresh-ветка 202/redirect, гейт ±0.05, частичный месяц 60с, точные маркеры+хвост 12 строк, прогресс meta) | receipts.purchase_type (NULL семантика!), meta.creation_month/whole_history; шаг 1 переписан: LOADER_URL+заголовки портировать буквально, parseCreationMonth (regex+валидация), historyStart walk 2 пустых/пол/240, fallback 60 мес без падения, probe ошибки не роняют и не тревожат, month "…" прогресс | 12–16 ч (+4) |
| 3. Декод Kotlin | порт turbo-stream + normalize + 23 категории + golden §12 (decode/buildData/cat23/месяцы/баллы/redirect) | + isDelivery (терпимый regex, null→false — не «нормализовать» offline), purchaseType без дефолта, probe/вся-история JUnit-копии двух atest'ов run_tests (from==2025-10-01, loaderCalls==1, 2025-07 не запрашивается, countAll==1; fallback 60 мес loaderAttempts==1), parseCreationMonth, monthRanges строковые (ловушка года), офлайн ДО живого прогона | 10–14 ч (+2) |
| 4. buildData+CSV | §7 контракт (пересчёт категорий при сборке, series-правила, anomalies порт), CsvExport (§10) | + receipts[].del (isDelivery единая, не хранить в Room), CSV «Тип чека» позиция 5 (1:1 csvExport da24ac2), нативный pt-фильтр Room == main.js state.pt — golden §12.8, замер buildData 60 мес на слабом устройстве (>2с → предрасчёт WorkManager+JSON meta.last_dashboard_json, §3.2 golden не отменяется) | 8–10 ч (+1) |
| 5. Правки шаблона | §9.1-9.5 (CSV скрыть, «попап»→«экран Синхронизация» по assets-копии, input 120px@480 + скрыть «Точку», resize-listener, тап-таргеты 44dp) | валидны поверх da24ac2 (diff их не трогал); #pt select уже в разметке — «добавить фильтр» не нужно; «Тип чека» уже в csvExport расширения — натив только догоняет (§10) | 4–6 ч |
| 6. Ночная схема | v1.0 (WorkManager 6ч/flex 30м/constraints, окно 09–21 МСК, очередь+09:05, ротация 256/128 close→move, 429) | без изменений | 6–8 ч |
| 7. Релиз+приёмка | CI (test/lint/assembleDebug, тег→gh release APK+notes), README §15, приёмка §14 v1.0 (14 пунктов, скриншоты) | templateRev cfea7b0/1.7.9 в wrapper+§17; README разделы тип чека/вся история/версия логики; приёмка 17 пунктов (12 v1.0 + 5 da24ac2: фильтр pt+KPI+бейдж, CSV тип чека байт-в-байт, вся история probe/fallback/«Подготовка…»/creation_month не врёт, logicVersion баннер x5-2026-12-09-purchase-type, 35/35 сверка прогона до живого) | 6–8 ч |

Итого: v1.0 62–82 ч + da24ac2 ≈ +7 ч → ~70–90 ч. Критический путь: Фаза 3 зелёная (включая
probe-копии, isDelivery, parseCreationMonth, golden buildData после `export {buildData}`) →
Фаза 2 живой прогон (§14 п.1-2, 15-17) → параллельно 5/6. Расхождение порта на любом шаге →
§3.2 (эталон на том же входе — golden делает это автоматическим).

## 17. Открытые решения (закрыть до Фазы 1; значения da24ac2 вписаны)

- [ ] Устройство (п.0 §14): модель/API/GMS → WorkManager-ограничения (без GMS заложено) +
  проверка HARICA системного стора (§14 п.10: если HARICA уже в сторе — fallback не срабатывал
  ни разу, зафиксировать в nightly.log при первом живом синке).
- [ ] Подпись APK: unsigned+adb (по умолчанию) vs keystore GH secret
  (ANDROID_KEYSTORE/ANDROID_KEY_PASSWORD/ANDROID_KEYSTORE_PASSWORD, jarsigner в CI).
- [ ] kotlinx.serialization vs JSONObject для §7 — зафиксировать в §2.
- [ ] app version 1.0.0; LOGIC_VERSION = `x5-2026-12-09-purchase-type`; следующий бамп логики в
  эталоне — синхронно в трёх местах: Python, extension normalize.js (уже
  x5-2026-12-09-purchase-type), Kotlin Normalize.kt + wrapper templateRev (пара коммитов §13:
  правка template.html → prepare.js → copy assets → коммит пары — дисциплина, уже живущая
  между template.html/template.extension.html/main.js расширения).
- [ ] Расширение: `git -C extension pull --ff-only` перед правками §9 (репо живой: в сессии
  f5a35c8→da24ac2→cfea7b0 одним днём — cfea7b0 подтянут ff-only в этой сессии, +49 строк только
  sync.js+tests; грязное дерево — стоп); текущий templateRev `cfea7b0/1.7.9` (обновлять при
  каждом коммите расширения, §13; manifest не бампался — version-якорь 1.7.9 держится).
- [ ] extension-side: `export { buildData }` (одна строка loader.js) для golden — по умолчанию
  да; запасной Node-хернес fake-indexeddb (§12), если PR отклонят.
- [ ] Аномалии на устройстве (решение v1.0 подтверждено автономностью телефона). Замер Фазы 4:
  T>2с на 60 мес → предрасчёт в WorkManager + JSON meta.last_dashboard_json, §3.2 golden не
  отменяется (предрасчёт тоже сравнивается с эталоном на том же входе).

## 18. Трассировка «ловушка → где учтено» (v1.0 + пометки da24ac2)

Таблица v1.0 (22 строки) остаётся: CSP MV3 (§8 инлайн ДАННЫХ до main.js допустим — нет CSP
meta в assets; инлайн КОДА запрещён; §9 правки через template.html→prepare; §15 «не добавлять
CSP meta»); getURL/baseURL file:///android_asset/www/ (§8); частичный провал не исключение
(§11.5, §12 probe-копия, §14.7); UX первого запуска (§4, §14.1-2,15); границы месяца
Date.UTC(y,m,0) не 1-индекс (§11.1, §12.4); упаковка Windows/manifest в корне (§13 примечание —
APK не ручной zip, manifest внутри); релиз приватный+документация=приёмка, tag vX.Y.Z, notes
(§13, §15); TLS HARICA цепочка системный→бандл harica.pem, не CERT_NONE (§11.9, §14.10); сессия
202+redirect dict, /auth/refresh 302 норма, retry один, «нужен свежий логин» честно (§11.6,
§14.1); разовый отказ апстрима 60с одна попытка (§11.5, §12 probe-фаллбек: 60 мес без падения);
не классифицировать по «cookie», точные маркеры, хвост 12 строк (§11.7); ротация после
закрытия файла (shutil.move открытого падает, `except OSError: pass` глотает — на Android
паттерн тот же, тест §12.10 ловит именно это), 256КБ лог/128КБ очередь, одна архивная копия
(§11.10, §14.12); окно 09–21 + очередь + 09:05 дайджест, три прогона, успех=тишина (§2,
§11.11, §14.9); аномалия по сырому чеку (0,29₽ пиво; 583,92₽=8×72,99) → §7 (anomalies порт как
есть, «Самое дорогое»=qty×цена), §14.5 (тап по строке — состав виден), §3.3 пороги; баллы ×10,
бонусные чеки реальная цена (unitPrice+pts), исключены из истории цен, «сэкономлено»=промо,
«сальдо≠баланс» → §7 series, §10 колонки, §15 таблица семантики, §12.5; SUM(nds) NULL /
nested-table email — снято с контроля (источник один, email-слоя в приложении нет никогда);
длинные названия+дрейф → нормализация uppercase+срез СТМ-маркеров перед «тот же товар»
(§3.3, §12 категорийный golden включает группировку); cookie не в открытом виде, из нативного
X5 не доставать (§2 ESP, §11.8 CookieJar из памяти, §15 приватность); расхождение
порта→эталон на том же входе (§3.2, §12 golden buildData после `export {buildData}`, §17
предрасчёт не отменяет golden); hermes gateway/STT из памяти — нерелевантно проекту,
не тащить (v1.0).
- «первая страница истории: isNewData=true вместо page=0» (cfea7b0; sync.js:57-64, 302; живой
  замер X5 — ответы байт-в-байт, разница только эхо-флаг в ответе) → §11.2 (порт буквально:
  page 0 шлёт `{isNewData:"true", type:"receipts", from, to, codeTc}` без параметра page;
  эхо-флаг из ответа порт игнорирует — sync.js:59; `x-remix-response` на POST измерен инертным
  и не добавляется — в отличие от GET-лоадера §11.1, где он часть буквально портированных
  заголовков), §1 п.3 parity-набор (тот же стаб-файл, та же входная точка, тот же выход —
  §3.2 механика), header-якоря isNewData/page===0, §5 (wrapper-якорь «≈382» не сдвинут — Этап 3
  строки шаблона не трогал), templateRev cfea7b0/1.7.9 (§8 wrapper, §14.16, §17 чекбокс);
  manifest 1.7.9 не бампался — LOGIC_VERSION прежний (транспорт, не семантика нормализации);
  §7 контракт buildData и §9 правки не сдвинулись (cfea7b0 тронул только sync.js+tests —
  перепроверено `git show --stat cfea7b0`: 2 файла, +49/−0).

Обновления и добавления da24ac2:
- «29 офлайн-тестов (v1.0)» → «по note da24ac2 — 35; сверять прогоном node tests/run_tests.js
  (async — fake-indexeddb); новые наборы: isDelivery-терпимость, parseCreationMonth (1999/13),
  вся-история probe (from 2025-10-01, loaderCalls==1, 2025-07 не запрашивается, countAll==1 —
  идемпотентность перезаписи месяцев fixture'ом НЕ REPLACE), fallback 60 мес без падения» →
  §1 п.3, §12 (JUnit-копии стаба как fixture-файл — та же входная точка, §3.2 механика),
  §14.17 (сверка 35/35 до живого прогона), §16 Фаза 3 (+2ч).
- «v1.7.9 hardcode в syncTemplate (v1.0)» → заменено: syncTemplate inputs на копию репо +
  предупреждение сборки об отставании/грязном дереве расширения; wrapper несёт templateRev из
  git rev-parse + manifest (cfea7b0/1.7.9 сейчас) — диагностика старины assets, не ошибка
  сборки; дисциплина пары коммитов (§13, §17); cfea7b0 подтверждает направление: коммит
  пришёл в тот же день и был втянут ff-only в этой сессии, дерево осталось чистым.
- «golden buildData: скрипт вызовет buildData» (v1.0 — не работало: функция не экспортируется;
  diff da24ac2 не добавил экспорт) → исправлено: PR `export {buildData}` (одна строка loader.js,
  test-only, поведение/LOGIC_VERSION не трогаются) + gen_android_golden.js →
  builddata-golden.json включая del=false по fixture без purchaseType; запасной Node-хернес
  fake-indexeddb (§12, §13, §17).
- «терпимость isDelivery (значения X5 не документированы; offline — не доставка; старые синки
  без поля не теряются фильтром „магазин")» → §1 п.1, §2 (purchase_type NULL-семантика, не
  дефолт в normalize), §6 (del не в Room — единая функция в BuildData И CsvExport), §9.3 (#pt
  уже в разметке, нативный picker), §11.3 (normalize хранит как есть), §12 (копия теста
  run_tests + CSV golden pt=delivery==расширение), §14.13-14 (живой фильтр+бейдж+KPI, CSV
  байт-в-байт), §15 раздел «Тип чека».
- «вся история: probe от creationDate до двух пустых, HISTORY_FLOOR 2010-01-01/PROBE_LIMIT 240,
  remix-заголовки лоадера буквально, fallback 60 мес без падения, прогресс „Подготовка…"» →
  §11.1 (все буквы: LOADER_URL, parseCreationMonth, walk 2 пустых подряд/пол/240, fallback,
  month "…"), §4 (UX: чекбокс depth disabled parity options.js, «Подготовка…»), §12 (JUnit-копии
  двух atest'ов run_tests с fixture-файлом стаба — та же входная точка, тот же выход;
  расхождение→§3.2), §13 (заголовки портировать буквально — не выдумывать: remix-ответ может
  требовать их именно на лоадере), §14.15 (живой: creation_month не врёт при fallback, probe-сбой
  не тревога, повторный probe один раз — loaderCalls в логе), §15 «Вся история» (честно: не
  гарантирует все чеки — что отдаст X5; покупки до регистрации бывают), §16 Фаза 2 (+4ч).
- «строки дрейфуют между коммитами расширения (da24ac2 +5 строк шаблона)» → привязка по символу
  (grep-якоря в шапке: isDelivery/LOGIC_VERSION/LOADER_URL/parseCreationMonth/historyStart/
  monthHasReceipts/PROBE_*/getHistoryMode/allHistory), wrapper-инъекция по тегу
  `<script src="main.js">`, не по строке 377 (f5a35c8) / ≈382 (da24ac2), §9 селекторы не строки,
  §17 «git pull --ff-only перед правками §9, грязное дерево — стоп» (репо живой).
- «email-слой / nested-table / SUM(nds) NULL» — по-прежнему снято с контроля (источник один —
  JSON x5; email-слоя в приложении нет никогда).
- README расширения da24ac2 (свежий на момент v1.1; после cfea7b0 — сверить `git -C extension
  show cfea7b0:README.md` перед написанием §15, репо живой) — источник установочных разделов (Chrome/Yandex/Brave
  unpacked, автообновление 6ч, семантика, таблица ошибок) для README приложения §15 (адаптирован
  под sideload/нативные экраны — копия не README расширения: у приложения нет попапа/магазинов).
- extension repo факт-якорь: коммиты пришли в тот же день (f5a35c8 18:22 → da24ac2 в сессии);
  перед каждой правкой §9 — `git -C extension pull --ff-only` + чистое дерево; расхождение
  wrapper templateRev против копии — предупреждение сборки §13 (не тихая устаревшая копия).