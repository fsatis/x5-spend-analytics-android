/* filters.test.mjs — единое состояние фильтров дашборда (assets/www/filters.js).
 * Модуль под IIFE пишет window.X5Filters; в Node берём глобальный скоуп. */
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

globalThis.window = globalThis;

await import("../../main/assets/www/filters.js");
const F = globalThis.X5Filters;

const rec = (over) => Object.assign({
  id: "x5:1", receiptDate: "2026-12-10", receiptTime: "10:00", brand: "Пятёрочка",
  place: "Ленинский, 87", purchaseType: null, total: 700,
  items: [
    { name: "Кофе Jacobs 190 г", category: "Чай, кофе, какао", total: 519, unitPrice: 519 },
    { name: "Молоко 3,2 %", category: "Молочные продукты", total: 100, unitPrice: 50 },
  ],
}, over || {});

describe("filters.js — единое состояние фильтров дашборда", () => {
  beforeEach(() => F.reset());

  it("по умолчанию: 90 дней, всё остальное «все», фильтров 0", () => {
    assert.equal(F.state.days, 90);
    assert.equal(F.state.cat, "all");
    assert.equal(F.state.pt, "all");
    assert.equal(F.state.q, "");
    assert.equal(F.activeCount(), 0);
  });

  it("период: свежий чек проходит 90 дней, старый — нет; «Всё» пропускает оба", () => {
    const fresh = rec({});
    const old = rec({ id: "x5:2", receiptDate: "2025-01-10" });
    assert.ok(F.matches(fresh));
    assert.ok(!F.matches(old));
    F.apply({ days: "all" });
    assert.ok(F.matches(old));
  });

  it("тип чека: purchaseType=delivery — только фильтр «Доставка»", () => {
    const del = rec({ purchaseType: "delivery" });
    const shop = rec({});
    F.apply({ pt: "delivery" });
    assert.ok(F.matches(del));
    assert.ok(!F.matches(shop));
    F.apply({ pt: "shop" });
    assert.ok(!F.matches(del));
    assert.ok(F.matches(shop));
  });

  it("категория: чек проходит, если в нём есть позиция категории", () => {
    F.apply({ cat: "Молочные продукты" });
    assert.ok(F.matches(rec({})));
    assert.ok(!F.matches(rec({ items: [{ name: "Кофе", category: "Чай, кофе, какао", total: 5 }] })));
  });

  it("поиск: по названию позиции, по бренду и по точке", () => {
    F.apply({ q: "кофе" });
    assert.ok(F.matches(rec({})));
    F.apply({ q: "Пятёрочка" });
    assert.ok(F.matches(rec({})));
    assert.ok(!F.matches(rec({ brand: "Перекрёсток" })));
    F.apply({ q: "Ленинский" });
    assert.ok(F.matches(rec({})));
    F.apply({ q: "сыр" });
    assert.ok(!F.matches(rec({})));
  });

  it("passItem/spendOf: фильтр категории режет расходы до суммы прошедших позиций", () => {
    const r = rec({});
    assert.equal(F.spendOf(r), 700); // без фильтров — полная сумма чека
    F.apply({ cat: "Чай, кофе, какао" });
    assert.equal(F.spendOf(r), 519);
    F.apply({ cat: "all", q: "молоко" }); // категория сброшена, поиск по позиции
    assert.equal(F.spendOf(r), 100);
  });

  it("count/activeChips: живые счётчики для UI", () => {
    const recs = [rec({}), rec({ id: "x5:2", receiptDate: "2025-01-10" }), rec({ id: "x5:3", purchaseType: "delivery" })];
    assert.equal(F.count(recs), 2); // свежий магазинный + свежая доставка; старый за окном 90 дней
    F.apply({ pt: "all", days: "all" });
    assert.equal(F.count(recs), 3);
    F.apply({ q: "Пятёрочка" });
    assert.equal(F.activeCount(), 1);
    assert.equal(F.activeChips()[0].k, "q");
  });

  it("minDate: окно пресета дней или null для «Всё»", () => {
    assert.ok(typeof F.minDate() === "string");
    F.apply({ days: "all" });
    assert.equal(F.minDate(), null);
  });

  it("activeChips: месяц «2026-07» подписывается «июль», а не «авг» (MONTHS_RU без сдвига)", () => {
    F.apply({ month: "2026-07", days: "all" });
    const chips = F.activeChips();
    assert.equal(chips.length, 1);
    assert.equal(chips[0].k, "month");
    assert.ok(chips[0].t.includes("июл"), "чип месяца должен содержать «июл»: " + chips[0].t);
    assert.ok(!chips[0].t.includes("авг"), "чип июля не должен показывать «авг»: " + chips[0].t);
    F.apply({ month: "2026-12" });
    assert.ok(F.activeChips()[0].t.includes("дек"), "декабрь: " + F.activeChips()[0].t);
    F.apply({ month: "2026-01" });
    assert.ok(F.activeChips()[0].t.includes("янв"), "январь: " + F.activeChips()[0].t);
  });
});
