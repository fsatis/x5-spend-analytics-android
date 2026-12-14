// Синхронизация истории покупок X5 Клуб: fetch + turbo-stream -> normalize -> IndexedDB.
// Порт x5_client.py + x5_sync.py. Cookie прикладывает сам браузер (host_permissions),
// поэтому вся обвязка cookie/HAR из ПК-проекта здесь не нужна.

import { decode } from "../../vendor/turbo-stream.mjs";
import { normalize, extractPayload, monthRanges, DEFAULT_NETWORKS, LOGIC_VERSION } from "./normalize.js";
import { openDb } from "./store.js";

const API_URL = "https://x5club.ru/lk/history.data";
const REFRESH_URL = "https://x5club.ru/auth/refresh";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

// ---------- паузы с keepalive ----------
// MV3 убивает service worker после ~30 с простоя: длинный setTimeout не спасает,
// Chrome активно завершает «спящий» воркер посреди синка. Спим кусками по 15 с,
// между кусками вызов chrome.storage сбрасывает idle-таймер. В офлайн-тестах
// (Node) chrome нет — просто спим.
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
  const body = new URLSearchParams({
    page: String(page), type: "receipts", from: dateFrom, to: dateTo, codeTc: networks,
  });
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
    credentials: "include",   // cookie браузера идут сами
  });
  if (resp.status === 401 || resp.status === 403)
    throw new X5AuthError(`X5 отклонил cookie (HTTP ${resp.status})`);
  if (resp.status === 429)
    throw new Error("X5 ограничил частоту запросов (HTTP 429)");
  if (!resp.ok && ![202].includes(resp.status))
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
  // браузер сам применит Set-Cookie; нам нужно лишь дёрнуть эндпоинт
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

// ---------- sync ----------
// Важно: sync() НЕ бросает auth-ошибки — при первой же X5AuthError останавливает весь
// прогон (дальнейшие месяцы бессмысленны), складывает текст в authError результата и
// сразу сообщает наружу через onAuthError (service worker пишет статус входа в
// chrome.storage не дожидаясь конца прогона — баннер в попапе появляется мгновенно).
// Сам sync остаётся чистым и тестируемым в Node.
export async function sync({ months = 12, from, to, networks = DEFAULT_NETWORKS, maxPages = 200, delayMs = 600, log = console.log, onProgress = null, onAuthError = null } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  const toD = to || today;
  const fromD = from || new Date(Date.now() - Math.round(30.44 * months) * 86400000).toISOString().slice(0, 10);

  const db = await openDb();
  const stats = { new: 0, upd: 0, skipped: 0 };
  let discountSum = 0;
  const monthErrors = [];
  let authError = null; // текст первой X5AuthError за прогон — для статуса входа в попапе
  const ranges = monthRanges(fromD, toD);

  for (let mi = 0; mi < ranges.length; mi++) {
    const [mFrom, mTo] = ranges[mi];
    if (onProgress) onProgress({ done: mi, total: ranges.length, month: mFrom.slice(0, 7) });

    // месяц: одна повторная попытка (разовые отказы X5/сети — норма), иначе падаем
    let got = 0;
    try {
      got = await syncMonth(db, mFrom, mTo, { networks, maxPages, delayMs, stats, log });
    } catch (e) {
      const msg = String(e && e.message || e);
      monthErrors.push(`${mFrom.slice(0, 7)}: ${msg}`);
      if (e instanceof X5AuthError) {
        // доступ не восстановится за 60 с: долбить оставшиеся месяцы бессмысленно —
        // останавливаем весь прогон сразу и сообщаем наружу мгновенно (баннер в попапе)
        authError = authError || msg;
        if (onAuthError) { try { onAuthError(msg); } catch { /* ignore */ } }
        break;
      }
      // не-auth: одна повторная попытка того же месяца, иначе записали и идём дальше.
      // 429 — X5 просит помедленнее: ждём 2 минуты вместо обычной минуты
      const wait = msg.includes("429") ? 120000 : 60000;
      log(`месяц ${mFrom}: попытка 1 упала (${msg}), повтор через ${wait/1000} с`);
      await sleep(wait); // пауза с keepalive: не даём MV3 убить воркер
      try {
        got = await syncMonth(db, mFrom, mTo, { networks, maxPages, delayMs, stats, log });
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
    void got;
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
      // DELETE + insert позиций, как в ПК-проекте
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
    for (const [k, v] of Object.entries(meta)) tx.objectStore("meta").put({ k, v });
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

// ---------- выгрузка для дашборда: та же форма DATA, что в build_dashboard.py ----------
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
