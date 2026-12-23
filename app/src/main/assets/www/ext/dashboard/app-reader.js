/* app-reader.js — рендер «Чеки» из IndexedDB (db x5spend, origin общий с синком).
 *
 * ESM-модуль. Единственный источник схемы IndexedDB — ext/logic/store.js
 * (openDb: receipts keyPath id + индексы date/network, items autoIncrement с receipt/norm/plu,
 * meta keyPath k, v2). Своей копии openDb здесь нет — дубль без индексов был
 * рассинхроном схемы (фаза 2 ревью 14.12).
 * Пагинация вместо выгрузки всех чеков в innerHTML, CSV собирается из
 * IndexedDB (не из DOM), с учётом фильтров (filters.js) и экранированием
 * RFC 4180. Раскрытие состава — делегированный обработчик.
 */
import { openDb } from "../logic/store.js";

var PAGE_SIZE = 50;

var MONTHS = ['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'];

function money(v) {
  return (v == null ? 0 : v).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₽';
}
function money0(v) { return Math.round(v || 0).toLocaleString('ru-RU') + ' ₽'; }

function shortDate(iso) {
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  if (!m) return iso || '';
  var d = parseInt(m[3], 10), mo = parseInt(m[2], 10);
  return d + ' ' + (MONTHS[mo - 1] || m[2]);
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

var recsAll = null; // все чеки из базы (кеш loadAll)
var recsView = null; // чеки, прошедшие фильтры (для рендера и CSV)
var pageNow = 1;

function isDelivery(rec) { return /deliver|достав/i.test(String(rec.purchaseType || '')); }

function buildRec(rec) {
  var itemsHtml = '';
  var pts = '';
  if (rec.pointsPaid != null && rec.pointsPaid > 0) pts = '<div class="pts">оплачено баллами: ' + money(rec.pointsPaid) + '</div>';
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
  if (isDelivery(rec)) tags += '<span class="tag" style="background:var(--vio);color:#fff">доставка</span>';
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

function pageNav(totalPages) {
  var nav = document.getElementById('recsNav');
  if (totalPages <= 1) { if (nav) nav.hidden = true; return; }
  if (!nav) {
    nav = document.createElement('div');
    nav.id = 'recsNav';
    nav.className = 'recs-nav';
    nav.style.cssText = 'display:flex;gap:4px;justify-content:center;align-items:center;padding:6px 0 2px;font-size:12px;color:var(--dim);font-family:var(--mono)';
    nav.addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('[data-p]') : null;
      if (t) { pageNow = parseInt(t.dataset.p, 10); render(pageNow); }
    });
    var recs = document.getElementById('recs');
    if (recs) recs.appendChild(nav);
  }
  nav.hidden = false;
  var html = '';
  if (pageNow > 1) html += '<span data-p="' + (pageNow - 1) + '">‹</span>';
  for (var i = 1; i <= totalPages && i <= 10; i++) html += '<span data-p="' + i + '"' + (i === pageNow ? ' class="on"' : '') + '>' + i + '</span>';
  if (totalPages > pageNow) html += '<span data-p="' + (pageNow + 1) + '">›</span>';
  html += '<span style="color:var(--dim)">' + pageNow + '/' + totalPages + '</span>';
  nav.innerHTML = html;
}

async function render(page) {
  var recs = document.getElementById('recs');
  var countEl = document.getElementById('recsCount');
  if (!recs) return;
  pageNow = page || 1;
  try { recsAll = await loadAll(); } catch (e) { recsAll = []; }
  // фильтры: единое состояние из filters.js (период/тип/категория/поиск)
  recsView = (window.X5Filters && recsAll.length) ? recsAll.filter(X5Filters.matches) : recsAll;
  if (!recsAll || recsAll.length === 0) {
    // пустое хранилище — честное состояние, а не демо-накладка (слово владельца 15.12)
    recs.innerHTML = '<div style="padding:18px 12px;color:var(--dim);font-size:13px;text-align:center">Чеков пока нет — войдите в X5 Клуб и нажмите «Ещё → Обновить сейчас», чтобы загрузить историю покупок.</div>';
    if (countEl) countEl.textContent = '0 чеков · реестр';
    var nav0 = document.getElementById('recsNav');
    if (nav0) nav0.hidden = true;
    return;
  }
  if (!recsView.length) {
    recs.innerHTML = '<div style="padding:18px 12px;color:var(--dim);font-size:13px;text-align:center">По выбранным фильтрам чеков нет — ослабьте условия в шторе «Фильтры».</div>';
    if (countEl) countEl.textContent = '0 из ' + recsAll.length + ' чеков · реестр';
    var navE = document.getElementById('recsNav');
    if (navE) navE.hidden = true;
    return;
  }
  var totalPages = Math.max(1, Math.ceil(recsView.length / PAGE_SIZE));
  if (pageNow > totalPages) pageNow = 1;
  var start = (pageNow - 1) * PAGE_SIZE;
  var html = '';
  for (var i = start; i < start + PAGE_SIZE && i < recsView.length; i++) html += buildRec(recsView[i]);
  recs.innerHTML = html;
  if (countEl) {
    countEl.textContent = recsView.length === recsAll.length
      ? recsAll.length + ' чеков · реестр'
      : recsView.length + ' из ' + recsAll.length + ' чеков · реестр';
  }
  pageNav(totalPages);
}

/* ---------- CSV: по фильтрам + RFC 4180 ---------- */
function csvNum(v) { return v == null || v === '' ? '' : String(v).replace('.', ','); }
function csvCell(v) {
  v = v == null ? '' : String(v);
  // защита от Excel-формул (OWASP CSV Injection): =,+,-,@ в начале Excel исполняет
  // как формулу; названия товаров приходят из внешнего ответа X5. Числа не трогаем.
  if (/^[=+\-@\t\r]/.test(v) && !/^-?\d+(?:[.,]\d+)?$/.test(v)) v = "'" + v;
  // RFC 4180: разделитель, кавычки и переводы строк — в кавычках; кавычка удваивается
  return /[",;\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}

function exportCsv() {
  if (!recsAll) return null;
  var rows = [['дата', 'время', 'магазин', 'точка', 'тип чека', 'позиций', 'сумма', 'скидка', 'баллами']];
  var list = recsView || recsAll;
  for (var i = 0; i < list.length; i++) {
    var rec = list[i];
    var place = (rec.place && !String(rec.place).includes('http')) ? rec.place : (rec.merchant || rec.brand || '');
    var items = rec.items || [];
    for (var j = 0; j < Math.max(1, items.length); j++) {
      var it = items[j] || {};
      rows.push([
        rec.receiptDate || '', rec.receiptTime || '', rec.brand || 'X5', place,
        isDelivery(rec) ? 'доставка' : 'магазин',
        items.length ? (j === 0 ? String(items.length) : '') : '0',
        j === 0 ? csvNum(rec.total) : '',
        j === 0 ? csvNum(rec.discount) : '',
        j === 0 ? csvNum(rec.pointsPaid) : '',
        it.name || '', csvNum(it.qty), csvNum(it.unitPrice), it.category || '',
      ]);
    }
  }
  return '\ufeff' + rows.map(function (r) { return r.map(csvCell).join(';'); }).join('\r\n');
}

document.addEventListener('click', function (e) {
  var rec = e.target.closest ? e.target.closest('#recs .rec') : null;
  if (!rec || e.target.closest('.item')) return;
  rec.classList.toggle('open');
});

/* фильтры меняются — реестр пересчитывается (страница сбрасывается на первую) */
if (window.X5Filters) window.X5Filters.on(function () { render(1); });
else {
  // filters.js — тоже ESM и может исполниться позже: ждём его появления
  var t = setInterval(function () {
    if (window.X5Filters) { clearInterval(t); X5Filters.on(function () { render(1); }); }
  }, 100);
  setTimeout(function () { clearInterval(t); }, 8000);
}

window.X5Reader = { render: render, loadAll: loadAll, exportCsv: exportCsv, page: function (n) { render(n); } };

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', function () { render(1); });
} else {
  render(1);
}
