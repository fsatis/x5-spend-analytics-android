// Логика нормализации ответов X5 в чеки и позиции + категоризация (RULES, norm_name).
// Бэкпорт из актуального x5-receipt-extension (LOGIC_VERSION x5-2026-12-09-purchase-type):
// 23 категории с приоритетом правил, тип чека purchaseType (доставка/магазин),
// списание баллов по строкам (реальная цена позиции), logicMismatch для пересчёта.

export const LOGIC_VERSION = "x5-2026-12-09-purchase-type";

// logicMismatch(stored): метка логики в базе отличается от текущей — нужен пересчёт.
// Пустое/отсутствующее значение (null, undefined, "") — новая или неизвестная база,
// рассинхроном не считается. Пишется в meta при синке (см. sync.js), дашборд
// пересчитывает категории при загрузке (buildData в analytics.js).
export function logicMismatch(stored) {
  return !!stored && stored !== LOGIC_VERSION;
}

export const NETWORK_BRANDS = { D: "Пятёрочка", S: "Перекрёсток", VK: "Виктория", SL: "Слата", VP: "Впрок" };
export const DEFAULT_NETWORKS = "D,S,VK,SL,VP";

// Тип чека из поля purchaseType X5: доставка vs покупка в магазине (offline).
// Значение X5 не документировано (offline / delivery / …), поэтому сравниваем
// терпимо: любое «deliver»/«достав» — доставка; отсутствие поля (старые синки) —
// не доставка, чтобы фильтр не терял чеки, у которых поля ещё не было.
export function isDelivery(purchaseType) {
  return /deliver|достав/i.test(String(purchaseType || ""));
}

// ---------- категории: 23-категорийная схема с приоритетом правил ----------
// Правила из документа классификации; \b -> lookahead, т.к. в JS \b не видит
// кириллицу. Вход lowercased + ё->е + ъ->ь + схлопывание пробелов (как norm()).
// Правила прекомпилированы один раз: category() зовётся для каждой позиции
// на каждой загрузке дашборда (buildData пересчитывает категории).
const RULES = [
  ['^сигареты|^стики|heets|iqos', 'Табак и никотин'],
  ['^корм ', 'Товары для животных'],
  ['^пакет', 'Хозтовары и бытовая химия'],
  ['туалетная бумага|бумага туалетная|^полотенца', 'Хозтовары и бытовая химия'],
  ['^капсулы|лоск|персил', 'Хозтовары и бытовая химия'],
  ['средство для мытья посуды|^губки|чистящее средство|доместос', 'Хозтовары и бытовая химия'],
  ['^освежитель', 'Хозтовары и бытовая химия'],
  ['шампунь|гель-крем для душа|^дезодорант|^крем ', 'Красота и гигиена'],
  ['gardex|от комаров', 'Хозтовары и бытовая химия'],
  ['^элемент питания', 'Хозтовары и бытовая химия'],
  ['^нож-|сантоку', 'Посуда и товары для дома'],
  ['^набор шариковых ручек', 'Канцтовары'],
  ['^игрушка|^изделие декоративное', 'Игрушки и сувениры'],
  ['пятерочка кафе', 'Готовая еда'],
  ['^онигри|^онигири|^шаурма|^шницель соевый', 'Готовая еда'],
  ['^кофе (большой|двойной|флэт|американо|капучино|латте)', 'Готовая еда'],
  ['^(пиво|напиток пивной|пивной напиток).*безалкогольн|безалкогольн.*(пив|лагер)|балтика №0', 'Напитки безалкогольные'],
  ['^водка', 'Алкоголь'],
  ['^пиво|^пивной напиток|^напиток пивной', 'Алкоголь'],
  ['^настойка|^бальзам|^джин |^медовуха|^напиток спиртной', 'Алкоголь'],
  ['^мороженое|^пломбир', 'Сладости'],
  ['^чипсы|^сухарики|^гренки|^начос|^попкорн|^кукурузные снеки|^кукурузные шарики', 'Снеки и закуски'],
  ['^арахис', 'Снеки и закуски'],
  ['^крекер|^соломка|^хлебные палочки', 'Снеки и закуски'],
  ['^анчоус|^кальмар|^полосатик', 'Снеки и закуски'],
  ['^батон |^хлеб|^из пекарни|^мини багет|^крендели|^ролл ', 'Хлеб и выпечка'],
  ['^пельмени|^вареники|^блины|^тесто слоеное|^чебурек', 'Заморозка и полуфабрикаты'],
  ['^колбаски.*(для гриля|для жарки|гриль)|^купаты', 'Мясо и птица'],
  ['^фарш|^бедро|^голень|^филе грудки|^филе куриное|^мясо |^вырезка|^лопатка|^окорок свиной|^сердце|^печень говяжья', 'Мясо и птица'],
  ['^паштет fish house|шпротный', 'Рыба и морепродукты'],
  ['^паштет|^индейка .*тушеная|^рагу', 'Консервы'],
  ['^колбаса|^колбаски|^сосиски|^сардельки|^ветчина|^сервелат|^грудинка|^бекон|^окорок|^свинина|^сало|^шпик|^холодец', 'Колбасы и мясные деликатесы'],
  ['^крабовые палочки|^креветки', 'Рыба и морепродукты'],
  ['^сельдь|^филе сельди|^риет', 'Рыба и морепродукты'],
  ['^горбуша|^килька|^скумбрия|^сардина|^тунец|^шпроты|^икра трески', 'Рыба и морепродукты'],
  ['^приправа|^смесь перцев|^смесь сухая|^паприка|^лист лавровый|^перец черный|^перец красная цена черный|kotanyi', 'Бакалея'],
  ['^соль|^сахар', 'Бакалея'],
  ['^майонез|^кетчуп|^горчица|^хрен |^соус', 'Бакалея'],
  ['^масло подсолнечное', 'Бакалея'],
  ['^крупа|^гречка|^рис|^горох|^макароны|^макаронные изделия', 'Бакалея'],
  ['^лапша|^суп yelli|^плов 25 минут', 'Бакалея'],
  ['^аджика|^аппетитка|^баклажаны|^закуска|^икра .*из кабачков|^лечо|^маслины|^оливки|^кукуруза|^фасоль|^паста .*томатная|^борщ|^рассольник|квашеная|маринованный|томаты global village очищенные', 'Консервы'],
  ['^зелень|^набор global village для окрошки|^лук зеленый|^лук global village', 'Овощи, фрукты, грибы'],
  ['^вешенки|^шампиньоны', 'Овощи, фрукты, грибы'],
  ['^арбуз|^бананы|^груши|^помело|^яблоки', 'Овощи, фрукты, грибы'],
  ['^кабачки|^капуста|^картофель|^лук|^морковь|^огурец|^огурцы|^перец красный|^перец сладкий|^редис|^свекла|^томат|^томаты|^чеснок', 'Овощи, фрукты, грибы'],
  ['^яйц', 'Яйца'],
  ['^сыр(?![а-яa-z0-9])|^сырный продукт|^пармезан', 'Молочные продукты'],
  ['^сырок', 'Молочные продукты'],
  ['^молоко|^кефир|^ряженка|^сметана|^сливки|^йогурт|^коктейль .*молочный|^панна-котта|^пудинг|^масло (сливочное|сладкосливочное|брест)', 'Молочные продукты'],
  ['nemoloko', 'Молочные продукты'],
  ['^конфеты|^шоколад|^батончик|^драже|^мармелад|^ирис|^печенье|^пряники|^пирожное|^бисквитный рулет|^набор кондитерских изделий|^палочки кукурузные|^жевательная резинка', 'Сладости'],
  ['^чай|^кофе|^какао|^напиток кофейный', 'Чай, кофе, какао'],
  ['^вода', 'Напитки безалкогольные'],
  ['^квас', 'Напитки безалкогольные'],
  ['^сок|^нектар|сокосодержащий', 'Напитки безалкогольные'],
  ['энергетич|тонизирующ|^энергетик|energy|adrenaline|burn|flash|gorilla|volt', 'Напитки безалкогольные'],
  ['^напиток|^тоник|кола|cola|bitter', 'Напитки безалкогольные'],
];

const RULES_COMPILED = RULES.map(([pat, cat]) => [new RegExp(pat), cat]);

const MARKERS = /^\s*(?:\[[^\]]{1,6}\]\s*|дп\s+|тм\s+|м\+?\s+|к\.ц\.\s*)+/i;

export function category(name) {
  const s = (name || "").toLowerCase().replaceAll("ё", "е").replaceAll("ъ", "ь").replace(/[\u00a0\s]+/g, " ").trim()
    // маркеры СТМ («[М+] …», «ДП …», «ТМ …», «К.Ц. …») ломают якорные (^) правила: без срезания
    // «ТМ Кофе Jacobs» и «К.Ц.Печень говяжья» улетали в «Прочее». normName() их уже срезал —
    // теперь категоризация видит то же имя, что и группировка серий цен
    .replace(MARKERS, "");
  for (const [re, cat] of RULES_COMPILED) if (re.test(s)) return cat;
  return "Прочее";
}

export function normName(name) {
  let s = (name || "").toUpperCase().replaceAll("Ё", "Е");
  s = s.replace(MARKERS, "");
  s = s.replace(/[^0-9A-ZА-Я./,\-* ]+/g, " ");
  s = s.replace(/\s*-\s*/g, "-");
  return s.replace(/\s+/g, " ").trim();
}

// ---------- normalize ----------
function toNum(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number") return v;
  const t = String(v).trim().replace(",", ".").replace(/\u00a0/g, "");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function msk(dtStr) {
  // ISO-строка X5 -> [дата YYYY-MM-DD, время HH:MM] по Москве
  const s = (dtStr || "").trim();
  if (!s) return [null, null];
  if (s.length === 10) return [s, null];
  const d = new Date(s);
  if (isNaN(d.getTime())) return [s.slice(0, 10), null];
  const mskDate = new Date(d.toLocaleString("en-US", { timeZone: "Europe/Moscow" }));
  const pad = (n) => String(n).padStart(2, "0");
  return [
    `${mskDate.getFullYear()}-${pad(mskDate.getMonth() + 1)}-${pad(mskDate.getDate())}`,
    `${pad(mskDate.getHours())}:${pad(mskDate.getMinutes())}`,
  ];
}

export function normalize(r) {
  const rawItems = r.items || [];
  const [date, time] = msk(r.created || r.date);
  const net = String(r.nameTc || r.codeTc || "").trim() || null;
  const brand = (r.title || "").trim() || NETWORK_BRANDS[net || ""] || (net || "X5");
  let total = toNum(r.amountPromo);
  let reg = toNum(r.amountRegular);
  const x5id = String(r.rtlTxnId || "").trim();

  const items = [];
  for (const it of rawItems) {
    const name = (it.name || "").trim();
    if (!name) continue;
    // семантика X5: pricePromo/priceRegular = сумма по строке, priceItem = цена за единицу
    const qty = toNum(it.quantity) || 1.0;
    let linePaid = toNum(it.pricePromo);
    const lineReg = toNum(it.priceRegular);
    let unitPaid = toNum(it.priceItem);
    if (unitPaid == null && linePaid != null && qty) unitPaid = Math.round((linePaid / qty) * 100) / 100;
    const unitReg = lineReg != null && qty ? Math.round((lineReg / qty) * 100) / 100 : lineReg;
    if (linePaid == null && unitPaid != null) linePaid = Math.round(unitPaid * qty * 100) / 100;
    const disc = lineReg != null && linePaid != null ? Math.round((lineReg - linePaid) * 100) / 100 : null;
    items.push({
      name, qty, unit: it.weightUomCode || it.unit || null,
      unitPrice: unitPaid, priceRegular: unitReg, pricePaid: unitPaid,
      discount: disc, total: linePaid,
      plu: it.pluId ? String(it.pluId) : null,
      image: it.main_photo || null,
      category: category(name), normName: normName(name),
    });
  }
  if (total == null) total = Math.round(items.reduce((s, i) => s + (i.total || 0), 0) * 100) / 100;
  if (reg == null) reg = total;

  // оплата баллами: payments (код 3208, рубли) -> иначе движение «Оплата баллами» (×10)
  const ptsPay = (r.payments || [])
    .filter((p) => String(p.code) === "3208" || String(p.name || "").toLowerCase().includes("лояльност"))
    .reduce((s, p) => s + Math.abs(toNum(p.value) || 0), 0);
  const ptsMv = (r.loyaltyMovementsOperation || [])
    .filter((m) => String(m.operationName || "").toLowerCase().includes("оплата балл"))
    .reduce((s, m) => s + Math.abs(toNum(m.amount) || 0), 0);
  const pointsPaid = Math.round((ptsPay || ptsMv / 10) * 100) / 100;

  // ---------- списание баллов по строкам ----------
  // X5 вычитает баллы из pricePromo КАЖДОЙ строки, поэтому «реальная» цена
  // позиции = цена строки + списанные по ней баллы (вода 45.99 − 45.90 = 0.09
  // при списании 459 баллов). Точная сумма по товару — в loyaltyMovementsPlu
  // (баллы /10 = рубли). Если движений нет, а баллы списывались — делим
  // pointsPaid пропорционально суммам строк (запасной вариант).
  const ptsByPlu = new Map();
  for (const m of r.loyaltyMovementsPlu || []) {
    if (String(m.operationType) !== "PAYMENT") continue;
    if (m.currencyId != null && String(m.currencyId) !== "3") continue; // 3 = баллы
    const k = String(m.pluId || "");
    if (!k) continue;
    ptsByPlu.set(k, (ptsByPlu.get(k) || 0) + Math.abs(toNum(m.amount) || 0));
  }

  const ptsWeight = (it) => {
    const line = it.total != null ? it.total : (it.priceRegular || 0) * (it.qty || 1);
    return line > 0 ? line : 1;
  };
  // деление суммы баллов по строкам одного PLU: остаток уходит в последнюю
  // строку, чтобы сумма не «терялась» на округлениях
  const assignPts = (group, rubTotal) => {
    if (!group.length || !(rubTotal > 0)) return;
    const ws = group.map(ptsWeight);
    const wsum = ws.reduce((a, b) => a + b, 0);
    let acc = 0;
    group.forEach((it, i) => {
      const share = i === group.length - 1
        ? Math.round((rubTotal - acc) * 100) / 100
        : Math.round((rubTotal * ws[i]) / wsum * 100) / 100;
      acc = Math.round((acc + share) * 100) / 100;
      it.points = share;
    });
  };

  if (ptsByPlu.size) {
    const groups = new Map();
    for (const it of items) {
      const k = String(it.plu || "");
      if (!k || !ptsByPlu.has(k)) continue;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(it);
    }
    for (const [k, group] of groups) assignPts(group, ptsByPlu.get(k) / 10);
  } else if (pointsPaid > 0 && items.length) {
    assignPts(items, pointsPaid);
  }

  for (const it of items) {
    const pts = it.points || 0;
    it.points = Math.round(pts * 100) / 100; // поле есть у ВСЕХ строк (0 — если не платили баллами)
    if (pts <= 0) continue;
    // unitPrice — теперь РЕАЛЬНАЯ цена (до списания баллов); pricePaid хранит
    // нетто-цену, как её отдал X5
    if (it.unitPrice != null) it.unitPrice = Math.round((it.unitPrice + pts / (it.qty || 1)) * 100) / 100;
    // скидка строки — только акция: баллы это способ оплаты, не экономия
    if (it.discount != null) it.discount = Math.round((it.discount - pts) * 100) / 100;
  }

  // оплата картой/наличными — по названиям платежей X5. «Оплата картой лояльности» (код 3208)
  // — это баллы: их рублёвый эквивалент уже учтён в pointsPaid, в card не считаем
  const payName = (p) => String(p.name || "").toLowerCase();
  const card = Math.round((r.payments || [])
    .filter((p) => /карт/.test(payName(p)) && !/лояльност/.test(payName(p)))
    .reduce((s, p) => s + Math.abs(toNum(p.value) || 0), 0) * 100) / 100 || null;
  const cash = Math.round((r.payments || [])
    .filter((p) => /^нал/.test(payName(p)))
    .reduce((s, p) => s + Math.abs(toNum(p.value) || 0), 0) * 100) / 100 || null;

  // баллы в ответе X5 в 10 раз крупнее рубля
  let bonus = 0, bonusSpent = 0;
  for (const m of r.loyaltyMovementsOperation || []) {
    if (String(m.currencyName || "").toLowerCase() !== "баллы") continue;
    const a = toNum(m.amount) || 0;
    if (a > 0) bonus += a; else bonusSpent += -a;
  }
  bonus = Math.round(bonus / 10 * 100) / 100;
  bonusSpent = Math.round(bonusSpent / 10 * 100) / 100;

  return {
    id: "x5:" + x5id,
    bonus, bonusSpent, pointsPaid, x5Id: x5id,
    cash, card,
    source: "x5-club", receiptDate: date, receiptTime: time,
    brand, merchant: r.title || null,
    place: r.storeAddress || null, storeId: r.storeId ? String(r.storeId) : null,
    network: net,
    // тип чека (покупка в магазине / доставка) — фильтр дашборда, см. isDelivery()
    purchaseType: r.purchaseType || null,
    total, totalRegular: reg,
    // промо-скидка: amountRegular − amountPromo включает списанные баллы
    // (X5 вычел их из строк), поэтому баллы вычитаем — в «Сэкономлено на акциях»
    // должны быть только акции, баллы и так показаны отдельной карточкой
    discount: reg != null && total != null ? Math.round((reg - total - pointsPaid) * 100) / 100 : null,
    fd: r.checkNum ? String(r.checkNum) : null,
    fpd: r.fiscalNum ? String(r.fiscalNum) : null,
    ofdUrl: r.ofdurl || null,
    items,
  };
}

// ---------- extract_payload ----------
export function extractPayload(obj) {
  const found = [];
  const seen = new Set();
  const queue = [obj];
  while (queue.length) {
    const node = queue.shift();
    if (!node || typeof node !== "object" || seen.has(node)) continue;
    seen.add(node);
    if (Array.isArray(node)) { queue.push(...node); continue; }
    if ("additionalReceiptsResponse" in node) {
      if (!Array.isArray(node.additionalReceiptsResponse))
        throw new Error("неожиданный формат additionalReceiptsResponse");
      found.push({ receipts: node.additionalReceiptsResponse, isNewData: node.isNewData });
    }
    queue.push(...Object.values(node));
  }
  if (found.length !== 1) throw new Error(`в ответе не найден список чеков (найдено ${found.length})`);
  return found[0];
}

// ---------- month_ranges ----------
export function monthRanges(from, to) {
  const out = [];
  let [y, m] = from.slice(0, 7).split("-").map(Number);
  let start = from;
  while (start <= to) {
    const nm = m === 12 ? 1 : m + 1;
    const ny = m === 12 ? y + 1 : y;
    // последний день текущего месяца m: 0-й день следующего (nm) месяца
    const lastDay = new Date(Date.UTC(ny, nm - 1, 0)).getUTCDate();
    const lastIso = `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
    out.push([start, lastIso < to ? lastIso : to]);
    [y, m] = [ny, nm];
    start = `${y}-${String(m).padStart(2, "0")}-01`;
  }
  return out;
}

export function toNumExported(v) { return toNum(v); }
