/* sync.test.mjs — пути ошибок драйвера ext/logic/sync.js с моком fetch (фаза 3 ревью 14.12).
 * Импортируются РЕАЛЬНЫЕ байты sync.js + его цепочка (normalize.js, store.js, vendor/turbo-stream.mjs).
 * globalThis.indexedDB — минимальный стаб (sync() открывает БД первым делом, check() — нет; на каждый
 * вызов транзакции/стора — свежий объект с авто-огнём oncomplete/onsuccess сразу после присваивания).
 * globalThis.setTimeout — мгновенный в тестах (sync() честно спит 120 с на 429 — тайминг вне теста).
 * Успех check()/sync() требует настоящего decode turbo-stream (формат X5 из первых рук недоступен
 * в тесте) — этот случай отмечен как честный пробел, не заполнен выдумкой.
 */
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => {
  const id = Math.floor(Math.random() * 1e9);
  queueMicrotask(() => { if (typeof fn === "function") fn(...args); else if (fn) eval(fn); });
  return id;
};
globalThis.clearTimeout = () => {};

const autoReq = (result) => {
  const r = { result, onsuccess: null, onerror: null };
  queueMicrotask(() => { if (r.onsuccess) r.onsuccess({ target: r }); });
  return r;
};

const txBase = {
  objectStore() { return this; },
  createIndex() { return this; },
  index() { return this; },
  getAll() { return autoReq([]); },
  count() { return autoReq(0); },
  get() { return autoReq(undefined); },
  put() { return autoReq(undefined); },
  openCursor() { return autoReq(null); },
};
function makeTx() {
  const tx = { ...txBase, oncomplete: null, onerror: null };
  queueMicrotask(() => { if (tx.oncomplete) tx.oncomplete({ target: tx }); });
  return tx;
}

const fakeDb = {
  name: "x5spend",
  objectStoreNames: { contains() { return false; } },
  transaction() { return makeTx(); },
  objectStore() { return makeTx(); },
  createObjectStore() { return makeTx(); },
  close() {},
};
let fired = false;
globalThis.indexedDB = {
  databases() { return Promise.resolve([]); },
  open(name, ver) {
    const req = { result: fakeDb, onsuccess: null, onerror: null, onupgradeneeded: null };
    if (!fired) {
      fired = true;
      queueMicrotask(() => {
        if (req.onupgradeneeded) req.onupgradeneeded({ target: req });
        if (req.onsuccess) req.onsuccess({ target: req });
      });
    }
    return req;
  },
};

const textBody = (status, body) => ({
  status,
  ok: status >= 200 && status < 300,
  text: async () => body,
});

function mockFetch(responses) {
  let i = 0;
  globalThis.fetch = async () => responses[i++ % responses.length] ?? responses[responses.length - 1];
}
function clearMock() { delete globalThis.fetch; delete globalThis.indexedDB; globalThis.setTimeout = realSetTimeout; }

describe("sync.js — классификация до decode (главный шов: мёртвая сессия)", () => {
  after(() => clearMock());

  it("401/403 → X5AuthError (куки отвергнуты)", async () => {
    mockFetch([textBody(401, "")]);
    const { check, X5AuthError } = await import("../../main/assets/www/ext/logic/sync.js");
    await assert.rejects(check, X5AuthError);
    mockFetch([textBody(403, "")]);
    await assert.rejects(check, X5AuthError);
  });

  it("429 → Error про частоту, не X5AuthError", async () => {
    mockFetch([textBody(429, "")]);
    const { check } = await import("../../main/assets/www/ext/logic/sync.js");
    await assert.rejects(check, (e) => !(e && e.name === "X5AuthError"));
  });

  it("202 + сырой текст с redirect/auth ДО decode → X5AuthError (не «не найден список чеков»)", async () => {
    mockFetch([textBody(202, '{"redirect":"/auth/refresh","status":302}')]);
    const { check, X5AuthError } = await import("../../main/assets/www/ext/logic/sync.js");
    await assert.rejects(check, X5AuthError);
  });

  it("200 страница логина («<…») → X5AuthError до decode", async () => {
    mockFetch([textBody(200, "<html><body>войдите</body></html>")]);
    const { check, X5AuthError } = await import("../../main/assets/www/ext/logic/sync.js");
    await assert.rejects(check, X5AuthError);
  });

  it("check(): 200-мусор либо резолвится, либо отказ не-X5AuthError — decode-формат вне теста", async () => {
    mockFetch([textBody(200, '{"receipts":[]}')]);
    const { check, X5AuthError } = await import("../../main/assets/www/ext/logic/sync.js");
    await check().then(
      () => {},
      (e) => { assert.ok(!(e instanceof Error && e.name === "X5AuthError"), "успех не должен становиться auth-ошибкой: " + e.message); }
    );
  });

  it("sync() не бросает X5AuthError наружу — собирает authError и останавливает прогон", async () => {
    mockFetch([textBody(401, "")]);
    const { sync } = await import("../../main/assets/www/ext/logic/sync.js");
    const r = await sync({ months: 1, from: "2026-12-01", to: "2026-12-10", log: () => {} });
    assert.ok(typeof r === "object" && r !== null, "sync() возвращает объект, не бросает");
    assert.ok(
      String(r.authError ?? r.error ?? r.message ?? "").includes("401"),
      "в результате должен остаться след 401: " + JSON.stringify(r),
    );
  });

  it("sync() на 429 не молчит — след лимита частоты в результате", async () => {
    mockFetch([textBody(429, "")]);
    const { sync } = await import("../../main/assets/www/ext/logic/sync.js");
    const r = await sync({ months: 1, from: "2026-12-01", to: "2026-12-10", log: () => {} });
    const s = String(r.authError ?? r.error ?? r.message ?? JSON.stringify(r));
    assert.ok(s.includes("429") || s.includes("ограничил частоту"), "след 429/частоты: " + s);
  });

  it("первая страница уходит isNewData=true без page (форма сайта, бэкпорт расширения)", async () => {
    const bodies = [];
    globalThis.fetch = async (url, init) => {
      bodies.push({ url: String(url), body: String(init && init.body || "") });
      return textBody(200, '{"receipts":[]}');
    };
    const { check } = await import("../../main/assets/www/ext/logic/sync.js");
    // тело-мусор не декодируется как turbo-stream — ожидаем отказ НЕ-auth класса,
    // форма запроса при этом уже зафиксирована в bodies
    await check().then(
      () => {},
      (e) => { assert.ok(!(e && e.name === "X5AuthError"), "мусорный 200 — не auth-ошибка: " + e.message); }
    );
    const first = bodies.find((b) => b.url.includes("history.data"));
    assert.ok(first, "был запрос history.data");
    assert.ok(first.body.includes("isNewData=true"), "страница 0 — isNewData=true: " + first.body);
    assert.ok(!/(^|&)page=/.test(first.body), "у страницы 0 нет параметра page: " + first.body);
  });

  it("parseCreationMonth: месяц регистрации из лоадера; мусор и пусто — null", async () => {
    const { parseCreationMonth } = await import("../../main/assets/www/ext/logic/sync.js");
    assert.deepEqual(parseCreationMonth('…"creationDate","2019-05-12"…'), { y: 2019, m: 5 });
    assert.equal(parseCreationMonth('…"creationDate","1999-05-12"…'), null); // раньше 2000 — мусор
    assert.equal(parseCreationMonth("no date here"), null);
    assert.equal(parseCreationMonth(""), null);
  });

  it("sync({allHistory:true}): лоадер спрашивает creationDate, стартовая точка — от него", async () => {
    // лоадер — GET с _routes; основная форма — POST history.data
    const calls = [];
    globalThis.fetch = async (url) => {
      const u = String(url);
      calls.push(u);
      if (u.includes("_routes=")) {
        return textBody(200, '…"creationDate","2026-01-15"…');
      }
      // история: все месяцы пустые -> поиск начала быстро упрётся в 2 пустых подряд
      return textBody(200, '{"receipts":[]}');
    };
    const { sync, X5AuthError } = await import("../../main/assets/www/ext/logic/sync.js");
    const r = await sync({ allHistory: true, to: "2026-12-10", log: () => {} });
    assert.ok(calls.some((u) => u.includes("_routes=")), "лоадер creationDate запрошен");
    assert.equal(r.authError, null);
    assert.ok(!(r instanceof X5AuthError));
    // начало истории — не дальше месяца регистрации (пустые месяцы не расширяют окно)
    assert.ok(r.from <= "2026-01-31", "from не позже месяца регистрации: " + r.from);
  });
});
