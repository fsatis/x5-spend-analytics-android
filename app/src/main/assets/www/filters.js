/* filters.js — единое состояние фильтров дашборда (ESM).
 *
 * Один источник правды для вкладок «Чеки», аналитических экранов и шторы
 * фильтров: период (30/90/365/месяц), тип чека (магазин/доставка),
 * категория, поисковая строка. Загружается раньше app.js (module defer),
 * поэтому app.js находит готовый window.X5Filters.
 *
 * Контракт:
 *   X5Filters.state             — текущее состояние (q, days, month, pt, cat)
 *   X5Filters.matches(rec)      — чек проходит фильтры (для реестра «Чеков»)
 *   X5Filters.passItem(rec, i)  — позиция проходит категорию/поиск
 *   X5Filters.spendOf(rec)      — «расходы» чека с учётом фильтров позиций
 *   X5Filters.count(receipts)   — сколько чеков проходит фильтры
 *   X5Filters.apply(patch)     — изменить состояние и оповестить слушателей
 *   X5Filters.reset()          — сброс (кнопка «Сбросить» и пустая выборка)
 *   X5Filters.on(fn)          — подписка на изменения (fn вызовется сразу)
 *   X5Filters.activeCount()    — число активных фильтров (плашка «Фильтры · N»)
 *   X5Filters.activeChips()    — подписи активных фильтров (чипы над реестром)
 *   X5Filters.minDate()        — нижняя граница окна периода или null
 *
 * Семантика портирована из расширения (main.js): период и тип чека — свойства
 * чека (влияют на KPI и графики), категория и поиск — свойства позиций (влияют
 * только на суммы позиций, см. spendOf).
 */
const state = { q: '', days: 90, month: 'all', pt: 'all', cat: 'all' };

const MONTHS_RU = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const MONTHS_RU_FULL = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];

function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const PERIOD_DAYS = { '30 дней': 30, '90 дней': 90, '365 дней': 365 };

/* Нижняя граница окна пресета «N дней» (или null при «Месяц»/«Всё») */
function minDate() {
  return state.days && state.days !== 'all'
    ? new Date(Date.now() - state.days * 86400000).toISOString().slice(0, 10)
    : null;
}

function inPeriod(rec) {
  if (state.month !== 'all' && String(rec.receiptDate || '').slice(0, 7) !== state.month) return false;
  const minD = minDate();
  if (minD && String(rec.receiptDate || '') < minD) return false;
  return true;
}

function typeMatches(rec) {
  // старые синки без purchaseType — покупка в магазине (см. isDelivery в normalize.js)
  var del = /deliver|достав/i.test(String(rec.purchaseType || ''));
  if (state.pt === 'delivery') return del;
  if (state.pt === 'shop') return !del;
  return true;
}

/* Категория чека: позиция с этой категорией есть в чеке (для «Чеков» целиком).
   Категория хранится у позиций; пустые чеки без позиций фильтр отбрасывает. */
function catMatches(rec) {
  if (state.cat === 'all') return true;
  var items = rec.items || [];
  for (var i = 0; i < items.length; i++) if (items[i].category === state.cat) return true;
  return false;
}

function qMatches(rec) {
  var q = state.q.trim().toLowerCase();
  if (!q) return true;
  var hay = ((rec.brand || '') + ' ' + (rec.place || '') + ' ' + (rec.items || []).map(function (i) { return i.name || ''; }).join(' ')).toLowerCase();
  return hay.includes(q);
}

function matches(rec) {
  return inPeriod(rec) && typeMatches(rec) && catMatches(rec) && qMatches(rec);
}

/* Позиция проходит фильтры категории/поиска (как passItem в расширении):
   поиск ищет и по названию позиции, и по магазину/точке чека. */
function passItem(rec, it) {
  if (state.cat !== 'all' && it.category !== state.cat) return false;
  var q = state.q.trim().toLowerCase();
  if (q && !String(it.name || '').toLowerCase().includes(q) &&
      !((rec.brand || '') + ' ' + (rec.place || '')).toLowerCase().includes(q)) return false;
  return true;
}

/* «Расходы» чека по фильтрам позиций: без фильтров — полная сумма, при
   фильтре категории/поиска — сумма только прошедших позиций (как spendOf). */
function spendOf(rec) {
  if (state.cat === 'all' && !state.q.trim()) return rec.total || 0;
  var s = 0;
  (rec.items || []).forEach(function (it) { if (passItem(rec, it)) s += it.total || 0; });
  return s;
}

function count(receipts) {
  var n = 0;
  for (var i = 0; i < receipts.length; i++) if (matches(receipts[i])) n++;
  return n;
}

function activeCount() {
  var n = 0;
  if (state.q.trim()) n++;
  if (state.month !== 'all') n++;
  if (state.pt !== 'all') n++;
  if (state.cat !== 'all') n++;
  return n;
}

function activeChips() {
  var out = [];
  if (state.month !== 'all') {
    var p = state.month.split('-');
    var mi = +p[1] - 1;
    out.push({ k: 'month', t: +p[1] + ' ' + (MONTHS_RU[mi] || 'мес.') + ' ' + p[0] });
  }
  if (state.days && state.days !== 'all' && state.month === 'all') out.push({ k: 'days', t: state.days + ' дней' });
  if (state.pt !== 'all') out.push({ k: 'pt', t: state.pt === 'delivery' ? 'Доставка' : 'Магазин' });
  if (state.cat !== 'all') out.push({ k: 'cat', t: state.cat });
  if (state.q.trim()) out.push({ k: 'q', t: '«' + state.q.trim() + '»' });
  return out;
}

var listeners = [];

function emit() {
  listeners.forEach(function (fn) { try { fn(state); } catch (e) { console.error('[filters]', e); } });
}

function apply(patch) {
  Object.assign(state, patch || {});
  emit();
}

function setListener(fn) { listeners.push(fn); try { fn(state); } catch (e) { console.error('[filters]', e); } }

function reset() {
  Object.assign(state, { q: '', days: 90, month: 'all', pt: 'all', cat: 'all' });
  emit();
}

window.X5Filters = {
  state: state,
  matches: matches,
  passItem: passItem,
  spendOf: spendOf,
  count: count,
  minDate: minDate,
  activeCount: activeCount,
  activeChips: activeChips,
  apply: apply,
  on: setListener,
  reset: reset,
  esc: esc,
};
