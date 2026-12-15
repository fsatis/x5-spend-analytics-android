/* app.js — навигация и склейка UI с нативной оболочкой (window.X5App).
 *
 * Под-экраны (Наблюдения) и штора фильтров сделаны через history.pushState:
 * системная кнопка «Назад» закрывает сначала их (MainActivity → webView.goBack).
 * Переключение вкладок — replaceState, чтобы не засорять историю.
 *
 * Данные на экранах — реальные чеки пользователя из IndexedDB (x5spend): их кладёт синк
 * (ext/logic/sync.js через sync-core.js) и рендерит ext/dashboard/app-reader.js.
 * Демо-данных больше нет: пустое хранилище — честное «Чеков пока нет», а не демо-накладка.
 */
(function () {
  'use strict';

  var TABS = ['overview', 'spend', 'prices', 'receipts', 'more'];
  var currentTab = 'overview';
  var currentSub = null; // 'insights' | 'sheet' | null

  /* ---------- навигация ---------- */
  function showTab(id) {
    currentTab = id;
    currentSub = null;
    document.querySelectorAll('.scr').forEach(function (s) { s.classList.remove('on'); });
    var scr = document.getElementById('scr-' + id);
    if (scr) scr.classList.add('on');
    document.querySelectorAll('#bnav .bn').forEach(function (b) {
      b.classList.toggle('on', b.dataset.scr === id);
    });
    history.replaceState({ tab: id }, '', location.pathname);
  }

  function openSub(id) { // 'insights' или 'sheet'
    currentSub = id;
    if (id === 'insights') {
      document.querySelectorAll('.scr').forEach(function (s) { s.classList.remove('on'); });
      document.getElementById('scr-insights').classList.add('on');
    } else if (id === 'sheet') {
      document.getElementById('veil').hidden = false;
      document.getElementById('sheet').hidden = false;
    }
    history.pushState({ sub: id }, '', location.pathname);
  }

  function closeSub() {
    if (currentSub === 'insights') {
      document.getElementById('scr-insights').classList.remove('on');
    } else if (currentSub === 'sheet') {
      document.getElementById('veil').hidden = true;
      document.getElementById('sheet').hidden = true;
    }
    currentSub = null;
    showTab(currentTab); // восстановить активную вкладку
  }

  window.addEventListener('popstate', function (e) {
    if (currentSub) closeSub();
    else if (e.state && e.state.tab && e.state.tab !== currentTab) showTab(e.state.tab);
    else showTab(currentTab);
  });

  document.querySelectorAll('#bnav .bn').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.dataset.scr); });
  });

  document.querySelectorAll('[data-nav]').forEach(function (el) {
    el.addEventListener('click', function () { openSub(el.dataset.nav); });
  });

  /* ---------- сегменты, чекбоксы, чипы ---------- */
  function bindSeg(container, cb) {
    container.querySelectorAll('b').forEach(function (b) {
      b.addEventListener('click', function () {
        container.querySelectorAll('b').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        if (cb) cb(b);
      });
    });
  }
  document.querySelectorAll('.seg, .seg2').forEach(function (s) { bindSeg(s); });

  /* ---------- глубина истории (12/24/36/60) — выбор уходит в синк ---------- */
  try {
    var savedMonths = parseInt(localStorage.getItem('x5-sync-months'), 10);
    if (!isNaN(savedMonths) && savedMonths >= 12 && savedMonths <= 60) window.__x5SyncMonths = savedMonths;
  } catch (e) {}
  document.getElementById('depthSeg').addEventListener('click', function (e) {
    var b = e.target.closest('b');
    if (!b) return;
    var n = parseInt(b.textContent.replace(/\D+/g, ''), 10);
    if (!isNaN(n) && n >= 12 && n <= 60) {
      window.__x5SyncMonths = n;
      try { localStorage.setItem('x5-sync-months', String(n)); } catch (e) {}
    }
  });

  document.querySelectorAll('.ck[data-toggle], .ck#ckAll').forEach(function (ck) {
    ck.addEventListener('click', function () { ck.classList.toggle('on'); });
  });

  /* ---------- чеки: раскрытие состава ---------- */
  document.querySelectorAll('#recs .rec').forEach(function (rec) {
    rec.addEventListener('click', function (e) {
      if (e.target.closest('.item')) return;
      rec.classList.toggle('open');
    });
  });

  /* ---------- штора фильтров ---------- */
  document.getElementById('filtersPill').addEventListener('click', function () { openSub('sheet'); });
  document.getElementById('veil').addEventListener('click', function () {
    if (currentSub === 'sheet') history.back();
  });
  document.getElementById('filterApply').addEventListener('click', function () {
    if (currentSub === 'sheet') history.back();
  });
  document.getElementById('filterReset').addEventListener('click', function () {
    document.querySelectorAll('#sheet .chipr').forEach(function (row) {
      row.querySelectorAll('.chip').forEach(function (c) { c.classList.remove('on'); });
    });
  });
  document.querySelectorAll('#sheet .chipr').forEach(function (row) {
    row.addEventListener('click', function (e) {
      var chip = e.target.closest('.chip');
      if (!chip) return;
      row.querySelectorAll('.chip').forEach(function (c) { c.classList.remove('on'); });
      chip.classList.add('on');
    });
  });

  /* ---------- статус синка ---------- */
  function fmtAgo(ts) {
    if (!ts) return 'ещё не было';
    var min = Math.round((Date.now() - ts) / 60000);
    if (min < 1) return 'только что';
    if (min < 60) return min + ' мин назад';
    var h = Math.round(min / 60);
    if (h < 24) return h + ' ч назад';
    return Math.round(h / 24) + ' дн назад';
  }

  function refreshSyncPill() {
    var pill = document.getElementById('syncPill');
    var text = document.getElementById('syncPillText');
    var dot = pill.querySelector('.dot');
    var st = window.X5.syncState();
    var statusNow = st ? st.status : 'none';
    // ре-рендер «Чеков» при переходе синка в конечное состояние (после «Обновить сейчас»
    // список строится из IndexedDB, а не ждёт перезагрузки/__onResume);
    // в headless-контексте синка window.X5Reader нет — guard.
    if (statusNow !== 'running' && statusNow !== lastSyncStatus) {
      if (window.X5Reader && typeof window.X5Reader.render === 'function') window.X5Reader.render();
      if (lastSyncStatus === 'running' && typeof window.X5App !== 'undefined' && typeof window.X5App.toast === 'function') {
        var t = st.status === 'ok' ? 'Синхронизация завершена' : 'Синхронизация не удалась';
        var m = st.message ? ' — ' + st.message : '';
        window.X5App.toast(t + m + (st.status === 'ok' ? ' · данные в «Чеках»' : ''));
      }
    }
    lastSyncStatus = statusNow;
    if (!st) { text.textContent = 'без нативного синка'; dot.className = 'dot'; return; }
    if (st.status === 'running') {
      text.textContent = 'синк: ' + (st.message || 'идёт') +
        (st.monthsTotal ? ' (' + st.monthsDone + '/' + st.monthsTotal + ')' : '');
      dot.className = 'dot warn';
    } else if (st.status === 'ok') {
      text.textContent = 'синк ' + fmtAgo(st.lastRun);
      dot.className = 'dot ok';
    } else if (st.status === 'fail') {
      text.textContent = 'синк не удался';
      dot.className = 'dot';
    } else {
      text.textContent = 'синк — ожидание';
      dot.className = 'dot';
    }

    var info = document.getElementById('syncInfo');
    var msg = st.message ? ' · ' + st.message : '';
    var neverRan = !st || (!st.lastRun && st.status !== 'running');
    info.innerHTML = (neverRan
      ? 'Синхронизация ещё не выполнялась — данные не загружены'
      : st.status === 'running'
        ? 'Синхронизация идёт' + (st.monthsTotal ? ': месяц ' + st.monthsDone + ' из ' + st.monthsTotal : '')
        : 'Последний синк: ' + fmtAgo(st.lastRun)) + msg +
      '<br><span style="color:var(--mut);font-size:11.5px">' + (neverRan ? '«Ещё → Обновить сейчас» заберёт историю покупок с x5club.ru · ' : '') + 'фоновый режим — каждые ' + (st && st.nextPeriodicHours != null ? st.nextPeriodicHours : 6) + ' часов (WorkManager)</span>';
  }

  function refreshLoginState() {
    var el = document.getElementById('loginState');
    if (!window.X5.native) { el.textContent = 'демо-режим (нет нативной оболочки)'; return; }
    var ok = window.X5.hasSession();
    el.textContent = ok ? '✓ вход выполнен — сессия x5club.ru активна' : 'не выполнен вход';
    el.style.color = ok ? 'var(--ok)' : '';
  }

  /* ---------- кнопки экрана «Ещё» ---------- */
  document.getElementById('btnSync').addEventListener('click', function () {
    if (window.X5App) window.X5App.syncNow();
    else console.log('[браузер] syncNow');
  });

  document.getElementById('btnLogout').addEventListener('click', function () {
    if (window.X5App && window.X5App.logout) window.X5App.logout();
  });

  document.getElementById('btnLogin').addEventListener('click', function () {
    if (window.X5App) window.X5App.openLogin();
  });

  document.getElementById('btnCsv').addEventListener('click', function () {
    var csv = (window.X5Reader && typeof window.X5Reader.exportCsv === 'function') ? window.X5Reader.exportCsv() : null;
    if (!csv) { console.log('[браузер] CSV: пусто — хранилище не открыто'); return; }
    if (window.X5App) window.X5App.exportCsv('x5-receipts.csv', csv);
    else console.log('[браузер] CSV:\n' + csv);
  });

  document.getElementById('btnErase').addEventListener('click', function () {
    if (!confirm('Стереть все локальные данные аналитики? Вход в X5 Клуб сохранится.')) return;
    if (window.X5App) window.X5App.eraseData();
    else if (navigator.indexedDB && indexedDB.databases) {
      indexedDB.databases().then(function (dbs) {
        dbs.forEach(function (d) { if (d.name) indexedDB.deleteDatabase(d.name); });
      });
    }
  });

  /* ---------- онбординг ---------- */
  function checkOnboarding() {
    var onb = document.getElementById('onb');
    var seen = false;
    try { seen = localStorage.getItem('onb-seen') === '1'; } catch (e) {}
    if (seen) { onb.hidden = true; return; }
    if (!window.X5.native) { onb.hidden = true; return; } // в браузере сразу демо
    if (window.X5.hasSession()) { onb.hidden = true; return; }
    onb.hidden = false;
    document.getElementById('btnOnbLogin').onclick = function () {
      if (window.X5App) window.X5App.openLogin();
    };
    document.getElementById('btnOnbSkip').onclick = function () {
      try { localStorage.setItem('onb-seen', '1'); } catch (e) {}
      onb.hidden = true;
    };
  }

  /* ---------- демо-значок ---------- */
  if (!window.X5.native) document.getElementById('demoBadge').hidden = false;

  /* ---------- lifecycle ---------- */
  var lastSyncStatus = null;
  window.__onResume = function () {
    checkOnboarding();
    refreshLoginState();
    refreshSyncPill();
    if (window.X5Reader) window.X5Reader.render();
  };

  checkOnboarding();
  refreshLoginState();
  refreshSyncPill();
  if (window.X5Reader) window.X5Reader.render();
  window.__x5RefreshSync = function () { refreshSyncPill(); };
  setInterval(refreshSyncPill, 60000);
})();
