/* analytics.js — аналитические экраны дашборда: «Обзор», «Расходы», «Цены»,
 * «Наблюдения» (ESM-модуль).
 *
 * Порт рабочего слоя расширения x5-receipt-extension: buildSeries/median/
 * anomalies из src/dashboard/loader.js; графики месяцев/категорий (пончик)/
 * точек/часов, индекс Ласпейреса и график цены товара — из src/dashboard/main.js,
 * адаптированные под существующую мобильную разметку index.html.
 *
 * Данные — те же реальные чеки из IndexedDB (x5spend), что рендерит «Чеки»:
 * window.X5Reader.loadAll(). Категории пересчитываются при загрузке из
 * названий (category()), чтобы смена LOGIC_VERSION не оставляла базу со
 * старой схемой категорий — как buildData в расширении.
 *
 * Фильтры — window.X5Filters (filters.js): период/тип чека — свойства чека,
 * категория/поиск — свойства позиций. Наблюдения пересчитываются по периоду.
 */
import { category } from "./ext/logic/normalize.js";

var MONTHS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
var MONTHS_FULL = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];

var C = { pal: ['#56b4e9', '#e69f00', '#009e73', '#f0e442', '#0072b2', '#d55e00', '#cc79a7', '#2dd4bf', '#a78bfa', '#f87171', '#fbbf24', '#34d399', '#60a5fa', '#fb923c', '#22d3ee', '#e879f9', '#94a3b8'] };

/* состояние, живущее между перерисовками: выбранный товар в «Ценах»,
   направление таблицы (рост/падение) */
var ui = { item: null, infDir: 1 };

/* кеш последней загрузки: чеки + серии + категории */
var cache = { recs: [], series: [], cats: [] };

function money0(v) { return Math.round(v || 0).toLocaleString('ru-RU') + ' ₽'; }
function money(v) { return (v == null ? 0 : v).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₽'; }
function num(v, d) { d = d == null ? 0 : d; return Number(v || 0).toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d }); }
function price(v) { return num(v, v % 1 ? 2 : 0) + ' ₽'; }
function ruDate(s) { return s ? s.split('-').reverse().join('.') : ''; }
function med(a) { if (!a.length) return 0; var b = [].concat(a).sort(function (x, y) { return x - y; }); var m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
function plural(n, f) { var a = Math.abs(n) % 100, b = a % 10; return a > 10 && a < 20 ? f[2] : b > 1 && b < 5 ? f[1] : b === 1 ? f[0] : f[2]; }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; }); }
function pctCol(v) { return Math.abs(v) < 0.05 ? 'var(--mut)' : v > 0 ? 'var(--bad)' : 'var(--ok)'; }
var NS = 'http://www.w3.org/2000/svg';
function el(t, a) { var n = document.createElementNS(NS, t); for (var k in a || {}) n.setAttribute(k, a[k]); return n; }
function svgTitle(node, text) { var t = el('title'); t.textContent = text; node.appendChild(t); }
/* адрес без индекса и региона: «188641, Ленинградская обл., …, Всеволожск, ул, 12» → «Всеволожск, ул, 12» */
function shortPlace(s) { return (s || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean)
  .filter(function (x) { return !/\d{6}/.test(x) && !/(обл\.?|край|респ\.?|р-н|округ)/i.test(x); }).join(', '); }

var $ = function (id) { return document.getElementById(id); };

/* ---------- данные: buildSeries (loader.js) ---------- */
function buildSeries(recs, minPoints, limit) {
  minPoints = minPoints || 2; limit = limit || 60;
  // чеки с оплатой баллами участвуют: normalize() вернул реальную цену
  // (цена строки + списанные баллы). Пропускаем только строки старых
  // синхронизаций без i.points — там цена ещё нетто, как её отдал X5
  var by = new Map();
  for (var r = 0; r < recs.length; r++) {
    var rec = recs[r];
    var items = rec.items || [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it.unitPrice || it.unitPrice <= 0) continue;
      if ((rec.pointsPaid || 0) > 0 && it.points == null) continue;
      if (!by.has(it.normName)) by.set(it.normName, []);
      by.get(it.normName).push({
        d: rec.receiptDate, p: Math.round(it.unitPrice * 100) / 100,
        q: it.qty, name: it.name, c: it.category,
        promo: !!(it.priceRegular && it.unitPrice < it.priceRegular - 0.001),
        pts: (rec.pointsPaid || 0) > 0,
      });
    }
  }
  var series = [];
  by.forEach(function (pts, norm) {
    if (pts.length < minPoints) return;
    pts.sort(function (a, b) { return a.d.localeCompare(b.d); });
    series.push({ norm: norm, name: pts[pts.length - 1].name, c: pts[0].c, points: pts });
  });
  series.sort(function (a, b) { return b.points.length - a.points.length; });
  return series.slice(0, limit);
}

/* ---------- аномалии (loader.js::anomalies, иконки — inline SVG из main.js) ---------- */
var AICONS = {
  '📈': '<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>',
  '🏷️': '<path d="M20.6 13.4 12 22 2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8Z"/><circle cx="7" cy="7" r="1.5"/>',
  '♻️': '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/>',
  '🌙': '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',
  '💸': '<path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  '🪙': '<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9 9.5c0-1 1.3-1.5 3-1.5s3 .5 3 1.5-1.3 1.5-3 1.5-3 .5-3 1.5 1.3 1.5 3 1.5 3-.5 3-1.5"/>',
  '🎁': '<rect x="3" y="8" width="18" height="4"/><path d="M12 8v13M5 12v9h14v-9"/><path d="M12 8c-2 0-4-1-4-3s3-2 4 3c1-5 4-4 4-3s-2 3-4 3Z"/>',
};
function aicon(n) {
  var body = AICONS[n] || '<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M12 11v5"/>';
  return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:none">' + body + '</svg>';
}

function anomalies(recs, series) {
  var out = [];
  var its = [];
  recs.forEach(function (r) { (r.items || []).forEach(function (i) { its.push(i); }); });
  var total = recs.reduce(function (s, r) { return s + (r.total || 0); }, 0) || 1;

  // 1) подорожание повторяющихся товаров
  var hikes = [];
  series.forEach(function (s) {
    var pr = s.points.map(function (p) { return p.p; });
    if (pr.length < 3) return; // 2 точки: сравнение с одной прошлой ценой — шум
    var prevMed = med(pr.slice(0, -1));
    var last = pr[pr.length - 1];
    if (prevMed && last > prevMed * 1.15) hikes.push([last / prevMed - 1, s, prevMed, last]);
  });
  hikes.sort(function (a, b) { return b[0] - a[0]; });
  hikes.slice(0, 4).forEach(function (h) {
    out.push({ lvl: 'bad', icon: '📈', title: '+' + Math.round(h[0] * 100) + '% · «' + h[1].name + '»',
      text: 'Цена выросла: ~' + money(h[2]) + ' → ' + money(h[3]) + '; последняя покупка ' + ruDate(h[1].points[h[1].points.length - 1].d) + ', покупок: ' + h[1].points.length });
  });

  // 2) промо-цены
  var promos = [];
  series.forEach(function (s) {
    var pr = s.points.map(function (p) { return p.p; });
    if (pr.length < 3) return;
    var m = med(pr);
    s.points.forEach(function (p) { if (p.p < m * 0.4) promos.push([s, p, m]); });
  });
  promos.slice(0, 3).forEach(function (x) {
    out.push({ lvl: 'info', icon: '🏷️', title: 'Промо-цена: ' + x[0].name,
      text: ruDate(x[1].d) + ': ' + money(x[1].p) + ' вместо обычной ~' + money(x[2]) + ' — скидка ' + Math.round(100 - x[1].p / x[2] * 100) + '%' });
  });

  // 3) дубли
  for (var i = 0; i < recs.length; i++)
    for (var j = i + 1; j < recs.length; j++) {
      var a = recs[i], b = recs[j];
      if (a.receiptDate !== b.receiptDate || a.brand !== b.brand) continue;
      var sameTotal = Math.abs((a.total || 0) - (b.total || 0)) < 0.02;
      var sameFd = a.fd && a.fd === b.fd;
      if (sameTotal || sameFd)
        out.push({ lvl: 'bad', icon: '♻️', title: 'Возможен дубль чека',
          text: ruDate(a.receiptDate) + ', ' + (a.receiptTime || '') + ' и ' + (b.receiptTime || '') + ' — ' + a.brand + '; ' +
            (sameTotal ? 'суммы совпадают: ' + money(a.total) : 'совпадают фискальные данные (ФД ' + a.fd + ')') });
    }

  // 4) поздние покупки
  var late = recs.filter(function (r) { return String(r.receiptTime || '').padStart(5, '0') >= '22:00'; });
  if (late.length)
    out.push({ lvl: 'info', icon: '🌙',
      title: late.length + ' ' + plural(late.length, ['чек', 'чека', 'чеков']) + ' после 22:00 — ' + money(late.reduce(function (s, r) { return s + (r.total || 0); }, 0)),
      text: 'Покупки после 22:00: ' + late.slice(0, 4).map(function (r) { return r.receiptDate + ' ' + r.receiptTime + ' (' + money(r.total) + ')'; }).join(', ') });

  // 5) доля алкоголя/табака
  var byCat = {};
  its.forEach(function (i) { byCat[i.category] = (byCat[i.category] || 0) + (i.total || 0); });
  var topCat = Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; })[0];
  ['Алкоголь', 'Табак и никотин'].forEach(function (cat) {
    var s = byCat[cat] || 0;
    if (s / total > 0.15)
      out.push({ lvl: 'warn', icon: '🚬',
        title: cat + ': ' + Math.round(s / total * 100) + '% расходов за период',
        text: money(s) + ' из ' + money(total) + ' общих расходов' + (cat === topCat ? ' — крупнейшая категория' : '') });
  });

  // 6) самое дорогое: строка + цена за единицу
  if (recs.length) {
    var top = null, topR = null, pricey = null, priceyR = null;
    recs.forEach(function (r) { (r.items || []).forEach(function (i) {
      if (!top || (i.total || 0) > (top.total || 0)) { top = i; topR = r; }
      if (!pricey || (i.unitPrice || 0) > (pricey.unitPrice || 0)) { pricey = i; priceyR = r; }
    }); });
    if (top) {
      var line = 'Строка чека: ' + top.name + ' — ' + money(top.total);
      if ((top.qty || 1) > 1 && top.unitPrice) line += ' = ' + top.qty + ' × ' + money(top.unitPrice);
      line += ' (' + topR.receiptDate + ', ' + topR.brand + ')';
      if (pricey && pricey.unitPrice)
        line += '\nЦена за единицу: ' + String(pricey.name).slice(0, 60) + ' — ' + money(pricey.unitPrice) + '/' + (pricey.unit || 'шт') + ' (' + priceyR.receiptDate + ')';
      out.push({ lvl: 'ok', icon: '💸', title: 'Самое дорогое в чеках', text: line });
    }
  }

  // 7) скидки и баллы
  var disc = recs.filter(function (r) { return r.discount; });
  if (disc.length) {
    var dsum = disc.reduce(function (s, r) { return s + (r.discount || 0); }, 0);
    var reg = disc.reduce(function (s, r) { return s + (r.totalRegular != null ? r.totalRegular : r.total || 0); }, 0);
    var best = disc.reduce(function (a, b) { return (b.discount || 0) > (a.discount || 0) ? b : a; });
    out.push({ lvl: 'ok', icon: '🏷️',
      title: 'Скидки по акциям: ' + money(dsum) + ' (' + Math.round(dsum / (reg || 1) * 1000) / 10 + '% от цены без скидок)',
      text: 'Учтено ' + disc.length + ' ' + plural(disc.length, ['чек', 'чека', 'чеков']) + ' с промо-скидками; оплата баллами — способ оплаты и в расчёт не входит; максимальная скидка — ' + best.receiptDate + ', ' + best.brand + ': ' + money(best.discount) });
  }
  var pts = recs.filter(function (r) { return (r.pointsPaid || 0) > 0; });
  if (pts.length) {
    var psum = pts.reduce(function (s, r) { return s + r.pointsPaid; }, 0);
    out.push({ lvl: 'info', icon: '🪙', title: 'Баллами оплачено ' + money(psum) + ' в ' + pts.length + ' ' + plural(pts.length, ['чеке', 'чеках', 'чеках']),
      text: 'Списанные баллы добавлены к цене строки — цена остаётся реальной (до списания), поэтому такие чеки участвуют в истории цен наравне с остальными' });
  }
  var be = recs.reduce(function (s, r) { return s + (r.bonus || 0); }, 0);
  var bs = recs.reduce(function (s, r) { return s + (r.bonusSpent || 0); }, 0);
  var bcount = recs.filter(function (r) { return (r.bonus || 0) > 0; }).length;
  if (be || bs)
    out.push({ lvl: 'ok', icon: '🎁',
      title: 'Баллы X5: начислено ' + num(be) + ' ₽, списано ' + num(bs) + ' ₽',
      text: 'За период: начисления в ' + bcount + ' ' + plural(bcount, ['чеке', 'чеках', 'чеках']) + ', сальдо ' + money(be - bs) });

  return out;
}

/* ---------- инфляция: Ласпейрес (main.js::inflStats) ---------- */
var CAT_W = new Set(['Овощи, фрукты, грибы']);
function inflStats(its) {
  var by = {};
  its.forEach(function (i) { (by[i.norm] = by[i.norm] || []).push(i); });
  var diffs = [];
  Object.keys(by).forEach(function (k) {
    var v = by[k];
    if (v.length < 2) return;
    v.sort(function (a, b) { return a.d > b.d ? 1 : -1; });
    var a = v[0], b = v[v.length - 1];
    if (a.d === b.d) return;
    var ps = v.map(function (x) { return x.p; }).filter(Boolean);
    if (ps.length < 2) return;
    var m = med(ps);
    if (ps.some(function (x) { return x < m * 0.4; })) return; // промо-цена ломает сравнение
    var pa = a.p, pb = b.p;
    if (!pa || !pb) return;
    var spanDays = (window.X5Filters && typeof X5Filters.state.days === 'number') ? X5Filters.state.days : 999;
    var sea = spanDays < 60 && CAT_W.has(String(a.n).split('·')[0].trim()) ? 1 : 0;
    diffs.push({ name: a.n, from: a.d, to: b.d, pa: pa, pb: pb, pct: (pb / pa - 1) * 100, q: v.length, sea: sea, base: pa * (a.q || 1) });
  });
  diffs.sort(function (a, b) { return (b.pct - a.pct) * ui.infDir; });
  var inflated = diffs.filter(function (d) { return d.pct > 2; });
  var defl = diffs.filter(function (d) { return d.pct < -2; });
  var neutral = diffs.filter(function (d) { return d.pct >= -2 && d.pct <= 2; });
  var zeros = diffs.filter(function (d) { return Math.abs(d.pct) < 0.05; }).length;
  var avg = diffs.length ? med(diffs.filter(function (d) { return !d.sea; }).map(function (d) { return d.pct; })) : 0;
  // Индекс корзины (Ласпейреса): Σ(базовые траты × ценовое отношение) / Σбазовых трат.
  // Вес — траты БАЗОВОГО (первого) периода: по сумме за весь период получился бы
  // индекс Пааше — дорогие товары покупали реже и их рост занизился бы.
  var baseSum = diffs.reduce(function (s, d) { return s + d.base; }, 0);
  var idx = baseSum ? (diffs.reduce(function (s, d) { return s + d.base * (d.pb / d.pa); }, 0) / baseSum - 1) * 100 : 0;
  return { diffs: diffs, inflated: inflated, defl: defl, neutral: neutral, zeros: zeros, avg: avg, idx: idx };
}

/* ---------- выборки по фильтрам ---------- */
function isDeliveryRec(r) { return /deliver|достав/i.test(String(r.purchaseType || '')); }
function filteredPeriod() {
  var st = X5Filters.state;
  var minD = X5Filters.minDate();
  return cache.recs.filter(function (r) {
    if (st.month !== 'all' && r.receiptDate.slice(0, 7) !== st.month) return false;
    if (minD && r.receiptDate < minD) return false;
    if (st.pt === 'delivery' && !isDeliveryRec(r)) return false;
    if (st.pt === 'shop' && isDeliveryRec(r)) return false;
    return true;
  });
}
function filtered() { return cache.recs.filter(X5Filters.matches); }
function itemsOf(rs) {
  var out = [];
  rs.forEach(function (r) { (r.items || []).forEach(function (i) {
    if (X5Filters.passItem(r, i)) out.push(Object.assign({}, i, { d: r.receiptDate, r: r }));
  }); });
  return out;
}

/* месяцы окна фильтра (как winMonths): все календарные месяцы периода, а не только месяцы с чеками */
function winMonths() {
  var st = X5Filters.state;
  var defFrom = cache.recs.length ? cache.recs[0].receiptDate : new Date().toISOString().slice(0, 10);
  var from = X5Filters.minDate() || defFrom;
  var defTo = cache.recs.length ? cache.recs[cache.recs.length - 1].receiptDate : from;
  var to = st.days && st.days !== 'all' ? new Date().toISOString().slice(0, 10) : defTo;
  if (st.month !== 'all') { from = st.month + '-01'; to = st.month + '-28'; }
  var keys = [];
  var y = +from.slice(0, 4), m = +from.slice(5, 7);
  var yE = +to.slice(0, 4), mE = +to.slice(5, 7);
  while (y < yE || (y === yE && m <= mE)) {
    var k = y + '-' + String(m).padStart(2, '0');
    if (st.month === 'all' || st.month === k) keys.push(k);
    if (++m > 12) { m = 1; y++; }
  }
  return { keys: keys, from: from, to: to };
}

function colorOf(k) { return C.pal[(Math.max(cache.cats.indexOf(k), 0) * 3 + 1) % C.pal.length]; }

/* ---------- ОБЗОР ---------- */
function renderOverview(rs, its, prs, infl) {
  var n = rs.length;
  var sum = rs.reduce(function (s, r) { return s + X5Filters.spendOf(r); }, 0);
  var rsum = prs.reduce(function (s, r) { return s + (r.total || 0); }, 0);
  var pn = prs.length;
  var discP = prs.reduce(function (s, r) { return s + (r.discount || 0); }, 0);
  var regP = prs.reduce(function (s, r) { return s + (r.totalRegular != null ? r.totalRegular : r.total || 0); }, 0);

  // подзаголовок: последний месяц данных · чеки · глубина истории
  var last = cache.recs.length ? cache.recs[cache.recs.length - 1].receiptDate : null;
  var monthsCount = new Set(cache.recs.map(function (r) { return r.receiptDate.slice(0, 7); })).size;
  var sub = $('ov-sub');
  if (sub) sub.textContent = last
    ? MONTHS_FULL[+last.slice(5, 7) - 1] + ' ' + last.slice(0, 4) + ' · ' + cache.recs.length + ' ' + plural(cache.recs.length, ['чек', 'чека', 'чеков']) + ' · ' + monthsCount + ' ' + plural(monthsCount, ['мес.', 'мес.', 'мес.'])
    : 'нет данных — выполните синхронизацию';

  var kpis = [
    { l: 'Расходы', v: money0(sum), n: n + ' ' + plural(n, ['чек', 'чека', 'чеков']) + ' · ' + its.length + ' ' + plural(its.length, ['позиция', 'позиции', 'позиций']) },
    { l: 'Средний чек', v: pn ? money0(rsum / pn) : '—', n: pn ? 'за выбранный период' : 'нет чеков в периоде' },
    { l: 'Сэкономлено на акциях', v: discP > 0 ? money0(discP) : '—', n: discP > 0 ? num(discP / (regP || 1) * 100, 1) + '% от цены без скидок' : 'промо-скидок не было' },
    { l: 'Индекс корзины', v: (infl.idx > 0 ? '+' : '') + num(infl.idx, 1) + '%', n: 'Ласпейрес · ' + infl.diffs.length + ' ' + plural(infl.diffs.length, ['товар', 'товара', 'товаров']) + ' с повторными покупками' },
  ];
  var host = $('ov-kpis');
  if (host) host.innerHTML = kpis.map(function (k, i) {
    return '<div class="kpi' + (i === 0 ? ' on' : '') + '"' + (k.l === 'Индекс корзины' ? ' style="color:' + pctCol(infl.idx) + '"' : '') + '><div class="l">' + k.l + '</div><div class="v"' + (k.l === 'Индекс корзины' ? ' style="color:' + pctCol(infl.idx) + '"' : '') + '>' + k.v + '</div><div class="n">' + k.n + '</div></div>';
  }).join('');

  renderMonthChart(rs);
  renderTopCats(rs, its);
}

function renderMonthChart(rs) {
  var host = $('ov-month');
  if (!host) return;
  host.innerHTML = '';
  var w = winMonths();
  if (!w.keys.length) { host.innerHTML = hint('нет месяцев в выбранном периоде'); return; }
  var agg = {};
  w.keys.forEach(function (m) { agg[m] = { sum: 0, n: 0 }; });
  rs.forEach(function (r) { if (!agg[r.receiptDate.slice(0, 7)]) agg[r.receiptDate.slice(0, 7)] = { sum: 0, n: 0 }; agg[r.receiptDate.slice(0, 7)].sum += X5Filters.spendOf(r); agg[r.receiptDate.slice(0, 7)].n++; });
  var max = Math.max.apply(null, w.keys.map(function (k) { return agg[k].sum; }).concat([1]));
  var SLOT = 52, H = 150, P = { l: 8, r: 8, t: 14, b: 24 };
  var need = P.l + P.r + w.keys.length * SLOT;
  var W = Math.max(330, need);
  var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, style: 'width:100%;' + (need > 330 ? 'min-width:' + need * 0.72 + 'px' : '') });
  var iw = W - P.l - P.r, ih = H - P.t - P.b;
  svg.appendChild(el('line', { x1: P.l, x2: W - P.r, y1: P.t + ih, y2: P.t + ih, stroke: 'var(--line)', 'stroke-width': 1 }));
  w.keys.forEach(function (k, i) {
    var v = agg[k].sum;
    var h = ih * (v / max);
    var gap = iw / w.keys.length, bw = Math.min(gap * 0.66, 46);
    var x = P.l + gap * i + (gap - bw) / 2, y = P.t + ih - h;
    var rect = el('rect', { x: x, y: y, width: bw, height: Math.max(h, 1), rx: 5, fill: 'var(--acc)', opacity: i === w.keys.length - 1 ? '1' : '.45' });
    svgTitle(rect, k + ': ' + money0(v) + ' · ' + agg[k].n + ' ' + plural(agg[k].n, ['чек', 'чека', 'чеков']));
    svg.appendChild(rect);
    if (v > 0) {
      var tv = el('text', { x: x + bw / 2, y: y - 4, 'text-anchor': 'middle', 'font-size': '9', fill: 'var(--dim)', 'font-family': 'ui-monospace,Menlo,monospace' });
      tv.textContent = num(v / 1000, 1) + 'т';
      svg.appendChild(tv);
    }
    var tl = el('text', { x: P.l + gap * i + gap / 2, y: H - 8, 'text-anchor': 'middle', 'font-size': '9.5', fill: 'var(--dim)', 'font-family': 'ui-monospace,Menlo,monospace' });
    tl.textContent = MONTHS[+k.slice(5, 7) - 1] + ' ' + k.slice(2, 4);
    svg.appendChild(tl);
  });
  if (need > 330) {
    var sc = document.createElement('div');
    sc.style.cssText = 'overflow-x:auto';
    sc.appendChild(svg);
    host.appendChild(sc);
    sc.scrollLeft = sc.scrollWidth;
  } else host.appendChild(svg);
}

function renderTopCats(rs, its) {
  var host = $('ov-cats');
  if (!host) return;
  var agg = {};
  its.forEach(function (i) { agg[i.category] = (agg[i.category] || 0) + (i.total || 0); });
  var rows = Object.keys(agg).sort(function (a, b) { return agg[b] - agg[a]; }).slice(0, 3);
  if (!rows.length) { host.innerHTML = hint('нет позиций по выбранным фильтрам'); return; }
  var total = rows.reduce(function (s, k) { return s + agg[k]; }, 0) || 1;
  host.innerHTML = rows.map(function (k, i) {
    return '<div class="hbrow"><div class="t"><span>' + esc(k) + '</span><b>' + money0(agg[k]) + ' · ' + Math.round(agg[k] / total * 100) + ' %</b></div>' +
      '<div class="hbar"><i style="width:' + (agg[k] / (agg[rows[0]] || 1) * 100) + '%;background:var(--acc);opacity:' + (1 - i * 0.25) + '"></i></div></div>';
  }).join('');
}

/* ---------- РАСХОДЫ ---------- */
function renderSpend(rs, its) {
  /* пончик категорий: доли по позициям, центр — расходы по чекам (как KPI) */
  var host = $('sp-cats');
  if (host) {
    host.innerHTML = '';
    var agg = {};
    its.forEach(function (i) { agg[i.category] = (agg[i.category] || 0) + (i.total || 0); });
    var rows = Object.keys(agg).sort(function (a, b) { return agg[b] - agg[a]; });
    var spend = rs.reduce(function (s, r) { return s + X5Filters.spendOf(r); }, 0);
    if (!rows.length) {
      host.innerHTML = hint('нет позиций по выбранным фильтрам');
    } else {
      var total = rows.reduce(function (s, k) { return s + agg[k]; }, 0) || 1;
      var size = 120, r = 46, cx = size / 2, cy = size / 2, C2 = 2 * Math.PI * r;
      var svg = el('svg', { viewBox: '0 0 ' + size + ' ' + size, style: 'width:112px;flex:none' });
      var off = 0;
      rows.slice(0, 8).forEach(function (k) {
        var frac = agg[k] / total;
        var c = el('circle', { cx: cx, cy: cy, r: r, fill: 'none', stroke: colorOf(k), 'stroke-width': 16,
          'stroke-dasharray': Math.max(frac * C2 - 1.5, 0.4) + ' ' + C2, 'stroke-dashoffset': -off, transform: 'rotate(-90 ' + cx + ' ' + cy + ')' });
        svgTitle(c, k + ': ' + money0(agg[k]) + ' (' + (frac * 100).toFixed(1) + '%)');
        svg.appendChild(c);
        off += frac * C2;
      });
      var c1 = el('text', { x: cx, y: cy + 4, 'text-anchor': 'middle', 'font-size': '12.5', 'font-weight': '700', fill: 'var(--fg)', 'font-family': 'ui-monospace,Menlo,monospace' });
      c1.textContent = money0(spend);
      svg.appendChild(c1);
      var lg = document.createElement('div');
      lg.className = 'lg';
      lg.style.flex = '1';
      lg.style.minWidth = '140px';
      lg.innerHTML = rows.slice(0, 5).map(function (k) {
        return '<div class="lgrow' + (X5Filters.state.cat === k ? ' on' : '') + '" data-cat="' + esc(k) + '"><span class="sw" style="background:' + colorOf(k) + '"></span><span class="lgname">' + esc(k) + '</span><span class="lgval">' + num(agg[k] / total * 100, 0) + ' %</span></div>';
      }).join('');
      lg.querySelectorAll('.lgrow[data-cat]').forEach(function (e) {
        e.onclick = function () {
          X5Filters.apply({ cat: X5Filters.state.cat === e.dataset.cat ? 'all' : e.dataset.cat });
        };
      });
      host.appendChild(svg);
      host.appendChild(lg);
    }
  }

  /* точки покупок */
  var ph = $('sp-places');
  if (ph) {
    var aggP = {};
    rs.forEach(function (r) {
      var k = (r.brand ? r.brand.replace(/^Покупка (в|на)\s+/, '') + ' | ' + (r.place || '') : r.place || r.brand || '');
      aggP[k] = (aggP[k] || 0) + X5Filters.spendOf(r);
    });
    var rowsP = Object.keys(aggP).sort(function (a, b) { return aggP[b] - aggP[a]; }).slice(0, 6);
    var maxP = Math.max.apply(null, rowsP.map(function (k) { return aggP[k]; }).concat([1]));
    ph.innerHTML = rowsP.length ? rowsP.map(function (k) {
      var brand = /Пятёрочка/i.test(k) ? 'Пятёрочка' : /Перекрёсток/i.test(k) ? 'Перекрёсток' : /Чижик/i.test(k) ? 'Чижик' : '';
      var label = (brand ? brand + ' · ' : '') + shortPlace(k.split('|')[1] || '');
      return '<div class="hbrow"><div class="t"><span title="' + esc(k) + '" style="max-width:62%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(label || k) + '</span><b>' + money0(aggP[k]) + '</b></div>' +
        '<div class="hbar"><i style="width:' + (aggP[k] / maxP * 100).toFixed(1) + '%"></i></div></div>';
    }).join('') : hint('нет чеков по выбранным фильтрам');
  }

  /* время покупок: число чеков по часам суток */
  var hh = $('sp-hours');
  if (hh) {
    hh.innerHTML = '';
    var c = new Array(24).fill(0);
    rs.forEach(function (r) { var h = +String(r.receiptTime || '00:00').slice(0, 2); if (!isNaN(h)) c[h]++; });
    var W = 330, H = 92, P2 = { l: 14, r: 6, t: 8, b: 16 };
    var max = Math.max.apply(null, c.concat([1])) * 1.15;
    var iw = W - P2.l - P2.r, ih = H - P2.t - P2.b, bw = iw / 24 * 0.72;
    var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, style: 'width:100%' });
    svg.appendChild(el('line', { x1: P2.l, x2: W - P2.r, y1: P2.t + ih, y2: P2.t + ih, stroke: 'var(--line)', 'stroke-width': 1 }));
    c.forEach(function (v, i) {
      var h = ih * (v / max);
      var rect = el('rect', { x: P2.l + iw * i / 24 + (iw / 24 - bw) / 2, y: P2.t + ih - h, width: bw, height: Math.max(h, 1), rx: 2,
        fill: v ? 'var(--acc)' : 'var(--accent-dim)', opacity: v ? '.85' : '.35' });
      svgTitle(rect, String(i).padStart(2, '0') + ':00 — ' + v + ' ' + plural(v, ['чек', 'чека', 'чеков']));
      svg.appendChild(rect);
      if (i % 6 === 0) {
        var t = el('text', { x: P2.l + iw * i / 24 + iw / 48, y: H - 4, 'text-anchor': 'middle', 'font-size': '9', fill: 'var(--dim)', 'font-family': 'ui-monospace,Menlo,monospace' });
        t.textContent = i + ':00';
        svg.appendChild(t);
      }
    });
    hh.appendChild(svg);
  }
}

/* ---------- ЦЕНЫ ---------- */
function renderPrices(rs, its) {
  var infl = inflStats(its);
  var k1 = $('pr-kpi-idx'), k2 = $('pr-kpi-lead');
  if (k1) {
    k1.querySelector('.v').textContent = (infl.idx > 0 ? '+' : '') + num(infl.idx, 1) + ' %';
    k1.querySelector('.v').style.color = pctCol(infl.idx);
    k1.querySelector('.n').textContent = 'Ласпейрес · вес — траты первой покупки · ' + infl.diffs.length + ' ' + plural(infl.diffs.length, ['товар', 'товара', 'товаров']);
  }
  if (k2) {
    k2.querySelector('.v').textContent = String(infl.inflated.length);
    k2.querySelector('.n').textContent = 'подорожание > 2 % · ' + infl.defl.length + ' подешевели';
  }

  /* таблица лидеров активного направления */
  var host = $('pr-table');
  if (host) {
    var view = ui.infDir === 1 ? infl.inflated : infl.defl;
    if (!infl.diffs.length) host.innerHTML = hint('по выбранным фильтрам нет товаров с повторными покупками — сравнение невозможно');
    else if (!view.length) host.innerHTML = hint(ui.infDir === 1 ? 'нет подорожавших более чем на 2 %' : 'нет подешевевших более чем на 2 %');
    else {
      var maxPct = Math.max.apply(null, view.map(function (d) { return Math.abs(d.pct); })) || 1;
      host.innerHTML = view.slice(0, 6).map(function (d) {
        var up = d.pct > 0;
        return '<div class="hbrow" title="сравнение первой и последней покупки · покупок: ' + d.q + '">' +
          '<div class="t"><span>' + esc(String(d.name).slice(0, 42)) + ' · <span class="' + (up ? 'up' : 'dn') + '" style="font-weight:700">' + (up ? '+' : '−') + num(Math.abs(d.pct), 0) + ' %</span></span>' +
          '<b>' + price(d.pa) + ' → ' + price(d.pb) + '</b></div>' +
          '<div class="hbar"><i style="width:' + (Math.abs(d.pct) / maxPct * 100).toFixed(0) + '%;background:var(--' + (up ? 'bad' : 'ok') + ')"></i></div></div>';
      }).join('');
    }
  }

  renderPriceChart();
  var seg = document.querySelectorAll('#scr-prices .seg2 b');
  seg.forEach(function (b, i) {
    b.classList.toggle('on', (i === 0) === (ui.infDir === 1));
  });
}

function renderPriceChart() {
  var sel = $('itemSel');
  var host = $('pr-chart');
  if (!sel || !host) return;
  if (!cache.series.length) {
    sel.innerHTML = '';
    sel.hidden = true;
    host.innerHTML = hint('нет товаров с повторными покупками');
    return;
  }
  sel.hidden = false;
  sel.innerHTML = cache.series.map(function (s) {
    return '<option value="' + esc(s.norm) + '">' + esc(s.name) + ' — ' + s.points.length + ' ' + plural(s.points.length, ['покупка', 'покупки', 'покупок']) + '</option>';
  }).join('');
  if (!ui.item || !cache.series.some(function (s) { return s.norm === ui.item; })) ui.item = cache.series[0].norm;
  sel.value = ui.item;
  sel.onchange = function () { ui.item = sel.value; renderPriceChart(); };

  var s = cache.series.find(function (x) { return x.norm === ui.item; });
  if (!s) return;
  host.innerHTML = '';
  var lgPts = $('lgPts');
  if (lgPts) lgPts.style.display = s.points.some(function (p) { return p.pts; }) ? '' : 'none';
  var P = { l: 40, r: 12, t: 14, b: 22 }, W = 330, H = 130;
  var iw = W - P.l - P.r, ih = H - P.t - P.b;
  var ps = s.points;
  var min = Math.min.apply(null, ps.map(function (p) { return p.p; })) * 0.96;
  var max = Math.max.apply(null, ps.map(function (p) { return p.p; })) * 1.04;
  var X = function (i) { return P.l + (ps.length > 1 ? iw * i / (ps.length - 1) : iw / 2); };
  var Y = function (v) { return P.t + ih - ih * ((v - min) / ((max - min) || 1)); };
  var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, style: 'width:100%' });
  // красивые тики оси: шаг 1-2-5×10ⁿ; при малом диапазоне показываем десятые
  var rawStep = (max - min) / 3 || 1, mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  var nice = [1, 2, 5, 10].map(function (m2) { return m2 * mag; }).find(function (st) { return st >= rawStep; }) || mag * 10;
  for (var v = Math.ceil(min / nice) * nice; v <= max + 1e-9; v += nice) {
    var y = P.t + ih - ih * ((v - min) / ((max - min) || 1));
    svg.appendChild(el('line', { x1: P.l, x2: W - P.r, y1: y, y2: y, stroke: 'var(--line2)', 'stroke-width': 1 }));
    var t = el('text', { x: P.l - 5, y: y + 3.5, 'text-anchor': 'end', 'font-size': '9', fill: 'var(--dim)', 'font-family': 'ui-monospace,Menlo,monospace' });
    t.textContent = num(v, nice < 1 ? 2 : 0);
    svg.appendChild(t);
  }
  svg.appendChild(el('path', { d: 'M' + ps.map(function (p, i) { return X(i) + ' ' + Y(p.p); }).join(' L'), fill: 'none', stroke: 'var(--acc)', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
  ps.forEach(function (p, i) {
    var col = p.promo ? 'var(--warn)' : p.pts ? 'var(--vio)' : 'var(--acc)';
    var c = el('circle', { cx: X(i), cy: Y(p.p), r: 3.6, fill: col, stroke: 'var(--card)', 'stroke-width': 1.6 });
    svgTitle(c, p.d + ': ' + p.p.toFixed(2) + ' ₽ × ' + p.q + (p.promo ? ' · по акции' : '') + (p.pts ? ' · чек с баллами' : ''));
    svg.appendChild(c);
  });
  var stepLbl = Math.max(1, Math.ceil(ps.length / 6));
  ps.forEach(function (p, i) {
    if (i % stepLbl === 0 || i === ps.length - 1) {
      var t2 = el('text', { x: X(i), y: H - 6, 'text-anchor': 'middle', 'font-size': '9', fill: 'var(--dim)', 'font-family': 'ui-monospace,Menlo,monospace' });
      t2.textContent = p.d.slice(8, 10) + '.' + p.d.slice(5, 7);
      svg.appendChild(t2);
    }
  });
  host.appendChild(svg);
}

/* ---------- НАБЛЮДЕНИЯ ---------- */
function renderAnoms() {
  var host = $('ins-list');
  if (!host) return;
  if (!cache.recs.length) { host.innerHTML = hint('нет данных — выполните синхронизацию в «Ещё»'); return; }
  // пересчёт по периоду фильтра (дни/месяц — как KPI; категория и поиск не
  // влияют, чтобы «доля алкоголя» и дубли не считались на обрезанной выборке)
  var st = X5Filters.state;
  var minD = X5Filters.minDate();
  var recs = cache.recs.filter(function (r) {
    if (st.month !== 'all' && r.receiptDate.slice(0, 7) !== st.month) return false;
    if (st.pt !== 'all') { var del = isDeliveryRec(r); if (st.pt === 'delivery' && !del) return false; if (st.pt === 'shop' && del) return false; }
    return !minD || r.receiptDate >= minD;
  });
  var list = recs.length ? anomalies(recs, buildSeries(recs)) : [];
  host.innerHTML = list.map(function (a) {
    return '<div class="a ' + a.lvl + '"><div class="ic" style="display:flex;align-items:center">' + aicon(a.icon) + '</div><div><div class="tt">' + esc(a.title) + '</div><div class="dd">' + esc(a.text).replace(/\n/g, '<br>') + '</div></div></div>';
  }).join('') || '<div style="color:var(--dim);font-size:13px;padding:8px 2px">Отклонений не выявлено.</div>';
}

/* ---------- подписи периода на плашках ---------- */
function periodLabel() {
  var st = X5Filters.state;
  if (st.month !== 'all') { var p = st.month.split('-'); var mi = +p[1] - 1; return (MONTHS[mi] || 'мес.') + ' ' + p[0]; }
  if (st.days === 'all' || !st.days) return 'всё время';
  return st.days + ' дней';
}
function paintPeriodPills() {
  ['sp-pill', 'pr-pill', 'ins-pill'].forEach(function (id) {
    var el2 = $(id);
    if (el2) el2.textContent = '▾ ' + periodLabel();
  });
}

function hint(text) {
  return '<div style="padding:10px 2px;color:var(--dim);font-size:12.5px">' + text + '</div>';
}

/* ---------- штора фильтров: категории из фактических данных ---------- */
function paintSheetCategories() {
  var row = document.querySelector('#sheet [data-group="category"]');
  if (!row) return;
  var st = X5Filters.state;
  row.innerHTML = '<span class="chip' + (st.cat === 'all' ? ' on' : '') + '" data-cat="all">Все</span>' +
    cache.cats.map(function (c) {
      return '<span class="chip' + (st.cat === c ? ' on' : '') + '" data-cat="' + esc(c) + '">' + esc(c) + '</span>';
    }).join('');
}

/* ---------- главный рендер ---------- */
function renderAll() {
  if (!cache.recs.length) {
    // нет данных совсем: честные подписи вместо демо-чисел
    if ($('ov-sub')) $('ov-sub').textContent = 'нет данных — войдите в X5 Клуб и нажмите «Ещё → Обновить сейчас»';
    ['ov-kpis', 'ov-cats', 'sp-cats', 'sp-places', 'pr-table'].forEach(function (id) {
      if ($(id)) $(id).innerHTML = hint('нет данных — выполните синхронизацию');
    });
    if ($('ov-month')) $('ov-month').innerHTML = '';
    if ($('sp-hours')) $('sp-hours').innerHTML = '';
    renderAnoms();
    paintPeriodPills();
    return;
  }
  var rs = filtered();
  var its = itemsOf(rs);
  var prs = filteredPeriod();
  var infl = inflStats(its);
  renderOverview(rs, its, prs, infl);
  renderSpend(rs, its);
  renderPrices(rs, its);
  renderAnoms();
  paintPeriodPills();
}

/* полная перезагрузка: из IndexedDB + пересчёт категорий (LOGIC_VERSION) */
async function reload() {
  try {
    var recs = await window.X5Reader.loadAll();
    // схема категорий могла смениться (LOGIC_VERSION) — пересчитываем i.category
    // из названия, чтобы дашборд показывал текущие категории, а не старые из БД
    recs.forEach(function (r) { (r.items || []).forEach(function (i) { i.category = category(i.name); }); });
    cache.recs = recs;
    cache.series = buildSeries(recs);
    var seen = new Set();
    recs.forEach(function (r) { (r.items || []).forEach(function (i) { seen.add(i.category); }); });
    cache.cats = Array.from(seen).sort(function (a, b) { return a.localeCompare(b, 'ru'); });
  } catch (e) {
    console.error('[analytics] load:', e);
    cache.recs = []; cache.series = []; cache.cats = [];
  }
  paintSheetCategories();
  renderAll();
}

/* сегмент «Лидеры роста/падения» на «Ценах» */
document.querySelectorAll('#scr-prices .seg2 b').forEach(function (b, i) {
  b.addEventListener('click', function () { ui.infDir = i === 0 ? 1 : -1; renderAll(); });
});

/* подписка на фильтры: пересчёт экранов при любом изменении состояния */
if (window.X5Filters) window.X5Filters.on(function () { paintSheetCategories(); renderAll(); });

window.X5Analytics = {
  reload: reload,
  renderAll: renderAll,
  cats: function () { return cache.cats; },
  count: function () { return X5Filters.count(cache.recs); }, // для живого счётчика шторы
  ui: ui,
};

/* первый запуск: после X5Reader (порядок модулей в index.html) */
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', function () { reload(); });
} else {
  reload();
}
