// The same rules as Shared/*.swift. Phones and browsers edit the same records, so any change has to be made in both.

// MARK: Money. Always an integer in the currency's smallest unit (cents).

const common = ["$", "€", "£", "¥", "R$", "S/", "₡", "₹", "₩", "₱"];
const wholeOnly = new Set(["¥", "₩", "₫", "₲", "₭", "Ft", "Rp", "FCFA", "CFPF"]);
const unlisted = { CHF: "Fr", RSD: "din" };
const isCode = (currency) => /^[A-Z]{3}$/.test(currency);
const power = (digits) => 10 ** digits;

let locale = globalThis.navigator?.language || "en-US";
export const setLocale = (value) => { locale = value; };
export const getLocale = () => locale;

const facts = new Map();
/** What a code from the first version's groups, such as "MXN", is shown as. */
function factsOf(code) {
  if (facts.has(code)) return facts.get(code);
  const symbolIn = (tag, currencyDisplay) => new Intl.NumberFormat(tag, { style: "currency", currency: code, currencyDisplay })
    .formatToParts(0).find((part) => part.type === "currency").value.replace(/[\s\p{Cf}]/gu, "");
  let symbol = symbolIn("en-US", "narrowSymbol");
  if (isCode(symbol)) {
    // No international symbol. A code starts with its country, so ask how it's written there.
    const { language, region } = new Intl.Locale(`und-${code.slice(0, 2)}`).maximize();
    const home = symbolIn(`${language}-${region}`, "symbol");
    symbol = unlisted[code] ?? home;
  }
  const digits = new Intl.NumberFormat("en-US", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits;
  facts.set(code, { symbol, digits });
  return facts.get(code);
}

export const symbolOf = (currency) => (isCode(currency) ? factsOf(currency).symbol : currency);
export const digitsOf = (currency) => (isCode(currency) ? factsOf(currency).digits : wholeOnly.has(currency) ? 0 : 2);

const euro = "AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK".split(" ");
const elsewhere = { GB: "£", JP: "¥", CN: "¥", BR: "R$", PE: "S/", CR: "₡", IN: "₹", KR: "₩", PH: "₱" };
/** A guess from the browser's language. Browsers don't say where someone lives. */
export function localSymbol() {
  const region = new Intl.Locale(locale).maximize().region;
  return euro.includes(region) ? "€" : elsewhere[region] ?? "$";
}
export const symbols = () => common;

export function rescale(minor, from, to) {
  return to >= from ? minor * power(to - from) : Math.trunc(minor / power(from - to));
}

/** "$1,416.77", with the symbol where this browser's language puts it. */
export function money(minor, currency, digits = digitsOf(currency)) {
  const symbol = symbolOf(currency);
  return new Intl.NumberFormat(locale, {
    style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).formatToParts(minor / power(digits)).map((part) => (part.type === "currency" ? symbol : part.value)).join("");
}

/** Plain number for text fields, without grouping or trailing ".00". */
export function editable(minor, digits) {
  if (!minor) return "";
  const places = minor % power(digits) === 0 ? 0 : digits;
  return new Intl.NumberFormat(locale, { useGrouping: false, minimumFractionDigits: places, maximumFractionDigits: places })
    .format(minor / power(digits));
}

/** Reads typed text, where the last "." or "," is always the decimal one. */
export function parse(text, digits) {
  const kept = text.replace(/[^0-9.,]/g, "");
  if (!/\d/.test(kept)) return null;
  const mark = Math.max(kept.lastIndexOf("."), kept.lastIndexOf(","));
  const whole = (mark < 0 ? kept : kept.slice(0, mark)).replace(/\D/g, "");
  if (whole.length > 12) return null;
  const fraction = ((mark < 0 ? "" : kept.slice(mark + 1)) + "0".repeat(digits)).slice(0, digits);
  return Number(whole || 0) * power(digits) + Number(fraction || 0);
}

// MARK: Splitting

export const wholePercent = 10_000; // hundredths of a percent

/** Largest-remainder split: exact to the cent, ties rotated by `seed`. */
export function weighted(total, weights, seed) {
  const people = Object.keys(weights).sort();
  const sum = people.reduce((n, id) => n + weights[id], 0);
  const result = Object.fromEntries(people.map((id) => [id, 0]));
  if (sum <= 0) return result;
  const turn = new TextEncoder().encode(seed).reduce((n, byte) => n + byte, 0) % people.length;
  // Large totals times percentages don't fit in a plain number.
  const parts = people.map((id, index) => {
    const product = BigInt(total) * BigInt(weights[id]);
    result[id] = Number(product / BigInt(sum));
    return { id, remainder: Number(product % BigInt(sum)), order: (index + turn) % people.length };
  });
  const left = total - Object.values(result).reduce((a, b) => a + b, 0);
  parts.sort((a, b) => b.remainder - a.remainder || a.order - b.order);
  for (const part of parts.slice(0, left)) result[part.id] += 1;
  return result;
}

export const evenly = (total, people, seed) => weighted(total, Object.fromEntries(people.map((id) => [id, 1])), seed);

/** The split being edited. People without a typed value share whatever is left. */
export class SplitDraft {
  constructor({ total = 0, mode = "even", included = [], typed = {}, seed = "" } = {}) {
    Object.assign(this, { total, mode, included: new Set(included), typed: { ...typed }, seed });
  }

  get target() { return this.mode === "percent" ? wholePercent : this.total; }

  /** Per person: hundredths of a percent in "percent", money otherwise. */
  get values() {
    const people = [...this.included].sort();
    if (this.mode === "even") return evenly(this.total, people, this.seed);
    const manual = Object.fromEntries(Object.entries(this.typed).filter(([id]) => this.included.has(id)));
    const open = people.filter((id) => !(id in manual));
    const rest = Math.max(0, this.target - Object.values(manual).reduce((a, b) => a + b, 0));
    return { ...evenly(rest, open, this.seed), ...manual };
  }

  /** Positive: still to assign. Negative: over-assigned. */
  get remaining() {
    return this.included.size ? this.target - Object.values(this.values).reduce((a, b) => a + b, 0) : this.target;
  }

  get isValid() { return this.total > 0 && this.included.size > 0 && this.remaining === 0; }

  get shares() {
    const result = this.mode === "percent" ? weighted(this.total, this.values, this.seed) : this.values;
    return Object.fromEntries(Object.entries(result).filter(([, value]) => value !== 0));
  }
}

// MARK: Balances. Positive: they owe you. Negative: you owe them.

/** What each other member owes `me`. A payment is an expense whose only share is the receiver's. */
export function balances(expenses, me) {
  const result = {};
  const add = (id, amount) => { result[id] = (result[id] ?? 0) + amount; };
  for (const expense of expenses) {
    if (expense.payerID === me) {
      for (const [id, share] of Object.entries(expense.shares)) if (id !== me) add(id, share);
    } else if (me in expense.shares) {
      add(expense.payerID, -expense.shares[me]);
    }
  }
  return Object.fromEntries(Object.entries(result).filter(([, value]) => value !== 0));
}

/** The fewest-payments version: everyone's total stays the same, but who pays whom can change. See Config/data-format.md. */
export function payments(expenses) {
  const net = {};
  for (const { payerID, shares } of expenses) {
    for (const [id, share] of Object.entries(shares)) {
      net[payerID] = (net[payerID] ?? 0) + share;
      net[id] = (net[id] ?? 0) - share;
    }
  }
  const people = Object.keys(net).sort();
  // The first of equals wins, so ties go to the smaller ID.
  const most = (sign) => people.reduce((best, id) => (net[id] * sign > (best ? net[best] * sign : 0) ? id : best), null);
  const result = [];
  for (let from, to; (from = most(-1)) && (to = most(1));) {
    const amount = Math.min(-net[from], net[to]);
    net[from] += amount;
    net[to] -= amount;
    result.push({ from, to, amount });
  }
  return result;
}

/** Like `balances`, from the payments I'm in. */
export const simplified = (expenses, me) => Object.fromEntries(payments(expenses).filter(({ from, to }) => from === me || to === me)
  .map(({ from, to, amount }) => (to === me ? [from, amount] : [to, -amount])));

export const effect = (expense, me) => (expense.payerID === me ? expense.amount : 0) - (expense.shares[me] ?? 0);

/** One sum per symbol: [{ symbol, minor, digits }]. Different symbols are never mixed. */
export function addUp(amounts) {
  const sums = new Map();
  for (const { minor, currency, symbol = symbolOf(currency), digits = digitsOf(currency) } of amounts) {
    const old = sums.get(symbol) ?? { minor: 0, digits };
    const most = Math.max(old.digits, digits);
    sums.set(symbol, { symbol, digits: most, minor: rescale(old.minor, old.digits, most) + rescale(minor, digits, most) });
  }
  return [...sums.values()].filter((sum) => sum.minor !== 0).sort((a, b) => (a.symbol < b.symbol ? -1 : 1));
}

// MARK: Repeating. Days are text, "2027-01-31", so time zones can't move them. See Config/data-format.md.

/** The day it was here at that moment. */
export function dayOf(ms) {
  const d = new Date(ms);
  return new Date(ms - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}
/** Noon in UTC, which is the same day almost everywhere. */
export const noonOf = (day) => Date.parse(`${day}T12:00:00Z`);

/** start + n × every. A day that doesn't exist becomes the last of its month. */
function step(start, every, n) {
  const [, count, unit] = every.match(/^P(\d+)([WMY])$/);
  const [y, m, d] = start.split("-").map(Number);
  if (unit === "W") return new Date(Date.UTC(y, m - 1, d + 7 * count * n)).toISOString().slice(0, 10);
  const month = m - 1 + count * n * (unit === "Y" ? 12 : 1);
  const last = new Date(Date.UTC(y, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, month, Math.min(d, last))).toISOString().slice(0, 10);
}

const isDay = (text) => /^[12]\d{3}-\d\d-\d\d$/.test(text) && !Number.isNaN(noonOf(text)) && new Date(noonOf(text)).toISOString().startsWith(text);
/** Rules from a newer version may say things this one can't follow. Those are left alone. */
export const isReadable = ({ every, start, next }) => /^P[1-9]\d{0,2}[WMY]$/.test(every) && isDay(start) && isDay(next);

/** The schedule's first day after both `start` and `day`. */
export function dayAfter(start, every, day) {
  let n = 1;
  while (step(start, every, n) <= day) n += 1;
  return step(start, every, n);
}

/** The schedule's days from `next` to `today`. */
export function dueDays({ start, every, next }, today) {
  const result = [];
  for (let n = 1, day; (day = step(start, every, n)) <= today; n += 1) if (day >= next) result.push(day);
  return result;
}

// MARK: Search

const plain = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Whether every typed word is somewhere in `texts`, ignoring case and accents. */
export function matches(query, texts) {
  const all = plain(texts.join("\n"));
  return plain(query).split(/\s+/).every((word) => all.includes(word));
}

// MARK: The wavy edge of a group's header, the same curve the iPhone draws for that group.

export function cutEdge(seed) {
  const fit = (value) => BigInt.asUintN(64, value);
  let state = new TextEncoder().encode(seed).reduce((n, byte) => fit((n ^ BigInt(byte)) * 0x100000001b3n), 0xcbf29ce484222325n);
  const pick = (low, high) => {
    state = fit(state * 6364136223846793005n + 1442695040888963407n);
    return low + ((high - low) * Number(state >> 40n)) / 2 ** 24;
  };
  let main = [[0, pick(6, 12)], [pick(0.26, 0.38), pick(21, 25)], [pick(0.72, 0.84), pick(0, 3)], [1, pick(9, 14)]];
  const slip = pick(0.05, 0.09);
  let ribbon = [[0, main[0][1] + pick(1, 3)], [main[1][0] + slip, main[1][1] + pick(6, 9)],
    [main[2][0] + slip, main[2][1] + pick(5, 8)], [1, main[3][1] + pick(2, 5)]];
  if (pick(0, 1) > 0.5) {
    const mirrored = (knots) => knots.toReversed().map(([x, y]) => [1 - x, y]);
    [main, ribbon] = [mirrored(main), mirrored(ribbon)];
  }
  return { main, ribbon };
}
