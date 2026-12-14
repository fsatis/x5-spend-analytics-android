/* sync-core.js — драйвер синка для headless-страницы (assets/www/sync/sync.html).
 *
 * ЭТО ТОЧКА ИНТЕГРАЦИИ РАСШИРЕНИЯ.
 *
 * Сейчас здесь стоит демонстрационный драйвер: он проверяет, что fetch-мост жив,
 * и кладёт в IndexedDB (db: "x5spend", store: "receipts") тестовую запись.
 *
 * КАК ПОДКЛЮЧИТЬ РЕАЛЬНЫЙ СИНК (подробности — ext/README.md):
 *   1. скопируйте src/logic/*.js и vendor/turbo-stream.mjs из репозитория расширения в assets/www/ext/
 *   2. в runSync() вызывайте ваш sync: тот же код, что в background.js,
 *      запросы к https://x5club.ru/* через обычный fetch — шим в bridge.js
 *      сам отправит их в нативный OkHttp;
 *   3. данные пишите в IndexedDB — origin тот же, что у дашборда
 *      (https://appassets.androidplatform.net), дашборд увидит их сразу.
 *
 * Нативный интерфейс window.X5Sync (добавляет SyncEngine):
 *   X5Sync.progress(done, total, label)  — прогресс по месяцам
 *   X5Sync.done(ok, message)             — завершение (обязательно!)
 *   X5Sync.log(msg)                      — лог в logcat (тег SyncEngine)
 */
(function () {
  'use strict';

  var nativeSync = typeof window.X5Sync !== 'undefined';
  var nativeApp = typeof window.X5App !== 'undefined';

  function progress(done, total, label) {
    if (nativeSync) X5Sync.progress(done, total, label);
    console.log('[sync] ' + done + '/' + total + ' ' + label);
  }

  function done(ok, msg) {
    if (nativeSync) X5Sync.done(ok, msg);
    console.log('[sync] done: ' + msg);
  }

  function log(msg) {
    if (nativeSync) X5Sync.log(msg);
    console.log('[sync] ' + msg);
  }

  /* ---------- IndexedDB: простая обёртка ---------- */
  var DB_NAME = 'x5spend';
  var DB_VERSION = 1;

  function openDb() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('receipts')) db.createObjectStore('receipts', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function put(db, store, value) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(value);
      tx.oncomplete = resolve;
      tx.onerror = function () { reject(tx.error); };
    });
  }

  /* ---------- демонстрационный синк ---------- */
  var DEMO_ENDPOINT = 'https://x5club.ru/'; // корень сайта: ответ 200/302 покажет, что мост и куки живы

  async function runDemoSync() {
    log('старт демо-синка, fetch-мост: ' + (window.X5.native ? 'нативный (OkHttp)' : 'браузерный'));

    progress(0, 3, 'проверка сессии x5club.ru');
    var okResponse = false;
    try {
      var res = await fetch(DEMO_ENDPOINT, { method: 'GET' });
      log('GET ' + DEMO_ENDPOINT + ' → ' + res.status);
      okResponse = res.status > 0 && res.status < 500;
      if (res.status === 401 || res.status === 403) {
        done(false, 'сессия не активна — войдите в X5 Клуб (Экран «Ещё» → Войти)');
        return;
      }
    } catch (e) {
      done(false, 'запрос к x5club.ru не прошёл: ' + e.message);
      return;
    }

    progress(1, 3, 'запись демо-данных в IndexedDB');
    var db = await openDb();
    await put(db, 'meta', { k: 'lastSync', v: Date.now() });
    await put(db, 'receipts', {
      id: 'demo-receipt-1',
      date: new Date().toISOString(),
      store: 'Пятёрочка',
      place: 'Ленинский, 87',
      sum: 643.10,
      items: 11,
      demo: true
    });

    progress(2, 3, 'завершение');
    log('демо-синок прошёл: мост, куки и IndexedDB работают');
    done(true, 'демо-синок: ' + (okResponse ? 'API доступен, мост работает' : 'мост работает'));
  }

  runDemoSync().catch(function (e) {
    done(false, 'необработанная ошибка синка: ' + (e && e.message));
  });
})();
