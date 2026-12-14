/* app.js — навигация и склейка UI с нативной оболочкой (window.X5App).
 *
 * Под-экраны (Наблюдения) и штора фильтров сделаны через history.pushState:
 * системная кнопка «Назад» закрывает сначала их (MainActivity → webView.goBack).
 * Переключение вкладок — replaceState, чтобы не засорять историю.
 *
 * КОНТРАКТ ДАННЫХ: сейчас все цифры на экранах — демонстрационные, из макета.
 * Как подключить реальные данные — см. ext/README.md (рендер из IndexedDB).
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
    if (!st) { text.textContent = 'демо-режим'; dot.className = 'dot'; return; }
    // вход не подтверждён — показываем демо, а не «всё синхронно»
    if (!window.X5.hasSession()) {
      text.textContent = 'демо-данные · нужен вход';
      dot.className = 'dot';
      return;
    }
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
    info.innerHTML = (st.status === 'running'
      ? 'Синхронизация идёт' + (st.monthsTotal ? ': месяц ' + st.monthsDone + ' из ' + st.monthsTotal : '')
      : 'Последний синк: ' + fmtAgo(st.lastRun)) + msg +
      '<br><span style="color:var(--mut);font-size:11.5px">фоновый режим — каждые 6 часов (WorkManager)</span>';
  }

  function refreshLoginState() {
    var el = document.getElementById('loginState');
    var btnLogin = document.getElementById('btnLogin');
    var btnLogout = document.getElementById('btnLogout');
    if (!window.X5.native) {
      el.textContent = 'демо-режим (нет нативной оболочки)';
      btnLogout.hidden = true;
      return;
    }
    var ok = window.X5.hasSession();
    el.textContent = ok
      ? '✓ вход выполнен — сессия X5 активна'
      : 'не выполнен вход — на экранах демонстрационные данные';
    el.style.color = ok ? 'var(--ok)' : '';
    btnLogin.hidden = ok;      // вошёл — прячем «Войти», показываем «Выйти»
    btnLogout.hidden = !ok;
  }

  /* ---------- баннер демо-режима на Обзоре ---------- */
  function updateDemoBar() {
    var bar = document.getElementById('demoBar');
    if (!bar) return;
    var show = window.X5.native && !window.X5.hasSession();
    bar.hidden = !show;
  }

  /* ---------- кнопки экрана «Ещё» ---------- */
  document.getElementById('btnSync').addEventListener('click', function () {
    if (window.X5App) window.X5App.syncNow();
    else console.log('[demo] syncNow');
  });

  document.getElementById('btnLogin').addEventListener('click', function () {
    if (window.X5App) window.X5App.openLogin();
  });

  document.getElementById('btnLogout').addEventListener('click', function () {
    if (!confirm('Выйти из X5 Клуба? Локальные данные аналитики останутся на устройстве.')) return;
    if (window.X5App) window.X5App.logout();
  });

  document.getElementById('demoBarLogin').addEventListener('click', function () {
    if (window.X5App) window.X5App.openLogin();
    else updateDemoBar();
  });

  document.getElementById('btnCsv').addEventListener('click', function () {
    var rows = [['дата', 'магазин', 'точка', 'позиций', 'сумма']];
    document.querySelectorAll('#recs .rec').forEach(function (rec) {
      var dt = rec.querySelector('.dt').textContent;
      var sum = rec.querySelector('.sum').textContent;
      var tags = rec.querySelectorAll('.tag');
      var place = tags.length ? tags[0].textContent : '';
      rows.push([dt, rec.querySelector('.r2 span').textContent, place, tags.length, sum]);
    });
    var csv = '\ufeff' + rows.map(function (r) { return r.join(';'); }).join('\n');
    if (window.X5App) window.X5App.exportCsv('x5-receipts.csv', csv);
    else console.log('[demo] CSV:\n' + csv);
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
  window.__onResume = function () {
    checkOnboarding();
    refreshLoginState();
    updateDemoBar();
    refreshSyncPill();
  };

  checkOnboarding();
  refreshLoginState();
  updateDemoBar();
  refreshSyncPill();
  setInterval(refreshSyncPill, 20000);
})();
