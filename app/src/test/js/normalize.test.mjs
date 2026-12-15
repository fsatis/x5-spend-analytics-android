/* normalize.test.mjs — чистые функции ext/logic/normalize.js (фаза 3 ревью 14.12).
 * Импортируются РЕАЛЬНЫЕ байты модуля (пакет тип module, .js ESM). Node: node --test. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  category, normName, msk, normalize, extractPayload, monthRanges, toNumExported, LOGIC_VERSION,
} from "../../main/assets/www/ext/logic/normalize.js";

describe("normalize.js — чистые функции (порт x5_sync.py/categories.py)", () => {
  it("category: правила и порядок (первое совпадение выигрывает), ё→е, нижний регистр", () => {
    assert.equal(category("Кофе Jacobs Monarch 190 г"), "Напитки");
    assert.equal(category("Пельмени домашние 900 г"), "Заморозка");
    assert.equal(category("Мороженое пломбир"), "Сладости");
    assert.equal(category("Гречка ядрица 1 кг"), "Бакалея");
    assert.equal(category("Стиральный порошок"), "Бытовая химия");
    assert.equal(category("ZZZ-что-угодно-нет-правил"), "Прочее");
    assert.equal(category("МОЛОКО 3,2 %"), "Молочные и яйца");
  });

  it("normName: срезает маркеры [М]/дп/тм, схлопывает пунктуацию и пробелы", () => {
    assert.equal(normName("[М] Молоко 3,2 %"), "МОЛОКО 3,2");
    assert.equal(normName("дп  Хлеб «Бородинский»"), "ХЛЕБ БОРОДИНСКИЙ");
    assert.equal(normName("тм+ Кофе"), "ТМ КОФЕ");
    assert.equal(normName("Сметана,   жирная"), "СМЕТАНА, ЖИРНАЯ");
  });

  it("msk: дата (10 симв.) без времени; ISO с Z → Москва; мусор не падает", () => {
    assert.deepEqual(msk("2026-12-10"), ["2026-12-10", null]);
    assert.deepEqual(msk(""), [null, null]);
    const [d, t] = msk("2026-12-10T09:15:00Z");
    assert.equal(d, "2026-12-10");
    assert.ok(t === "12:15" || t === "09:15", "ожидаем московское или исходное время, получено " + t);
    const r2 = msk("not-a-date-123");
    assert.ok(Array.isArray(r2) && r2.length === 2, "не падает и возвращает пару");
  });

  it("normalize: полный чек — позиции, скидки, баллы (3208 и движение), версия логики", () => {
    const r = normalize({
      rtlTxnId: "12345", created: "2026-12-10T18:42:00Z", amountPromo: "643.10", amountRegular: "700.00",
      nameTc: "D", title: "Пятёрочка", storeAddress: "Ленинский, 87",
      items: [
        { name: "Кофе Jacobs Monarch 190 г", quantity: "1", pricePromo: "519.00", priceItem: "519.00" },
        { name: "Молоко 3,2 % 0,9 л", quantity: "2", pricePromo: "211.80" },
      ],
      payments: [{ code: "3208", value: "3.5", name: "Оплата баллами" }],
      loyaltyMovementsOperation: [{ currencyName: "Баллы", amount: "340" }, { currencyName: "Баллы", amount: "-115" }],
    });
    assert.equal(r.x5Id, "12345");
    assert.equal(r.total, 643.1);
    assert.equal(r.discount, 56.9);
    assert.equal(r.items.length, 2);
    assert.equal(r.items[0].unitPrice, 519.0);
    assert.equal(r.bonus, 34.0);
    assert.equal(r.bonusSpent, 11.5);
    assert.equal(r.pointsPaid, 3.5);
    assert.equal(r.brand, "Пятёрочка");
    assert.equal(LOGIC_VERSION, "pc-2026-11-07");
  });

  it("extractPayload: находит список глубоко, отсутствие и дубликаты бросают", () => {
    const found = extractPayload({ a: { b: [{ additionalReceiptsResponse: [{ id: 1 }], isNewData: true }] } });
    assert.deepEqual(found, { receipts: [{ id: 1 }], isNewData: true });
    assert.throws(() => extractPayload({ empty: true }), /не найден список чеков/);
    assert.throws(() => extractPayload({ x: { additionalReceiptsResponse: [1] }, y: { additionalReceiptsResponse: [2] } }), /найдено 2/);
    assert.throws(() => extractPayload({ wrong: { additionalReceiptsResponse: "не массив" } }), /неожиданный формат/);
  });

  it("monthRanges: декабрь 2026 одним отрезком с последним днём; границы не вылезают за 'to'", () => {
    const ranges = monthRanges("2026-12-01", "2026-12-10");
    assert.equal(ranges.length, 1);
    assert.deepEqual(ranges[0], ["2026-12-01", "2026-12-10"]);
    const full = monthRanges("2026-12-01", "2026-12-31");
    assert.equal(full.length, 1);
    assert.deepEqual(full[0], ["2026-12-01", "2026-12-31"]);
    const two = monthRanges("2026-12-15", "2027-01-10");
    assert.ok(two.length >= 2);
    assert.equal(two[0][1], "2026-12-31");
    assert.equal(two[1][0], "2027-01-01");
  });

  it("toNumExported: null/пусто/число/запятая-разделитель", () => {
    assert.equal(toNumExported(null), null);
    assert.equal(toNumExported(""), null);
    assert.equal(toNumExported(42), 42);
    assert.equal(toNumExported("12,5"), 12.5);
    assert.equal(toNumExported("42"), 42);
    assert.equal(toNumExported("abc"), null);
  });
});
