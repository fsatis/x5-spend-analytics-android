/* app-reader.js — рендер «Чеки» из IndexedDB (db x5spend, origin общий с синком).
 *
 * Драйвер синка (sync-core.js, ESM-модуль) пишет receipts+items+meta в тот же
 * origin (appassets.androidplatform.net), что и дашборд — эта страница читает их.
 * Схема (v2): receipts keyPath id / items autoIncrement index receipt / meta keyPath k
 * (та же, что открывает ext/logic/store.js на стороне синка — один источник в store.js).
 */
(function () {
  'use strict';

  var DB_NAME = 'x5spend';
  var DB_VERSION = 2;

  var MONTHS = ['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'];

  function money(v) {
    return (v == null ? 0 : v).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₽';
  }

  function shortDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    if (!m) return iso || '';
    var d = parseInt(m[3], 10), mo = parseInt(m[2], 10);
    return d + ' ' + (MONTHS[mo - 1] || m[2]);
  }

  function openDb() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('receipts')) db.createObjectStore('receipts', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('items')) {
          var s = db.createObjectStore('items', { autoIncrement: true });
          s.createIndex('receipt', 'receiptId');
        }
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function all(db, store) {
    return new Promise(function (resolve, reject) {
      var req = db.transaction(store).objectStore(store).getAll();
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  async function loadAll() {
    var db = await openDb();
    var receipts = await all(db, 'receipts');
    var items = await all(db, 'items');

    var byReceipt = new Map();
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var key = it.receiptId;
      if (!byReceipt.has(key)) byReceipt.set(key, []);
      byReceipt.get(key).push(it);
    }
    receipts.sort(function (a, b) {
      return (a.receiptDate + (a.receiptTime || '')).localeCompare(b.receiptDate + (b.receiptTime || ''));
    });
    for (var r = 0; r < receipts.length; r++) {
      var rec = receipts[r];
      rec.items = (byReceipt.get(rec.id) || []).sort(function (a, b) { return (a.lineNo || 0) - (b.lineNo || 0); });
    }
    return receipts;
  }

  function buildRec(rec) {
    var itemsHtml = '';
    var pts = '';
    if (rec.pointsPaid > 0) pts = '<div class="pts">оплачено баллами: ' + money(rec.pointsPaid) + '</div>';
    if (rec.items) {
      for (var i = 0; i < rec.items.length; i++) {
        var it = rec.items[i];
        var qty = it.qty || 1;
        var unit = it.unit ? ' ' + it.unit : '';
        itemsHtml += '<div class="item"><span class="nm">' + esc(it.name || '—') +
          (it.category ? ' <span class="tag">' + esc(it.category) + '</span>' : '') +
          '</span><span class="qt">× ' + qty + unit + '</span><span class="pr">' +
          money(it.unitPrice) + '</span></div>';
      }
    }
    var place = (rec.place && !String(rec.place).includes('http')) ? rec.place : (rec.merchant || rec.brand || '');
    var tags = '';
    if (place) tags += '<span class="tag">' + esc(place) + '</span>';
    var count = rec.items ? rec.items.length : 0;
    tags += '<span class="tag">' + count + ' позиций</span>';
    return '<div class="rec' + (count === 0 ? '' : '') + '" data-id="' + esc(rec.id) + '">' +
      '<div class="r1"><span class="dt">' + shortDate(rec.receiptDate) + '</span>' +
      '<span class="tm">' + (rec.receiptTime || '') + '</span>' +
      '<span class="sum">' + money(rec.total) + '</span></div>' +
      '<div class="r2"><span>' + esc(rec.brand || 'X5') + '</span>' + tags + '<span class="chev">▸</span></div>' +
      '<div class="items">' + itemsHtml + '</div>' + pts + '</div>';
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  async function render(force) {
    var recsEl = document.getElementById('recs');
    var countEl = document.getElementById('recsCount');
    if (!recsEl) return;
    var recs;
    try { recs = await loadAll(); } catch (e) { recs = []; }
    if (!recs.length) {
      if (countEl) countEl.textContent = 'демо · реестр';
      return; // пустой склад — оставляем демо-разметку как заглушку
    }
    var html = '';
    for (var i = 0; i < recs.length; i++) html += buildRec(recs[i]);
    recsEl.innerHTML = html;
    if (countEl) countEl.textContent = recs.length + ' чеков · реестр';
  }

  document.addEventListener('click', function (e) {
    var rec = e.target.closest ? e.target.closest('#recs .rec') : null;
    if (!rec || e.target.closest('.item')) return;
    rec.classList.toggle('open');
  });

  window.X5Reader = { render: render, loadAll: loadAll };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { render(); });
  } else {
    render();
  }
})();
