/* app.js — навигация и склейка UI с нативной оболочкой (window.X5App).
 *
 * Под-экраны (Наблюдения) и штора фильтров сделаны через history.pushState:
 * системная кнопка «Назад» закрывает сначала их (MainActivity → webView.goBack).
 * Переключение вкладок — replaceState, чтобы не засорять историю.
 *
 * Данные — реальные чеки пользователя из IndexedDB (x5spend): их кладёт синк
 * (ext/logic/sync.js через sync-core.js), рендерят ext/dashboard/app-reader.js
 * («Чеки») и analytics.js (Обзор/Расходы/Цены/Наблюдения). Фильтры — filters.js:
 * штора, поиск и сегменты меняют общее состояние, все экраны пересчитываются.
 *
 * Классический скрипт выполняется раньше ESM-модулей (filters.js, analytics.js),
 * поэтому связка с ними — по DOMContentLoaded / window.X5Filters guard.
 */
(function () {
  'use strict';

  var TABS = ['overview', 'spend', 'prices', 'receipts', 'more'];
  var currentTab = 'overview';
  var currentSub = null; // 'insights' | 'sheet' | null

  function plural(n, f) { var a = Math.abs(n) % 100, b = a % 10; return a > 10 && a < 20 ? f[2] : b > 1 && b < 5 ? f[1] : b === 1 ? f[0] : f[2]; }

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
    try { localStorage.setItem('x5-last-tab', id); } catch (e) {}
    history.replaceState({ tab: id }, '', location.pathname);
  }

  function openSub(id) { // 'insights' | 'sheet' | 'overview' (возврат к обзору)
    if (id === 'overview') {
      // «← назад к обзору» в под-экране Наблюдений: закрываем под-экран и
      // показываем вкладку «Обзор» (раньше ссылка была мёртвой — только pushState)
      if (currentSub === 'insights') {
        closeSub();
      } else {
        currentSub = null;
        showTab('overview');
      }
      return;
    }
    currentSub = id;
    if (id === 'insights') {
      document.querySelectorAll('.scr').forEach(function (s) { s.classList.remove('on'); });
      document.getElementById('scr-insights').classList.add('on');
    } else if (id === 'sheet') {
      document.getElementById('veil').hidden = false;
      document.getElementById('sheet').hidden = false;
      refreshApplyCounter();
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

  /* ---------- сегменты периода («Расходы»/«Цены»): 30/90/365/Всё → фильтры ---------- */
  document.querySelectorAll('.seg[data-seg="days"]').forEach(function (seg) {
    seg.addEventListener('click', function (e) {
      var b = e.target.closest('b');
      if (!b || !b.dataset.days) return;
      var days = b.dataset.days === 'all' ? 'all' : parseInt(b.dataset.days, 10);
      if (window.X5Filters) X5Filters.apply({ days: days, month: 'all' });
      syncPeriodPaint();
    });
  });

  /* сегменты без данных (например, глубина истории) — только класс .on */
  document.querySelectorAll('.seg:not([data-seg]), .seg2').forEach(function (s) {
    s.querySelectorAll('b').forEach(function (b) {
      b.addEventListener('click', function () {
        s.querySelectorAll('b').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
      });
    });
  });
  /* «Лидеры роста/падения» на «Ценах» — управляет analytics.js; здесь только
     единая подсветка, реальный пересчёт — слушатель в analytics.js */

  function syncPeriodPaint() {
    if (!window.X5Filters) return;
    var days = X5Filters.state.days;
    document.querySelectorAll('.seg[data-seg="days"] b').forEach(function (b) {
      var v = b.dataset.days === 'all' ? 'all' : parseInt(b.dataset.days, 10);
      b.classList.toggle('on', v === days);
    });
    document.querySelectorAll('#sheet [data-group="period"] .chip').forEach(function (c) {
      var v = c.dataset.days === 'all' ? 'all' : parseInt(c.dataset.days, 10);
      c.classList.toggle('on', v === days);
    });
  }

  /* ---------- глубина истории (12/24/36/60) — выбор уходит в синк ---------- */
  try {
    var savedMonths = parseInt(localStorage.getItem('x5-sync-months'), 10);
    if (!isNaN(savedMonths) && savedMonths >= 12 && savedMonths <= 60) window.__x5SyncMonths = savedMonths;
    else window.__x5SyncMonths = 12;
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

  /* «Вся история — с первой покупки»: уходит в синк (localStorage x5-sync-all),
     приоритетнее выбора глубины. Побежит, если бэкпорт истории включён. */
  var ckAll = document.getElementById('ckAll');
  try { if (localStorage.getItem('x5-sync-all') === '1') ckAll.classList.add('on'); } catch (e) {}
  ckAll.addEventListener('click', function () {
    ckAll.classList.toggle('on');
    try { localStorage.setItem('x5-sync-all', ckAll.classList.contains('on') ? '1' : '0'); } catch (e) {}
  });

  /* «Тёмная тема» — системная (prefers-color-scheme в CSS), чекбокс — только
     информационный, состояние не влияет. «Помнить последнюю вкладку» — реально
     помнит: showTab пишет x5-last-tab, здесь восстанавливаем при старте. */
  document.querySelectorAll('.ck[data-toggle]').forEach(function (ck) {
    try {
      if (ck.dataset.toggle === 'remember' && localStorage.getItem('x5-remember-tab') !== '0') ck.classList.add('on');
      if (ck.dataset.toggle === 'remember' && localStorage.getItem('x5-remember-tab') === '0') ck.classList.remove('on');
    } catch (e) {}
    ck.addEventListener('click', function () {
      ck.classList.toggle('on');
      if (ck.dataset.toggle === 'remember') {
        try { localStorage.setItem('x5-remember-tab', ck.classList.contains('on') ? '1' : '0'); } catch (e) {}
      }
    });
  });
  (function restoreTab() {
    try {
      var remember = localStorage.getItem('x5-remember-tab') !== '0';
      var last = localStorage.getItem('x5-last-tab');
      if (remember && last && TABS.indexOf(last) !== -1 && last !== 'overview') showTab(last);
    } catch (e) {}
  })();

  /* ---------- чеки: раскрытие состава ---------- */
  /* Делегированный обработчик живёт в app-reader.js (динамический список);
     статичного обработчика на .rec больше нет — раньше он вешался на элементы,
     которых в разметке нет, и был мёртвым кодом. */

  /* ---------- поиск по чекам и позициям ---------- */
  var srchTimer = null;
  document.getElementById('srchInput').addEventListener('input', function (e) {
    clearTimeout(srchTimer);
    var v = e.target.value;
    srchTimer = setTimeout(function () {
      if (window.X5Filters) X5Filters.apply({ q: v });
      paintFiltersPill();
    }, 160);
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
    if (window.X5Filters) X5Filters.reset();
    document.getElementById('srchInput').value = '';
    syncPeriodPaint();
    refreshApplyCounter();
  });

  /* чипы шторы пишут в общее состояние; «Показать N чеков» — живой счётчик */
  document.querySelectorAll('#sheet .chipr').forEach(function (row) {
    row.addEventListener('click', function (e) {
      var chip = e.target.closest('.chip');
      if (!chip) return;
      row.querySelectorAll('.chip').forEach(function (c) { c.classList.remove('on'); });
      chip.classList.add('on');
      if (window.X5Filters) {
        if (chip.dataset.days) X5Filters.apply({ days: chip.dataset.days === 'all' ? 'all' : parseInt(chip.dataset.days, 10), month: 'all' });
        if (chip.dataset.pt) X5Filters.apply({ pt: chip.dataset.pt });
        if (chip.dataset.cat !== undefined) X5Filters.apply({ cat: chip.dataset.cat });
      }
      syncPeriodPaint();
      refreshApplyCounter();
    });
  });

  function refreshApplyCounter() {
    var el = document.getElementById('filterApply');
    if (!el) return;
    var n = window.X5Analytics && typeof window.X5Analytics.count === 'function' ? window.X5Analytics.count() : 0;
    el.textContent = 'Показать ' + n + ' ' + plural(n, ['чек', 'чека', 'чеков']);
  }

  /* плашка «Фильтры · N» и активные чипы над реестром — из общего состояния */
  function paintFiltersPill() {
    if (!window.X5Filters) return;
    var n = X5Filters.activeCount();
    document.getElementById('filtersPill').textContent = 'Фильтры · ' + n;
    var box = document.getElementById('activeChips');
    if (!box) return;
    var chips = X5Filters.activeChips();
    box.innerHTML = chips.map(function (c) {
      return '<span class="chip on x" data-kill="' + c.k + '">' + X5Filters.esc(c.t) + ' ×</span>';
    }).join('');
    box.querySelectorAll('[data-kill]').forEach(function (el) {
      el.addEventListener('click', function () {
        var k = el.dataset.kill;
        if (!window.X5Filters) return;
        if (k === 'q') { document.getElementById('srchInput').value = ''; X5Filters.apply({ q: '' }); }
        if (k === 'days') X5Filters.apply({ days: 'all' });
        if (k === 'month') X5Filters.apply({ month: 'all' });
        if (k === 'pt') X5Filters.apply({ pt: 'all' });
        if (k === 'cat') X5Filters.apply({ cat: 'all' });
        syncPeriodPaint();
      });
    });
  }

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
    // ре-рендер «Чеков» и аналитики при переходе синка в конечное состояние
    // (список строится из IndexedDB, а не ждёт перезагрузки/__onResume);
    // в headless-контексте синка window.X5Reader нет — guard.
    if (statusNow !== 'running' && statusNow !== lastSyncStatus) {
      if (window.X5Reader && typeof window.X5Reader.render === 'function') window.X5Reader.render();
      if (window.X5Analytics && typeof window.X5Analytics.reload === 'function') window.X5Analytics.reload();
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
    if (window.X5Analytics) window.X5Analytics.reload();
  };

  /* модули filters.js/analytics.js — ESM, исполняются после классических
     скриптов: подписываемся на их появление для первичной синхронизации UI */
  function bindModules() {
    if (!window.X5Filters) return false;
    X5Filters.on(function () {
      paintFiltersPill();
      syncPeriodPaint();
    });
    syncPeriodPaint();
    paintFiltersPill();
    return true;
  }
  if (!bindModules()) {
    var modTimer = setInterval(function () { if (bindModules()) clearInterval(modTimer); }, 100);
    setTimeout(function () { clearInterval(modTimer); }, 8000);
  }

  checkOnboarding();
  refreshLoginState();
  refreshSyncPill();
  window.__x5RefreshSync = function () { refreshSyncPill(); };
  setInterval(refreshSyncPill, 60000);
})();
