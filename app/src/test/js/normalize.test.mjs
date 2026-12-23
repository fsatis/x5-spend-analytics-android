/* normalize.test.mjs — чистые функции ext/logic/normalize.js.
 * Импортируются РЕАЛЬНЫЕ байты модуля (пакет тип module, .js ESM). Node: node --test.
 * Обновлено под бэкпорт x5-2026-12-09-purchase-type: 23 категории, purchaseType,
 * списание баллов по строкам, logicMismatch. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  category, normName, msk, normalize, extractPayload, monthRanges, toNumExported,
  isDelivery, logicMismatch, LOGIC_VERSION,
} from "../../main/assets/www/ext/logic/normalize.js";

describe("normalize.js — чистые функции (бэкпорт расширения x5-2026-12-09-purchase-type)", () => {
  it("LOGIC_VERSION: метка актуальной логики расширения", () => {
    assert.equal(LOGIC_VERSION, "x5-2026-12-09-purchase-type");
  });

  it("logicMismatch: пустая база — не рассинхрон, чужая метка — рассинхрон", () => {
    assert.equal(logicMismatch(null), false);
    assert.equal(logicMismatch(""), false);
    assert.equal(logicMismatch(undefined), false);
    assert.equal(logicMismatch(LOGIC_VERSION), false);
    assert.equal(logicMismatch("pc-2026-11-07"), true);
  });

  it("isDelivery: deliver/достав — доставка; пусто и offline — магазин", () => {
    assert.equal(isDelivery("delivery"), true);
    assert.equal(isDelivery("Доставка"), true);
    assert.equal(isDelivery(null), false);
    assert.equal(isDelivery(""), false);
    assert.equal(isDelivery("offline"), false);
  });

  it("category: 23-категорийная схема, первое совпадение выигрывает, маркеры СТМ срезаются", () => {
    assert.equal(category("Кофе Jacobs Monarch 190 г"), "Чай, кофе, какао");
    assert.equal(category("ТМ Кофе Jacobs 190 г"), "Чай, кофе, какао"); // маркер ТМ не уводит в «Прочее»
    assert.equal(category("Пельмени домашние 900 г"), "Заморозка и полуфабрикаты");
    assert.equal(category("Мороженое пломбир"), "Сладости");
    assert.equal(category("Гречка ядрица 1 кг"), "Бакалея");
    assert.equal(category("Порошок Лоск автомат"), "Хозтовары и бытовая химия"); // «лоск» — правило стирки
    assert.equal(category("Средство для мытья посуды Fairy"), "Хозтовары и бытовая химия");
    assert.equal(category("Молоко 3,2 %"), "Молочные продукты");
    assert.equal(category("Сыр Российский 50 %"), "Молочные продукты");
    assert.equal(category("Сырок творожный глазированный"), "Молочные продукты"); // сырки раньше сыра
    assert.equal(category("Сигареты Winston"), "Табак и никотин");
    assert.equal(category("Корм для кошек Felix"), "Товары для животных");
    assert.equal(category("Хлеб Бородинский"), "Хлеб и выпечка");
    assert.equal(category("Картофель мытый 1 кг"), "Овощи, фрукты, грибы");
    assert.equal(category("Яйцо куриное С1 10 шт"), "Яйца");
    assert.equal(category("Вода питьевая 5 л"), "Напитки безалкогольные");
    assert.equal(category("ZZZ-что-угодно-нет-правил"), "Прочее");
  });

  it("normName: срезает маркеры [М]/дп/тм/к.ц., схлопывает пунктуацию и пробелы", () => {
    assert.equal(normName("[М] Молоко 3,2 %"), "МОЛОКО 3,2");
    assert.equal(normName("дп  Хлеб «Бородинский»"), "ХЛЕБ БОРОДИНСКИЙ");
    assert.equal(normName("тм+ Кофе"), "ТМ КОФЕ");
    assert.equal(normName("к.ц. Печень говяжья"), "ПЕЧЕНЬ ГОВЯЖЬЯ");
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

  it("normalize: полный чек — позиции, скидки, баллы (3208 и движение), purchaseType", () => {
    const r = normalize({
      rtlTxnId: "12345", created: "2026-12-10T18:42:00Z", amountPromo: "643.10", amountRegular: "700.00",
      nameTc: "D", title: "Пятёрочка", storeAddress: "Ленинский, 87", purchaseType: "offline",
      items: [
        { name: "Кофе Jacobs Monarch 190 г", quantity: "1", pricePromo: "519.00", priceItem: "519.00" },
        { name: "Молоко 3,2 % 0,9 л", quantity: "2", pricePromo: "211.80" },
      ],
      payments: [{ code: "3208", value: "3.5", name: "Оплата баллами" }],
      loyaltyMovementsOperation: [{ currencyName: "Баллы", amount: "340" }, { currencyName: "Баллы", amount: "-115" }],
    });
    assert.equal(r.x5Id, "12345");
    assert.equal(r.total, 643.1);
    // скидка = reg − total − pointsPaid: X5 вычел баллы из строк, возвращаем только акции
    assert.equal(r.discount, 53.4);
    assert.equal(r.items.length, 2);
    // баллы (3,5 ₽) поделены по строкам пропорционально их суммам (519,00 / 211,80):
    // строка 1 — 2,49, строка 2 — 1,01; unitPrice строки 1 — реальная цена: 519 + 2,49
    assert.equal(r.items[0].points, 2.49);
    assert.equal(r.items[1].points, 1.01);
    assert.equal(r.items[0].unitPrice, 521.49);
    assert.equal(r.bonus, 34.0);
    assert.equal(r.bonusSpent, 11.5);
    assert.equal(r.pointsPaid, 3.5);
    assert.equal(r.brand, "Пятёрочка");
    assert.equal(r.purchaseType, "offline");
    assert.equal(isDelivery(r.purchaseType), false);
  });

  it("normalize: purchaseType доставки распознаётся isDelivery", () => {
    const r = normalize({
      rtlTxnId: "77", created: "2026-12-11", amountPromo: "500", purchaseType: "delivery", items: [],
    });
    assert.equal(r.purchaseType, "delivery");
    assert.equal(isDelivery(r.purchaseType), true);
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
