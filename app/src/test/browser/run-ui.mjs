/* run-ui.mjs — headless-харнесс веб-слоя x5-дашборда (слой 2).
 * Не Playwright-тест-раннер: один node-скрипт, сам гоняет chromium со свежей страницей
 * index.html (реальные байты www: bridge.js + app-reader.js + app.js) и sync.html
 * (реальная цепочка sync-core.js ESM-импорта), со стабом моста window.X5App в addInitScript
 * ДО загрузки страницы. Проверяет кнопки, табы, штору фильтров, чипы глубины,
 * пагинацию «Чеков» из настоящей IndexedDB, CSV-выгрузку, оба места тоста о завершении
 * синка и guard в headless-контексте, где window.X5Reader нет.
 * Выход: строки ok/not ok + финальная «UI HARNESS: PASS|FAIL (n)», exit code 0/1.
 * Сеть не нужна: sync.html грузится с локального сервера, а fetch на x5club.ru
 * в стабе sync-страницы подменён детерминированным пустым ответом — прогрев runSync
 * после загрузки пишет только в записанные стабы (снимок счётчиков до вызова).
 * Клики через element.click() в page.evaluate, не page.click: вёрстка дашборда
 * в headless-хроме при 480px режет контролы иначе, чем в телефонном WebView — проверяется
 * проводка обработчиков (видимые глазу состояния: штору видно/скрыто, классы, localStorage,
 * счётчики), а не геометрия (390px — наблюдение, не гейт).
 */
import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WWW = resolve(__dirname, '..', '..', 'main', 'assets', 'www');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml' };

let fails = 0; let n = 0;
function verdict(name, cond, extra) {
  n++;
  if (cond) { console.log('ok ' + n + ' - ' + name); return; }
  fails++;
  console.log('not ok ' + n + ' - ' + name + (extra ? ' (' + extra + ')' : ''));
}

const server = createServer((req, res) => {
  let p = (req.url === '/' || req.url === '') ? '/index.html' : decodeURIComponent(req.url.split('?')[0]);
  const file = resolve(WWW, p.startsWith('/') ? p.slice(1) : 'index.html');
  readFile(file).then((buf) => {
    const ext = file.slice(file.lastIndexOf('.'));
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'text/plain; charset=utf-8' });
    res.end(buf);
  }).catch(() => { res.writeHead(404); res.end('not found: ' + p); });
});

function stubs() {
  return () => {
    const calls = { toast: [], syncNow: [], logout: [], openLogin: [], eraseData: [], exportCsv: [] };
    window.X5App = {
      toast: (m) => calls.toast.push(String(m)),
      syncNow: () => calls.syncNow.push(1),
      logout: () => calls.logout.push(1),
      openLogin: () => calls.openLogin.push(1),
      eraseData: () => calls.eraseData.push(1),
      exportCsv: (f, c) => calls.exportCsv.push([String(f), String(c)]),
      getSyncState: () => JSON.stringify(window.__stubState || { status: 'idle', lastRun: 0, message: '', monthsDone: 0, monthsTotal: 0, nextPeriodicHours: 6 }),
      hasSession: () => false,
      appVersion: () => '1.7.12-android.1',
    };
    window.__x5uiCalls = calls;
    const hist = { replace: [], push: [], back: 0 };
    const rs = history.replaceState.bind(history), ps = history.pushState.bind(history), bk = history.back.bind(history);
    history.replaceState = (s) => { hist.replace.push(s); rs(s, '', location.pathname); };
    history.pushState = (s) => { hist.push.push(s); ps(s, '', location.pathname); };
    history.back = () => { hist.back++; bk(); };
    window.__x5uiHistory = hist;
  };
}

async function main() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  for (const probeUrl of ['/index.html', '/sync/sync.html', '/sync/sync-core.js', '/ext/logic/sync.js']) {
    try {
      const pr = await fetch('http://localhost:' + port + probeUrl);
      console.log('DEBUG preflight ' + probeUrl + ' status=' + pr.status);
    } catch (e) { console.log('DEBUG preflight ' + probeUrl + ' ERR ' + (e && e.message)); }
  }
  const browser = await chromium.launch({ headless: true });
  try {
    // ---- страница дашборда ----
    const page = await browser.newPage({ viewport: { width: 480, height: 800 } });
    await page.addInitScript(stubs());
    await page.goto('http://localhost:' + port + '/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.X5Reader !== 'undefined' && typeof window.__x5RefreshSync === 'function');

    const ev = (fn) => page.evaluate(fn);
    const clk = (sel) => page.evaluate((s) => { const el = document.querySelector(s); if (!el) throw new Error('нет элемента: ' + s); el.click(); }, sel);

    verdict('пустое хранилище — честное «Чеков пока нет», не демо',
      await ev(() => document.getElementById('recs').textContent.includes('Чеков пока нет') && document.getElementById('recsCount').textContent === '0 чеков · реестр'));
    verdict('#recsNav скрыт на пустом хранилище',
      await ev(() => { const el = document.getElementById('recsNav'); return !el || el.hidden; }));
    verdict('бейдж «без натива» виден в браузерном режиме (!window.X5.native)',
      await ev(() => document.getElementById('demoBadge') && !document.getElementById('demoBadge').hidden));
    verdict('демо-строк «демо · реестр» в #recs нет',
      await ev(() => !document.getElementById('recs').textContent.includes('демо · реестр')));

    verdict('таб Расходы: #scr-spend получает on, обзор снимает',
      await clk('#bnav [data-scr="spend"]').then(() => ev(() => document.getElementById('scr-spend').classList.contains('on') && !document.getElementById('scr-overview').classList.contains('on'))));
    verdict('showTab пишет history.replaceState({tab})',
      await ev(() => window.__x5uiHistory.replace.some((s) => s && s.tab === 'spend')));

    verdict('клик «Фильтры» открывает штору (#veil/#sheet видимы, pushState {sub:sheet})',
      await clk('#filtersPill').then(() => ev(() => !document.getElementById('veil').hidden && !document.getElementById('sheet').hidden && window.__x5uiHistory.push.some((s) => s && s.sub === 'sheet'))));
    verdict('клик по шторе (history.back) закрывает штору',
      await clk('#veil').then(() => ev(() => document.getElementById('veil').hidden && document.getElementById('sheet').hidden)));

    verdict('чип периода в шторе ставит .on и снимает с соседей',
      await clk('#sheet [data-group="period"] .chip:nth-child(2)').then(() => ev(() => {
        const chips = [...document.querySelectorAll('#sheet [data-group="period"] .chip')];
        return chips[1].classList.contains('on') && chips.every((c, i) => i === 1 || !c.classList.contains('on'));
      })));
    verdict('«Сбросить» гасит .on у всех чипов шторы',
      await clk('#filterReset').then(() => ev(() => [...document.querySelectorAll('#sheet .chip')].every((c) => !c.classList.contains('on')))));

    verdict('чип глубины 24 пишет window.__x5SyncMonths и localStorage 24',
      await clk('#depthSeg b:nth-child(2)').then(() => ev(() => window.__x5SyncMonths === 24 && localStorage.getItem('x5-sync-months') === '24')));

    verdict('кнопка «Обновить сейчас» зовёт window.X5App.syncNow',
      await clk('#btnSync').then(() => ev(() => window.__x5uiCalls.syncNow.length === 1)));
    verdict('кнопка «Выйти» зовёт window.X5App.logout',
      await clk('#btnLogout').then(() => ev(() => window.__x5uiCalls.logout.length === 1)));

    // ---- 60 чеков в настоящую IndexedDB → пагинация/CSV ----
    await ev(async () => {
      await new Promise((resolve, reject) => {
        const req = indexedDB.open('x5spend', 2);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('receipts')) { const s = db.createObjectStore('receipts', { keyPath: 'id' }); s.createIndex('date', 'receiptDate'); s.createIndex('network', 'network'); }
          if (!db.objectStoreNames.contains('items')) { const s = db.createObjectStore('items', { autoIncrement: true }); s.createIndex('receipt', 'receiptId'); }
          if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
        };
        req.onsuccess = () => {
          const db = req.result, tx = db.transaction(['receipts', 'items'], 'readwrite');
          const rs = tx.objectStore('receipts'), is = tx.objectStore('items');
          let left = 60;
          (function next() {
            if (left === 0) { tx.oncomplete = () => resolve(); return; }
            const id = 't' + left;
            rs.put({ id, receiptDate: '2026-12-' + String(left % 28 + 1).padStart(2, '0'), receiptTime: '1' + (left % 60) + ':00', brand: 'Пятёрочка', total: 100 + left, items: [{ name: 'Кофе Jacobs 190 г', qty: 1, unitPrice: 479 }] });
            is.put({ receiptId: id, name: 'Кофе Jacobs 190 г', qty: 1, unitPrice: 479, lineNo: 1 });
            left--; next();
          })();
        };
        req.onerror = () => reject(req.error);
      });
      window.X5Reader.render(1);
    });
    await page.waitForFunction(() => document.querySelectorAll('#recs .rec').length === 50, { timeout: 10000 });

    verdict('страница 1 «Чеков» рендерит ровно PAGE_SIZE (50) записей, не все 60', true);
    verdict('#recsNav виден при 2 страницах',
      await ev(() => { const el = document.getElementById('recsNav'); return el && !el.hidden; }));
    verdict('счётчик «60 чеков · реестр»',
      await ev(() => document.getElementById('recsCount').textContent === '60 чеков · реестр'));
    verdict('пагинация: клик на страницу 2 → 10 записей',
      await clk('#recsNav [data-p="2"]').then(() => page.waitForFunction(() => document.querySelectorAll('#recs .rec').length === 10, { timeout: 10000 })).then(() => true));
    verdict('CSV-кнопка зовёт X5App.exportCsv с именем файла и BOM-телом',
      await clk('#btnCsv').then(() => ev(() => window.__x5uiCalls.exportCsv.length === 1 && window.__x5uiCalls.exportCsv[0][0] === 'x5-receipts.csv' && window.__x5uiCalls.exportCsv[0][1].startsWith('\ufeffдата;'))));

    // ---- тост сайта 1 (app.js refreshSyncPill: переход running→ok/fail) ----
    verdict('до перехода из idle нет тоста (guard lastSyncStatus===running)',
      await ev(() => { window.__stubState = { status: 'idle', lastRun: 0, message: '', monthsDone: 0, monthsTotal: 0, nextPeriodicHours: 6 }; window.__x5RefreshSync(); return window.__x5uiCalls.toast.length === 0; }));
    verdict('running→ok зовёт тост «Синхронизация завершена … · данные в «Чеках»»',
      await ev(() => {
        window.__x5uiCalls.toast.splice(0);
        window.__stubState = { status: 'running', message: 'идёт', monthsDone: 0, monthsTotal: 12, nextPeriodicHours: 6 };
        window.__x5RefreshSync();
        window.__stubState = { status: 'ok', lastRun: Date.now(), message: 'синк: 2 новых, 0 обновлено, всего 2', monthsDone: 2, monthsTotal: 12, nextPeriodicHours: 6 };
        window.__x5RefreshSync();
        const t = window.__x5uiCalls.toast[window.__x5uiCalls.toast.length - 1];
        return typeof t === 'string' && t.startsWith('Синхронизация завершена') && t.includes('· данные в «Чеках»');
      }));
    verdict('running→fail зовёт тост «Синхронизация не удалась»',
      await ev(() => {
        window.__x5uiCalls.toast.splice(0);
        window.__stubState = { status: 'running', message: 'идёт', monthsDone: 0, monthsTotal: 12, nextPeriodicHours: 6 };
        window.__x5RefreshSync();
        window.__stubState = { status: 'fail', lastRun: Date.now(), message: 'сеть', monthsDone: 0, monthsTotal: 12, nextPeriodicHours: 6 };
        window.__x5RefreshSync();
        return window.__x5uiCalls.toast[window.__x5uiCalls.toast.length - 1].startsWith('Синхронизация не удалась');
      }));
    verdict('пилюля читает живые поля SyncState (status/lastRun/message/monthsDone/monthsTotal/nextPeriodicHours)',
      await ev(() => {
        window.__stubState = { status: 'running', message: 'месяц 3 из 12', monthsDone: 3, monthsTotal: 12, nextPeriodicHours: 6 };
        window.__x5RefreshSync();
        const t = document.getElementById('syncPillText').textContent, i = document.getElementById('syncInfo').textContent;
        return t.indexOf('синк:') === 0 && t.indexOf('(3/12)') !== -1 && i.indexOf('месяц 3 из 12') !== -1 && i.indexOf('6 часов') !== -1;
      }));

    // ---- страница headless-синка: guard на window.X5Reader + сайт тоста 2 ----
    const syncPage = await browser.newPage({ viewport: { width: 480, height: 800 } });
    const syncLogs = [];
    syncPage.on('console', (m) => syncLogs.push('[sync console ' + m.type() + '] ' + m.text().slice(0, 240)));
    syncPage.on('pageerror', (e) => syncLogs.push('[sync pageerror] ' + (e && e.message)));
    syncPage.on('requestfailed', (r) => syncLogs.push('[sync reqfail] ' + r.url() + ' ' + r.failure()));
    await syncPage.addInitScript(() => {
      const calls = { toast: [], x5sync: [] };
      window.X5App = { toast: (m) => calls.toast.push(String(m)), syncNow: () => {}, logout: () => {}, getSyncState: () => '{}', hasSession: () => false };
      window.X5Sync = { progress: () => {}, done: (ok, msg, kind) => calls.x5sync.push([ok, String(msg), kind]), log: () => {} };
      window.fetch = () => Promise.resolve({ ok: false, status: 0, text: async () => '' });
      window.__x5uiCalls = calls;
    });
    await syncPage.goto('http://localhost:' + port + '/sync/sync.html', { waitUntil: 'load' });
    try {
      await syncPage.waitForFunction(() => typeof window.__x5driver !== 'undefined' && typeof window.__x5driver.done === 'function', { timeout: 20000 });
    } catch (e) {
      const synProbe = await syncPage.evaluate(() => JSON.stringify({ x5driver: typeof window.__x5driver, done: typeof ((window.__x5driver && window.__x5driver.done)), scripts: [...document.querySelectorAll('script')].map((s) => s.src || 'inline') }));
      console.log('DEBUG sync page probe: ' + synProbe);
      syncLogs.forEach((l) => console.log(l));
      throw e;
    }
    verdict('sync-core.js загрузился ESM-цепочкой (импорт ../ext/logic/sync.js резолвится — фикс 404 жив)',
      await syncPage.evaluate(() => typeof window.__x5driver.done === 'function'));

    verdict('done(true,…) в headless-контексте (window.X5Reader НЕТ): guard не падает, X5App.toast зовётся',
      await syncPage.evaluate(() => {
        const c = window.__x5uiCalls;
        const before = c.toast.length;
        let threw = false;
        try { window.__x5driver.done(true, 'синк: 2 новых, 0 обновлено, всего 2', 'ok'); } catch (e) { threw = true; }
        const t = c.toast.slice(before).filter((x) => x.startsWith('Синхронизация завершена'));
        window.__lastHeadless = { threw, toast: t.length > 0, x5sync: c.x5sync.length > 0 };
        return !threw && t.length > 0;
      }));
    verdict('done(true,…) передаёт (ok, msg, kind) в нативный X5Sync.done',
      await syncPage.evaluate(() => {
        const c = window.__x5uiCalls;
        const a = c.x5sync[c.x5sync.length - 1];
        return a[0] === true && a[1] === 'синк: 2 новых, 0 обновлено, всего 2' && a[2] === 'ok';
      }));
    verdict('done(false,…, «auth») сохраняет kind и текст «не удалась» (legacy-префикс «вход:» тоже распознаётся в finish)',
      await syncPage.evaluate(() => {
        window.__x5uiCalls.toast.splice(0);
        window.__x5driver.done(false, 'вход: сессия мертва', 'auth');
        const t = window.__x5uiCalls.toast[window.__x5uiCalls.toast.length - 1];
        window.__lastHeadless.authKind = window.__x5uiCalls.x5sync[window.__x5uiCalls.x5sync.length - 1][2];
        return t.startsWith('Синхронизация не удалась') && window.__lastHeadless.authKind === 'auth';
      }));

    // ---- 390px: наблюдение, не гейт (геометрия — замер, не assertion) ----
    const narrow = await browser.newPage({ viewport: { width: 390, height: 812 } });
    await narrow.addInitScript(stubs());
    await narrow.goto('http://localhost:' + port + '/index.html', { waitUntil: 'load' });
    await narrow.waitForFunction(() => typeof window.X5Reader !== 'undefined');
    const sw = await narrow.evaluate(() => document.documentElement.scrollWidth);
    console.log('# viewport 390x812: scrollWidth=' + sw + ' (наблюдение, не гейт — реальный WebView на телефоне за экраном владельца)');
    await narrow.close();

    await page.close();
    await syncPage.close();
  } finally {
    await browser.close();
    server.close();
  }
  console.log(fails === 0 ? 'UI HARNESS: PASS' : 'UI HARNESS: FAIL (' + fails + ')');
  process.exitCode = fails === 0 ? 0 : 1;
}

main().catch((e) => { console.log('not ok - harness упал: ' + (e && e.message)); process.exitCode = 1; });
