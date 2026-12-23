// Синхронизация истории покупок X5 Клуб: fetch + turbo-stream -> normalize -> IndexedDB.
// Порт x5_client.py + x5_sync.py. Cookie прикладывает нативный OkHttp-мост
// (JsFetchBridge + webkit-cookiejar из CookieManager), в Node-тестах — мок fetch.

import { decode } from "../../vendor/turbo-stream.mjs";
import { normalize, extractPayload, monthRanges, DEFAULT_NETWORKS, LOGIC_VERSION } from "./normalize.js";
import { openDb } from "./store.js";

const API_URL = "https://x5club.ru/lk/history.data";
const REFRESH_URL = "https://x5club.ru/auth/refresh";
// Лоадер маршрута истории: отдаёт дату регистрации аккаунта (creationDate) —
// нижняя граница для режима «вся история» (см. historyStart). Ровно тот же
// эндпоинт, что и history.data, но GET с remix-маршрутами в query.
const LOADER_URL = API_URL + "?_routes=routes%2F_auth%2Croutes%2F_auth.lk%2Croutes%2F_auth.lk.history";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

// ---------- паузы ----------
// В Android-мосте chrome.storage нет (guard ниже), а в офлайн-тестах (Node)
// просто спим. Спим кусками: длинный setTimeout в headless WebView дешевле
// держать дробным, срез 15 с оставлен для симметрии с расширением.
const KEEPALIVE_STEP_MS = 15000;
async function sleep(ms) {
  let left = ms;
  while (left > 0) {
    const wait = Math.min(KEEPALIVE_STEP_MS, left);
    await new Promise((r) => setTimeout(r, wait));
    left -= wait;
    if (left > 0 && typeof chrome !== "undefined" && chrome.storage?.local) {
      try { await chrome.storage.local.get("__keepalive"); } catch { /* ignore */ }
    }
  }
}

export class X5AuthError extends Error {
  constructor(msg) { super(msg); this.name = "X5AuthError"; }
}

async function decodeText(text) {
  if (!text || !text.trim()) throw new Error("пустой ответ от X5");
  if (/^\s*</.test(text)) throw new X5AuthError("X5 вернул страницу логина — войдите на x5club.ru");
  const stream = new ReadableStream({
    start(c) { c.enqueue(new TextEncoder().encode(text)); c.close(); },
  });
  const result = await decode(stream);
  await result.done;
  return result.value === undefined ? null : result.value;
}

function redirectTarget(obj) {
  // протухшая сессия: 202 + {"redirect": "/auth/refresh", "status": 302}
  if (obj && typeof obj === "object" && typeof obj.redirect === "string") return obj.redirect;
  return null;
}

async function postHistory(page, dateFrom, dateTo, networks) {
  // Страница 0 — ровно как её шлёт сайт X5: isNewData=true без параметра page,
  // дальше page=1,2,… догрузка. Живой замер расширения 2026-12-09 (4 варианта,
  // ноябрь/декабрь): ответ на isNewData=true байт-в-байт совпал с page=0 (те же
  // чеки, тот же порядок), разница — только эхо-флаг isNewData в ответе.
  // Заголовок x-remix-response: yes на POST измерен как инертный — не шлём;
  // на GET-лоадере (creationMonth) он стоит, там его шлёт сам сайт.
  const params = page === 0
    ? { isNewData: "true", type: "receipts", from: dateFrom, to: dateTo, codeTc: networks }
    : { page: String(page), type: "receipts", from: dateFrom, to: dateTo, codeTc: networks };
  const body = new URLSearchParams(params);
  const resp = await fetch(API_URL, {
    method: "POST",
    headers: {
      "accept": "*/*",
      "content-type": "application/x-www-form-urlencoded;charset=UTF-8",
      "origin": "https://x5club.ru",
      "referer": "https://x5club.ru/",
      "user-agent": UA,
    },
    body: body.toString(),
    credentials: "include", // куки подставит нативный cookieJar моста
  });
  if (resp.status === 401 || resp.status === 403)
    throw new X5AuthError(`X5 отклонил cookie (HTTP ${resp.status})`);
  if (resp.status === 429)
    throw new Error("X5 ограничил частоту запросов (HTTP 429)");
  // 202 — «принято»: resp.ok истинен для 2xx, так что достаточно !ok;
  // редиректы в нативном мосте следует OkHttp (followRedirects), страница
  // логина ловится ниже по «<», а 3xx-ветка осталась для браузерного fetch
  if (!resp.ok)
    throw new Error(`HTTP ${resp.status} от X5`);
  const text = await resp.text();
  if (resp.status >= 300 && resp.status < 400)
    throw new X5AuthError("X5 редиректит на логин — сессия мертва");
  // мёртвая сессия на 202: X5 отдаёт turbo-stream, где внутри лежит redirect на /auth/...
  // Проверяем СЫРОЙ текст до decode: после декодирования redirect попадает в массив
  // (obj.redirect не существует), и ошибка уходила как «не найден список чеков» —
  // sync гонял 13 месяцев по 2 минуты вместо мгновенного «нет входа».
  if (text.includes('"redirect"') && text.includes('/auth/'))
    throw new X5AuthError("нет входа в X5 Клуб — откройте x5club.ru и войдите в аккаунт");
  return decodeText(text);
}

async function refreshSession() {
  // redirect:"manual" — как в расширении: 3xx здесь признак мёртвой сессии.
  // Нативный OkHttp-мост (followRedirects=false для запросов с этим флагом,
  // см. JsFetchBridge) вернёт 3xx как статус — semantic fetch сохранена.
  const resp = await fetch(REFRESH_URL, {
    headers: { "accept": "*/*", "referer": "https://x5club.ru/", "user-agent": UA },
    credentials: "include",
    redirect: "manual",
  });
  if (resp.status >= 400) throw new X5AuthError("обновить сессию не удалось — войдите на x5club.ru заново");
}

async function fetchPage(page, dateFrom, dateTo, networks) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const obj = await postHistory(page, dateFrom, dateTo, networks);
    const target = redirectTarget(obj);
    if (target && attempt === 1) { await refreshSession(); continue; }
    if (target) throw new X5AuthError(`X5 уводит на ${target} даже после обновления — войдите на x5club.ru`);
    return extractPayload(obj);
  }
  throw new Error("не удалось получить страницу истории X5");
}

async function loggedIn() {
  // проверка доступа без записи: одна страница за последние 45 дней
  const to = new Date().toISOString().slice(0, 10);
  const frm = new Date(Date.now() - 45 * 86400000).toISOString().slice(0, 10);
  const payload = await fetchPage(0, frm, to, DEFAULT_NETWORKS);
  return Array.isArray(payload && payload.receipts) ? payload.receipts.length : 0;
}

export async function check() {
  // живая проверка доступа одним запросом: при мёртвой сессии X5 ответит
  // 202+redirect — postHistory бросит X5AuthError, check пробросит его вверх
  const n = await loggedIn();
  return `cookie рабочий: получено ${n} чек(ов) на первой странице за 45 дней`;
}

// ---------- вся история: реальное начало данных ----------
// У аккаунта есть дата регистрации (creationDate) — X5 отдаёт её в лоадере
// маршрута истории. От неё (и месяцев раньше: X5 показывает покупки и до
// регистрации) идём назад, пока не упрёмся в два пустых месяца подряд —
// так режим «вся история» находит начало данных без ручной глубины.
const HISTORY_FLOOR = "2010-01-01"; // ниже не уходим, даже если пусто не найдено
const PROBE_LIMIT = 240;            // не больше 20 лет назад
const PROBE_EMPTY_STOP = 2;         // две пустые подряд — данные кончились

export function parseCreationMonth(text) {
  const m = /"creationDate","(\d{4})-(\d{2})-/.exec(String(text || ""));
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]);
  if (!Number.isInteger(y) || y < 2000 || !(mo >= 1 && mo <= 12)) return null;
  return { y, m: mo };
}

async function creationMonth() {
  // лоадер — вспомогательный: при любой ошибке просто стартуем глубже (fallback)
  try {
    const resp = await fetch(LOADER_URL, {
      headers: {
        "accept": "*/*",
        "x-remix-response": "yes",
        "origin": "https://x5club.ru",
        "referer": "https://x5club.ru/",
        "user-agent": UA,
      },
      credentials: "include",
    });
    if (!resp.ok) return null;
    return parseCreationMonth(await resp.text());
  } catch { return null; }
}

function monthLastDay(monthStart) {
  const [y, m] = monthStart.slice(0, 7).split("-").map(Number);
  const nm = m === 12 ? 1 : m + 1;
  const ny = m === 12 ? y + 1 : y;
  const dd = new Date(Date.UTC(ny, nm - 1, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

function shiftMonth(iso, delta) {
  let [y, m] = iso.slice(0, 7).split("-").map(Number);
  m += delta;
  while (m > 12) { m -= 12; y++; }
  while (m < 1) { m += 12; y--; }
  return `${y}-${String(m).padStart(2, "0")}-01`;
}

async function monthHasReceipts(monthStart, networks) {
  const today = new Date().toISOString().slice(0, 10);
  if (monthStart > today) return false;
  let to = monthLastDay(monthStart);
  if (to > today) to = today;
  const payload = await fetchPage(0, monthStart, to, networks);
  return (payload.receipts || []).length > 0;
}

// Начало истории: месяц регистрации, затем назад до двух пустых месяцев подряд.
// Ошибки здесь не поднимаются в sync(): сеть/сессия отвалились — возвращаем
// что нашли, а настоящий прогон сообщит о проблеме сам (включая auth-ошибку).
export async function historyStart(networks = DEFAULT_NETWORKS, log = console.log) {
  const anchor = await creationMonth();
  // даты регистрации нет — не гадаем: стартуем с максимальной глубины (60 мес).
  // Пустой месяц в основном прогоне стоит одного запроса, что дешевле поиска.
  if (!anchor) {
    return new Date(Date.now() - Math.round(30.44 * 60) * 86400000)
      .toISOString().slice(0, 7) + "-01";
  }
  let cur = `${anchor.y}-${String(anchor.m).padStart(2, "0")}-01`;
  let earliest = cur, empties = 0;
  for (let i = 0; i < PROBE_LIMIT && empties < PROBE_EMPTY_STOP; i++) {
    if (cur < HISTORY_FLOOR) break;
    let has = false;
    try {
      has = await monthHasReceipts(cur, networks);
    } catch (e) {
      log(`поиск начала истории остановлен на ${cur}: ${String(e && e.message || e)}`);
      break;
    }
    if (has) { empties = 0; earliest = cur; }
    else empties++;
    cur = shiftMonth(cur, -1);
  }
  return earliest;
}

// ---------- sync ----------
// Важно: sync() НЕ бросает auth-ошибки — при первой же X5AuthError останавливает весь
// прогон (дальнейшие месяцы бессмысленны), складывает текст в authError результата и
// сразу сообщает наружу через onAuthError (SyncEngine пишет статус входа не дожидаясь
// конца прогона). Сам sync остаётся чистым и тестируемым в Node.
export async function sync({ months = 12, from, to, allHistory = false, networks = DEFAULT_NETWORKS, maxPages = 200, delayMs = 600, log = console.log, onProgress = null, onAuthError = null } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  const toD = to || today;
  let fromD = from;
  if (!fromD && allHistory) {
    // фаза поиска начала: прогресс без месяца — UI показывает «Подготовка…»
    if (onProgress) onProgress({ done: 0, total: 0, month: "…" });
    fromD = await historyStart(networks, log);
    log(`вся история: данные с ${fromD}`);
  }
  if (!fromD) fromD = new Date(Date.now() - Math.round(30.44 * months) * 86400000).toISOString().slice(0, 10);

  const db = await openDb();
  const stats = { new: 0, upd: 0, skipped: 0 };
  const monthErrors = [];
  let authError = null; // текст первой X5AuthError за прогон — для статуса входа
  const ranges = monthRanges(fromD, toD);

  for (let mi = 0; mi < ranges.length; mi++) {
    const [mFrom, mTo] = ranges[mi];
    if (onProgress) onProgress({ done: mi, total: ranges.length, month: mFrom.slice(0, 7) });

    // месяц: одна повторная попытка (разовые отказы X5/сети — норма), иначе записали и дальше
    try {
      await syncMonth(db, mFrom, mTo, { networks, maxPages, delayMs, stats, log });
    } catch (e) {
      const msg = String(e && e.message || e);
      monthErrors.push(`${mFrom.slice(0, 7)}: ${msg}`);
      if (e instanceof X5AuthError) {
        // доступ не восстановится за 60 с: долбить оставшиеся месяцы бессмысленно —
        // останавливаем весь прогон сразу и сообщаем наружу мгновенно
        authError = authError || msg;
        if (onAuthError) { try { onAuthError(msg); } catch { /* ignore */ } }
        break;
      }
      // не-auth: одна повторная попытка того же месяца, иначе записали и идём дальше.
      // 429 — X5 просит помедленнее: ждём 2 минуты вместо обычной минуты
      const wait = msg.includes("429") ? 120000 : 60000;
      log(`месяц ${mFrom}: попытка 1 упала (${msg}), повтор через ${wait/1000} с`);
      await sleep(wait);
      try {
        await syncMonth(db, mFrom, mTo, { networks, maxPages, delayMs, stats, log });
      } catch (e2) {
        const msg2 = String(e2 && e2.message || e2);
        monthErrors.push(`${mFrom.slice(0, 7)}: ${msg2}`);
        if (e2 instanceof X5AuthError) {
          authError = authError || msg2;
          if (onAuthError) { try { onAuthError(msg2); } catch { /* ignore */ } }
          break;
        }
        log(`месяц ${mFrom}..${mTo} не загрузился: ${msg2}`);
      }
    }
  }
  if (onProgress) onProgress({ done: ranges.length, total: ranges.length, month: "готово" });

  const total = await countReceipts(db);
  await saveMeta(db, { lastSync: new Date().toISOString(), logicVersion: LOGIC_VERSION });
  const partial = monthErrors.length > 0;
  return {
    ...stats, total,
    discountSum: Math.round((stats.discountSum || 0) * 100) / 100,
    from: fromD, to: toD,
    partial, error: partial ? monthErrors.join("; ") : null,
    authError, // null — доступ не отвергался; текст — почему X5 не пустил
  };
}

async function syncMonth(db, mFrom, mTo, { networks, maxPages, delayMs, stats, log }) {
  const seen = new Set();
  let got = 0;
  for (let page = 0; page < maxPages; page++) {
    if (page) await sleep(delayMs);
    const payload = await fetchPage(page, mFrom, mTo, networks);
    const recs = payload.receipts;
    if (!recs.length) break;
    const ids = recs.map((r) => String(r.rtlTxnId || r.fiscalNum || ""));
    if (ids.length && ids.every((i) => !i || seen.has(i))) {
      log(`X5 повторяет страницу ${page}, останавливаюсь`);
      break;
    }
    ids.forEach((i) => i && seen.add(i));
    for (const raw of recs) {
      const rec = normalize(raw);
      if (!rec.receiptDate) { stats.skipped++; continue; }
      const st = await putReceipt(db, rec);
      stats[st]++;
      stats.discountSum = (stats.discountSum || 0) + (rec.discount || 0);
    }
    got += recs.length;
  }
  return got;
}

// ---------- store helpers (в store.js лежит схема, тут — записи) ----------
async function putReceipt(db, rec) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["receipts", "items"], "readwrite");
    const rStore = tx.objectStore("receipts");
    const iStore = tx.objectStore("items");
    const getReq = rStore.get(rec.id);
    getReq.onsuccess = () => {
      const status = getReq.result ? "upd" : "new";
      rStore.put(rec);
      // DELETE + insert позиций, как в ПК-проекте (запись идемпотентна)
      const idx = iStore.index("receipt");
      const delReq = idx.openCursor(IDBKeyRange.only(rec.id));
      delReq.onsuccess = () => {
        const cur = delReq.result;
        if (cur) { cur.delete(); cur.continue(); }
        else {
          rec.items.forEach((it, n) => iStore.put({ ...it, receiptId: rec.id, lineNo: n + 1 }));
        }
      };
      tx.oncomplete = () => resolve(status);
      tx.onerror = () => reject(tx.error);
    };
    getReq.onerror = () => reject(getReq.error);
  });
}

async function countReceipts(db) {
  return new Promise((resolve, reject) => {
    const req = db.transaction("receipts").objectStore("receipts").count();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveMeta(db, meta) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("meta", "readwrite");
    for (const [k, v] of Object.entries(meta)) tx.objectStore("meta").put(v, k);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

// ---------- выгрузка для дашборда ----------
export async function loadAll() {
  const db = await openDb();
  const receipts = await new Promise((resolve, reject) => {
    const req = db.transaction("receipts").objectStore("receipts").getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  receipts.sort((a, b) =>
    (a.receiptDate + (a.receiptTime || "")).localeCompare(b.receiptDate + (b.receiptTime || "")));
  // позиции одним проходом и группировкой по receiptId: раньше на каждый чек
  // открывалась отдельная транзакция по индексу — на больших базах это заметно медленнее
  const items = await new Promise((resolve, reject) => {
    const req = db.transaction("items").objectStore("items").getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const byReceipt = new Map();
  for (const it of items) {
    if (!byReceipt.has(it.receiptId)) byReceipt.set(it.receiptId, []);
    byReceipt.get(it.receiptId).push(it);
  }
  for (const r of receipts) {
    r.items = (byReceipt.get(r.id) || []).sort((a, b) => a.lineNo - b.lineNo);
  }
  return receipts;
}
