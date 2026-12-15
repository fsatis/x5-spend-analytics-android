// Логика ПК-проекта D:\Hermes\gmail_receipts, перенесённая 1:1 на JS.
// Источники: x5_sync.py (normalize), categories.py (RULES, norm_name).
// LOGIC_VERSION отслеживает, что порты не разошлись с Python-версией.

export const LOGIC_VERSION = "pc-2026-11-07";
export const NETWORK_BRANDS = { D: "Пятёрочка", S: "Перекрёсток", VK: "Виктория", SL: "Слата", VP: "Впрок" };
export const DEFAULT_NETWORKS = "D,S,VK,SL,VP";

// ---------- категории (categories.py, порядок важен: первое совпадение выигрывает) ----------
const RULES = [
  ["Алкоголь", /пив[оа]|пив\.|нап\.пив|водк|вино\b|винн|шампан|коньяк|виски|ром\b|джин\b|ликер|сидр|алког|балтика|жигул|козел|corona|heineken|tuborg|guinness|бренди|текил|абсент|настойк|наст\.|кружечка|лавбир|невское|bobr|red finch|барное|мартини|вермут|бальзам/],
  ["Табак", /сигарет|стик|вейп|табак|iqos|heets|парламент/],
  ["Подписки", /подписк|x5 ?club|яндекс ?плюс|премиум-подписк/],
  ["Заморозка", /замороз|пельм|вареник|полуфабр|блин\b|блинч|наггетс/],
  ["Хлеб и выпечка", /хлеб|батон|булк|буше|лаваш|багет|пирог|круассан|сдоб|ватрушк|пончик|пита\b|хачапур|пирож/],
  ["Молочные и яйца", /молок|мол\.|кефир|ряженк|сметан|творог|сыр\b|сырок|сырный продукт|йогурт|йог\.|масл[оа]\b|сливк|простокваш|айран|курд|брынз|моцарел|яйц|омлет|пармезан|чеддер|фета|\bbri\b|бри\b|сулугуни|гауда|маскарпоне/],
  ["Мясо и птица", /мяс|куриц|кукур|филе|фарш|печень(?!е)|печенк|свин|цыпл|курин|говяж|бедро|голень|лопатк|вырезк|сердце|купаты|свинин|говядин|индейк|колбас|сосиск|сардельк|ветчин|бекон|окорок|шейк|грудин|паштет|шашлык|буженин|карбонад|цыплен|крыл/],
  ["Рыба и морепродукты", /рыб|сельд|лосос|форел|скумбри|треск|минтай|креветк|кальмар|мидии|икра|тунец|горбуш|семг|морепродукт|риет|шпрот|сайр|анчоус|крабов|полосатик|вялен/],
  ["Овощи и фрукты", /яблок|банан|апельсин|мандарин|лимон|груш|виноград|помидор|томат|огур|картоф|морков|капуст|лук\b|чеснок|перец\b|баклажан|кабачк|редис|свекл|зелень|салат\b|авокадо|киви|персик|слив[аы]|черешн|арбуз|дын|гриб|шампиньон|овощ|фрукт|ягод|клубник|малин|голубик|черник|помел|манго|гранат|хурма|вешенк/],
  ["Бакалея", /макар|спагетти|лапш|рис\b|гречк|круп|овсян|хлопья|мука|сахар|соль\b|растит|подсолнечн|оливков|уксус|дрожж|сода|крахмал|горох|фасол|чечевиц|каш[аи]|булгур|кускус|сухар|вермишел|приправ|специ|перец черн|смесь сухая|maggi/],
  ["Консервы и соусы", /консерв|маслин|тушенк|майонез|кетчуп|соус|горчиц|паста томат|томатн.*паст|аджик|хрен\b|горошек|лечо|аппетитк|закуска|паприк|лавровый|смесь перцев/],
  ["Снеки и орехи", /чипс|сухарик|снек|орех|арахис|фисташк|кешью|миндал|семечк|попкорн|крекер|вафл|пряник|халв|мармелад|печень|гренки|соломка|крендел/],
  ["Сладости", /шоколад|конфет|карамел|зефир|пастил|мороженое|джем|варень|мед\b|мёд|сироп|сгущен|десерт|батончик|нутелл|торт|пломбир|кондитерск|календар|коктейль.*молочн/],
  ["Напитки", /вода|напит|нап\.|сок\b|соки|кола|pepsi|спрайт|фанта|лимонад|квас|чай\b|кофе|энергет|red bull|adrenaline|морс|компот|минерал|drive me|100 квт/],
  ["Готовая еда", /кулинар|готов|суши|ролл\b|пицц|шаурм|бургер|сэндвич|бутерброд|борщ|рассольник|солянк|суп\b/],
  ["Бытовая химия", /порошок|стирк|кондиционер.*бель|чистящ|моющ|для посуд|fairy|доместос|хлор|губк|мусорн|пемолюкс|санокс|антинакип|освежител|салфетк|полотенц/],
  ["Гигиена и косметика", /шампун|гель для душ|мыло|зубн|щетк|дезодорант|крем\b|лосьон|прокладк|тампон|подгузник|ватн|туалетн|бритв|лак\.пал|лак для волос|пена для брит/],
  ["Дом и хозтовары", /пакет|батарейк|лампоч|посуд|тарелк|стакан|вилк|ложк|фольга|пергамент|спичк|свеч|клей|скотч|иголк|нитки|элемент питания|gardex|от комаров|ручк|канцеляр|нож|сантоку|декоратив/],
  ["Зоотовары", /корм\b|наполнитель|кошач|собак|whiskas|pedigree|purina|felix|для кота/],
  ["Аптека", /таблетк|витамин|бинт|пластыр|аспирин|цитрамон|парацетамол|антисептик/],
];

const MARKERS = /^\s*(?:\[[^\]]{1,6}\]\s*|дп\s+|тм\s+|м\+?\s+)+/i;

export function category(name) {
  const s = (name || "").toLowerCase().replaceAll("ё", "е");
  for (const [cat, rx] of RULES) if (rx.test(s)) return cat;
  return "Прочее";
}

export function normName(name) {
  let s = (name || "").toUpperCase().replaceAll("Ё", "Е");
  s = s.replace(MARKERS, "");
  s = s.replace(/[^0-9A-ZА-Я./,\-* ]+/g, " ");
  s = s.replace(/\s*-\s*/g, "-");
  return s.replace(/\s+/g, " ").trim();
}

// ---------- normalize (x5_sync.py::normalize) ----------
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
    source: "x5-club", receiptDate: date, receiptTime: time,
    brand, merchant: r.title || null,
    place: r.storeAddress || null, storeId: r.storeId ? String(r.storeId) : null,
    network: net,
    total, totalRegular: reg,
    discount: reg != null && total != null ? Math.round((reg - total) * 100) / 100 : null,
    fd: r.checkNum ? String(r.checkNum) : null,
    fpd: r.fiscalNum ? String(r.fiscalNum) : null,
    ofdUrl: r.ofdurl || null,
    items,
  };
}

// ---------- extract_payload (x5_client.py::extract_payload) ----------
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

// ---------- month_ranges (x5_sync.py::month_ranges) ----------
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
