/* sync-core.js — драйвер синка для headless-страницы (assets/www/sync/sync.html).
 *
 * ТОЧКА ИНТЕГРАЦИИ РАСШИРЕНИЯ v2 (реальный драйвер из рабочего расширения,
 * src/logic/sync.js, портирован в ext/logic/sync.js; схема IndexedDB —
 * ext/logic/store.js, db x5spend v2: receipts keyPath id / items index receipt /
 * meta keyPath k). Обвязка над настоящим sync():
 *   POST https://x5club.ru/lk/history.data (страницы/месяцы/turbo-stream decode)
 *   первая страница — isNewData=true (форма сайта), дальше page=1,2…
 *   мёртвая сессия: 202 + сырой текст с "redirect"/"/auth/" до декодирования
 *   401/403 — куки отвергнуты; 429 — лимит частоты (пауза 2 мин)
 *   режим «вся история»: GET-лоадер creationDate -> назад до двух пустых месяцев
 *   запись receipts + items (DELETE+insert) в IndexedDB общего origin —
 *   дашборд (index.html) рендерит их через ext/dashboard/app-reader.js
 *
 * Нативный интерфейс window.X5Sync (добавляет SyncEngine):
 *   X5Sync.progress(done, total, label)  — прогресс по месяцам
 *   X5Sync.done(ok, message, kind?)         — завершение (обязательно!)
 *   X5Sync.log(msg)                      — лог в logcat (тег SyncEngine)
 */
import { sync, check, X5AuthError } from "../ext/logic/sync.js";

(function () {
  'use strict';

  var nativeSync = typeof window.X5Sync !== 'undefined';

  function progress(done, total, label) {
    if (nativeSync) X5Sync.progress(done, total, label);
    console.log('[sync] ' + done + '/' + total + ' ' + label);
  }

  function done(ok, msg, kind) {
    if (nativeSync) X5Sync.done(ok, msg, kind);
    console.log('[sync] done: ' + msg);
    // ре-рендер «Чеков» после завершения синка, если дашборд в том же контексте
    if (window.X5Reader && typeof window.X5Reader.render === 'function') window.X5Reader.render();
    // чёткое уведомление о завершении в момент самого завершения (headless-контекст без моста — guard)
    if (typeof window.X5App !== 'undefined' && typeof window.X5App.toast === 'function') {
      window.X5App.toast((ok ? 'Синхронизация завершена' : 'Синхронизация не удалась') + ': ' + msg + (ok ? ' · данные в «Чеках»' : ''));
    }
  }

  function log(msg) {
    if (nativeSync) X5Sync.log(msg);
    console.log('[sync] ' + msg);
  }

  /* глубина истории: UI «Ещё → Глубина истории» (12/24/36/60) и чекбокс
     «Вся история» (localStorage x5-sync-all). Чекбокс имеет приоритет:
     история с первой покупки, глубина месяца игнорируется. */
  var allHistory = false;
  try { allHistory = localStorage.getItem('x5-sync-all') === '1'; } catch (e) {}
  var months = (typeof window.__x5SyncMonths === 'number') ? window.__x5SyncMonths : (parseInt(localStorage.getItem('x5-sync-months') || '', 10) || 12);
  if (nativeSync && typeof X5Sync.setMonths === 'function') X5Sync.setMonths(months);

  async function runSync() {
    log('старт синка, fetch-мост: ' + (window.X5 && window.X5.native ? 'нативный (OkHttp)' : 'браузерный') +
      (allHistory ? ', вся история (с первой покупки)' : ', глубина ' + months + ' мес'));
    var r;
    try {
      r = await sync({
        months: months,
        allHistory: allHistory,
        log: log,
        onProgress: function (p) { progress(p.done, p.total, p.month); },
        onAuthError: function (msg) { done(false, 'вход: ' + msg, 'auth'); }
      });
    } catch (e) {
      done(false, 'необработанная ошибка синка: ' + (e && e.message));
      return;
    }
    if (r.authError) { done(false, 'вход: ' + r.authError, 'auth'); return; }
    var total = r.total != null ? r.total : 0;
    var msg = 'синк: ' + r.new + ' новых, ' + r.upd + ' обновлено, всего ' + total +
      (r.partial ? ' · частично (' + r.error + ')' : '');
    if (r.discountSum) msg += ' · скидки ' + Math.round(r.discountSum * 100) / 100;
    if (allHistory) msg += ' · с ' + r.from;
    done(true, msg);
  }

  /* живая проверка доступа без записи данных: одна страница за 45 дней.
     Используется и для диагностики из консоли: window.__x5driver.check() */
  async function runCheck() {
    try {
      var msg = await check();
      log(msg);
      return msg;
    } catch (e) {
      return 'вход не работает: ' + (e && e.message);
    }
  }

  window.__x5driver = { sync: runSync, check: runCheck, done: done };

  runSync().catch(function (e) {
    done(false, 'необработанная ошибка синка: ' + (e && e.message));
  });
})();
