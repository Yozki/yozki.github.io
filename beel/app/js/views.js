import { addUp, cutEdge, editable, digitsOf, effect, getLocale, matches, money } from "./core.js";
import { h, icon } from "./dom.js";
import { t } from "./text.js";

const day = (ms) => new Intl.DateTimeFormat(getLocale(), { day: "numeric", month: "short" }).format(ms);

export function avatar(name) {
  const shade = [...name].reduce((n, letter) => n + letter.codePointAt(0), 0) % 4;
  return h(`span.avatar.shade${shade}`, { "aria-hidden": "true" }, [...name.toUpperCase()][0] ?? "");
}
const badge = (emoji) => h("span.badge", { "aria-hidden": "true" }, emoji);

/** Green when they owe you, dark red when you owe, a quiet check when settled. */
function balance(amounts) {
  const sums = addUp(amounts);
  if (!sums.length) return h("span.quiet", { role: "img", "aria-label": t("Settled up") }, icon("check", 18));
  return h("span.sums", {}, sums.map((sum) => h(`span.money.${sum.minor < 0 ? "owe" : "owed"}`, {},
    (sum.minor < 0 ? "−" : "+") + money(Math.abs(sum.minor), sum.symbol, sum.digits))));
}

const row = (lead, title, amounts, props) => h(props.href ? "a.row" : "button.row", { type: props.href ? undefined : "button", ...props },
  lead, h("span.grow", {}, title), balance(amounts));

function totals(people) {
  const pick = (sign) => addUp(people.flatMap((person) => addUp(person.parts).filter((sum) => sum.minor * sign > 0)));
  const [owed, owe] = [pick(1), pick(-1)];
  if (!owed.length && !owe.length) return h("div.totals.settled", {}, icon("check", 28), t("All settled up"));
  const one = (title, sums, kind) => sums.length > 0 && h("div", {}, h("div.quiet", {}, title),
    sums.map((sum) => h(`div.money.total.${kind}`, {}, money(Math.abs(sum.minor), sum.symbol, sum.digits))));
  return h(`div.totals${owed.length && owe.length ? "" : ".alone"}`, {}, one(t("You're owed"), owed, "owed"), one(t("You owe"), owe, "owe"));
}

/** Cream paper, torn along the logo's zigzag at the top. */
const receipt = (...children) => h("div.receipt", {}, h("div.paper", {}, children));

export const roundButton = (name, label, onclick) => h("button.round", { type: "button", "aria-label": label, title: label, onclick }, icon(name));
export const addButton = (onclick) => h("button.add", { type: "button", "aria-label": t("Add expense"), title: t("Add expense"), onclick }, icon("plus", 26));

const notes = { offline: "Can't reach iCloud", storageFull: "iCloud storage is full", signedOut: "Sign in again to keep going", refused: "Some changes weren't saved" };

export function homeView({ store, tab, problem, selected, act }) {
  const groups = store.joined;
  const people = store.everyone;
  const tabButton = (id, label) => h("button", { type: "button", role: "tab", "aria-selected": String(tab === id), onclick: () => act.tab(id) }, label);
  return [
    h("header.bar", {},
      roundButton("more", t("More"), act.more),
      h("img.mark", { src: "mark.png", alt: "Beel", width: 40, height: 40 }),
      groups.length ? roundButton("people", t("New group"), act.newGroup) : h("span.spacer")),
    problem && h("button.note", { type: "button", onclick: act.retry }, t(notes[problem])),
    groups.length > 0
      ? [
        h("div.tabs", { role: "tablist", "aria-label": t("View") }, tabButton("groups", t("Groups")), tabButton("people", t("People"))),
        receipt(totals(people), tab === "groups"
          ? groups.map((group) => row(badge(group.emoji), group.name, Object.values(store.balances(group.id)).map((minor) => ({ minor, currency: group.currency })),
            { href: `#/group/${encodeURIComponent(group.id)}`, "aria-current": selected === group.id ? "page" : undefined }))
          : people.map((person) => row(avatar(person.name), person.name, person.parts, { href: `#/person/${encodeURIComponent(person.id)}`, "aria-current": selected === person.id ? "page" : undefined }))),
      ]
      : h("div.empty", {}, h("p", {}, t("No groups yet")), h("button.main", { type: "button", onclick: act.newGroup }, t("New group")), h("button.plain", { type: "button", onclick: act.joinLink }, t("Join with a link"))),
  ];
}

/** A curve through the edge's points, in a 1000-wide box stretched to the header. */
function edgePath(knots) {
  const [first, ...rest] = knots.map(([x, y]) => [x * 1000, y]);
  let [px, py] = first;
  let path = `M0 -1V${py}`;
  for (const [x, y] of rest) {
    const reach = (x - px) * 0.45;
    path += `C${px + reach} ${py} ${x - reach} ${y} ${x} ${y}`;
    [px, py] = [x, y];
  }
  return `${path}V-1Z`;
}

export function wave(seed) {
  const edge = cutEdge(seed);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [key, value] of Object.entries({ viewBox: "0 0 1000 36", preserveAspectRatio: "none", "aria-hidden": "true", class: "wave" })) svg.setAttribute(key, value);
  for (const [name, knots] of [["ribbon", edge.ribbon], ["cut", edge.main]]) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("class", name);
    path.setAttribute("d", edgePath(knots));
    svg.append(path);
  }
  return svg;
}

const backLink = () => h("a.round.back", { href: "#/", "aria-label": t("Back"), title: t("Back") }, icon("back"));

export function groupView({ store, id, act, search }) {
  const group = store.groups.get(id);
  const me = store.me(id);
  if (!group || !me) return [h("div.head", {}, h("header.bar", {}, backLink(), h("span.grow"))), wave(id), h("div.empty", {}, h("p", {}, t("This group is gone")))];
  const owed = store.balances(id);
  const currency = group.currency;
  const nameOf = (memberID) => (memberID === me.id ? t("You") : store.members.get(memberID)?.name ?? "?");

  const history = store.history(id);
  const query = search.isOpen ? search.field.value.trim() : "";
  const shown = !query ? history : history.filter((e) => matches(query, [e.title, nameOf(e.payerID),
    ...(e.kind === "payment" ? Object.keys(e.shares).map(nameOf) : []), money(e.amount, currency), editable(e.amount, digitsOf(currency))]));

  const expense = (e) => {
    const moved = effect(e, me.id);
    const total = money(e.amount, currency);
    return h("button.line", { type: "button", onclick: () => act.editExpense(e) },
      h("span.grow", {},
        h("span.title", {}, h("span", {}, e.title), store.photosOf(e.id).length > 0 && h("span.quiet", { role: "img", "aria-label": t("Has photos") }, icon("clip", 14)),
          store.ruleOf(e.id) && h("span.quiet", { role: "img", "aria-label": t("Repeats") }, icon("repeat", 14))),
        h("small", {}, e.payerID === me.id ? t("You paid %@", total) : t("%@ paid %@", nameOf(e.payerID), total))),
      h("span.end", {}, moved !== 0 && balance([{ minor: moved, currency }]), h("small", {}, day(e.date))));
  };
  const payment = (e) => h("button.line.payment", { type: "button", onclick: () => act.payment(e) },
    icon("check", 20), h("span.grow", {}, `${nameOf(e.payerID)} → ${nameOf(Object.keys(e.shares)[0])}`),
    h("span.end", {}, h("span.money", {}, money(e.amount, currency)), h("small", {}, day(e.date))));

  return [
    h("div.head", {},
      h("header.bar", {}, backLink(), search.isOpen ? search.field : h("h1", {}, `${group.emoji} ${group.name}`),
        search.isOpen ? roundButton("close", t("Close"), act.closeSearch) : history.length > 0 && roundButton("search", t("Search"), act.openSearch),
        roundButton("people", t("People"), () => act.people(group))),
      h("div.head-rows", {},
        h("div.row.mine", {}, h("span.grow", {}, t("Your balance")), balance(Object.values(owed).map((minor) => ({ minor, currency })))),
        store.people(id).filter((m) => owed[m.id]).map((m) => row(avatar(m.name), m.name, [{ minor: owed[m.id], currency }], { onclick: () => act.settle(me, m, owed[m.id]) })))),
    wave(id),
    h("div.lines", {}, shown.map((e) => (e.kind === "payment" ? payment(e) : expense(e))),
      history.length > 0 && !shown.length && h("p.quiet.nothing", { role: "status" }, t("Nothing found"))),
  ];
}

export function personView({ store, id, act }) {
  const person = store.everyone.find((p) => p.id === id);
  const name = person?.name ?? [...store.members.values()].find((m) => (m.userID ?? m.id) === id)?.name ?? "";
  return [
    h("header.bar", {}, backLink(), h("h1", {}, name), h("span.spacer")),
    wave(id),
    receipt(totals(person ? [person] : []), person?.parts.map((part) => row(badge(part.group.emoji), part.group.name, [part],
      { onclick: () => act.settle(store.me(part.group.id), part.member, part.minor) }))),
  ];
}
