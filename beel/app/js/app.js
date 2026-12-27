import config from "../config.js";
import { Cloud, shareCode } from "./cloud.js";
import { localSymbol, symbols } from "./core.js";
import { demoStore } from "./demo.js";
import { h } from "./dom.js";
import { expenseSheet, joinSheet, linkSheet, newGroupSheet, paymentSheet, peopleSheet, settleSheet, toast } from "./sheets.js";
import { Store } from "./store.js";
import { isSpanish, t } from "./text.js";
import "./theme.js";
import { addButton, groupView, homeView, personView, wave } from "./views.js";

const { beelTheme } = globalThis;
const isDemo = !config.apiToken || new URLSearchParams(location.search).has("demo");
const $ = (id) => document.getElementById(id);
const wide = matchMedia("(min-width: 900px)");
document.documentElement.lang = isSpanish() ? "es" : "en";

let store = isDemo ? demoStore() : new Store();
let cloud = null;
let tab = "groups";
let isJoining = false;

/** What this browser remembers: a name and a symbol. The groups themselves are always read from iCloud. */
const remembered = {
  get(key) { try { return localStorage.getItem(`beel.${key}`); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(`beel.${key}`, value); } catch { /* Private windows can refuse. */ } },
};

/** The field stays the same element while the page around it is redrawn, so typing is never interrupted. */
const search = { isOpen: false, groupID: null, field: h("input.find", { type: "search", placeholder: t("Search"), "aria-label": t("Search"), autocomplete: "off", enterkeyhint: "search",
  oninput: () => render(), onkeydown: (event) => {
    if (event.key === "Escape") act.closeSearch();
    if (event.key === "Enter") search.field.blur();
  } }) };

// MARK: Where we are

function route() {
  const [, kind, id] = location.hash.match(/^#\/(\w+)\/([^?]+)/) ?? [];
  try { return { kind, id: id && decodeURIComponent(id) }; } catch { return {}; }
}
const go = (group) => { location.hash = `#/group/${encodeURIComponent(group.id)}`; };

const act = {
  tab(next) { tab = next; render(); },
  retry() { if (cloud?.problem === "signedOut") location.reload(); else cloud?.refresh(); },
  newGroup() { newGroupSheet(store, (group) => { go(group); act.people(group); }); },
  newExpense(group) { expenseSheet(store, group); },
  editExpense(expense) { expenseSheet(store, store.groups.get(expense.groupID), expense); },
  payment(payment) { paymentSheet(store, payment); },
  settle(me, other, balance) { settleSheet(store, me, other, balance); },
  openSearch() { search.isOpen = true; render(); search.field.focus(); },
  closeSearch() { search.isOpen = false; search.field.value = ""; render(); },
  joinLink() { linkSheet(join); },
  people(group) {
    peopleSheet(store, group, {
      invite: share,
      async leave({ id }) {
        if (cloud) await cloud.leave(id); else store.forgetGroup(id);
        location.hash = "#/";
        render();
      },
    });
  },
  more() { $("menu").showPopover(); },
};

async function share(group) {
  const code = cloud ? await cloud.invite(group.id) : "sample-invite-link";
  const url = `${location.origin}${location.pathname}#/join/${code}`;
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try { return await navigator.share({ url }); } catch (error) { if (error.name === "AbortError") return; }
  }
  await navigator.clipboard.writeText(url);
  toast(t("Copied"));
}

async function join(link) {
  const code = shareCode(link);
  if (!code || !cloud) return false;
  try { await cloud.accept(code); return true; } catch (error) { console.error("Joining failed:", error); return false; }
}

// MARK: Drawing

function render() {
  if (!store.myID || !store.myName) return;
  const { kind, id } = route();
  const groups = store.joined;
  // With room for both, the latest group sits next to the list instead of a blank half.
  const showsHome = kind !== "group" && kind !== "person";
  const selected = showsHome ? (wide.matches ? groups[0]?.id : undefined) : id;
  const focused = document.activeElement?.closest("a[href]")?.getAttribute("href");

  const isTyping = document.activeElement === search.field;
  if (search.groupID !== selected) Object.assign(search, { isOpen: false, groupID: selected }).field.value = "";

  document.body.className = showsHome ? "at-home" : "at-detail";
  const homeScroll = $("home").scrollTop;
  $("home").replaceChildren(...homeView({ store, tab, problem: cloud?.problem, selected, act }).flat(Infinity).filter(Boolean));
  $("home").scrollTop = homeScroll;
  const detail = kind === "person" ? personView({ store, id, act }) : selected ? groupView({ store, id: selected, act, search }) : [wave("beel")];
  const isSame = $("detail").dataset.id === String(selected);
  // On a phone the whole page scrolls; next to the list, only the lines do.
  const scrollers = () => [$("detail"), $("detail").querySelector(".lines, .receipt")];
  const detailScroll = scrollers().map((element) => (isSame && element?.scrollTop) || 0);
  $("detail").className = kind === "person" ? "person" : selected ? "group" : "";
  $("detail").dataset.id = String(selected);
  $("detail").replaceChildren(...detail);
  scrollers().forEach((element, n) => { if (element) element.scrollTop = detailScroll[n]; });
  if (isTyping && search.isOpen) search.field.focus({ preventScroll: true });
  if (focused) document.querySelector(`a[href="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });

  const current = (kind !== "person" && groups.find((g) => g.id === selected)) || groups.find((g) => g.id === store.lastGroupID) || groups[0];
  $("add").replaceChildren(...(current ? [addButton(() => act.newExpense(store.groups.get(current.id)))] : []));

  const waiting = store.toJoin;
  if (waiting && !isJoining) {
    if (store.people(waiting.id).some((m) => !m.userID)) {
      isJoining = true;
      joinSheet(store, waiting, () => { isJoining = false; go(waiting); render(); });
    } else {
      store.join(waiting.id, null);
      go(waiting);
    }
  }
}

function showStart(...children) {
  document.body.className = "at-start";
  $("start").replaceChildren(...children.filter(Boolean));
}

/** First visit without any groups: a name and, if the guess is wrong, a money symbol. */
function welcome() {
  return new Promise((resolve) => {
    const name = h("input.big", { placeholder: t("Your name"), "aria-label": t("Your name"), autocomplete: "given-name", maxlength: 100, required: true });
    const symbol = h("select", { "aria-label": t("Currency") }, symbols().map((s) => h("option", { value: s }, s)));
    symbol.value = localSymbol();
    showStart(h("form", { onsubmit: (event) => {
      event.preventDefault();
      if (name.value.trim()) resolve({ name: name.value.trim(), symbol: symbol.value });
    } }, h("div.tile", {}, h("img", { src: "mark.png", alt: "Beel" })), name, symbol, h("button.main", { type: "submit" }, t("Start"))));
    name.focus();
  });
}

// MARK: Starting

function buildMenu() {
  const link = (label, href) => h("a", { href, target: "_blank", rel: "noopener" }, label);
  const language = isSpanish() ? "#es" : "#en";
  const themeName = () => t(beelTheme.isDark() ? "Light mode" : "Dark mode");
  const theme = h("button", { type: "button", onclick: () => { beelTheme.toggle(); theme.textContent = themeName(); $("menu").hidePopover(); } }, themeName());
  beelTheme.onSystemChange(() => { theme.textContent = themeName(); });
  $("menu").prepend(...[
    theme,
    cloud && h("button", { type: "button", onclick: () => { $("menu").hidePopover(); act.joinLink(); } }, t("Join with a link")),
    link(t("Help"), `https://yozki.github.io/beel/support/${language}`), link(t("Privacy"), `https://yozki.github.io/beel/privacy/${language}`),
  ].filter(Boolean));
}

function loadCloudKit() {
  return new Promise((resolve, reject) => {
    const script = h("script", { src: "https://cdn.apple-cloudkit.com/ck/2/cloudkit.js", onload: () => resolve(globalThis.CloudKit), onerror: reject });
    document.head.append(script);
  });
}

async function start() {
  addEventListener("hashchange", () => {
    const { kind, id } = route();
    if (kind === "join" && cloud) openInvite(id);
    render();
  });
  wide.addEventListener("change", render);

  if (isDemo) {
    store.addEventListener("change", render);
    buildMenu();
    return render();
  }

  const mark = h("div.tile", {}, h("img", { src: "mark.png", alt: "Beel" }));
  showStart(mark, h("div.spinner"));
  const invited = route().kind === "join" ? route().id : null;
  let container;
  let identity;
  try {
    const CloudKit = await loadCloudKit();
    CloudKit.configure({ locale: isSpanish() ? "es-mx" : "en-us", containers: [{
      containerIdentifier: config.containerIdentifier, environment: config.environment,
      apiTokenAuth: { apiToken: config.apiToken, persist: true, signInButton: { id: "apple-sign-in", theme: "white" }, signOutButton: { id: "apple-sign-out", theme: "white-with-outline" } },
    }] });
    container = CloudKit.getDefaultContainer();
    // Apple draws its own buttons, so their places have to exist first.
    showStart(mark, h("div", { id: "apple-sign-in" }),
      invited && /iPhone/.test(navigator.userAgent) && h("a.plain", { href: `https://www.icloud.com/share/${encodeURIComponent(invited)}` }, t("Open in the app")));
    identity = (await container.setUpAuth()) ?? (await container.whenUserSignsIn());
  } catch (error) {
    console.error("Sign-in failed:", error);
    return showStart(mark, h("p", {}, t("Can't reach iCloud")), h("button.main", { type: "button", onclick: () => location.reload() }, t("Sign in")));
  }

  container.whenUserSignsOut().then(() => location.reload());
  cloud = new Cloud(store, container);
  store.myID = identity.userRecordName;
  buildMenu();
  showStart(mark, h("div.spinner"));
  await cloud.refresh();
  if (cloud.problem && !store.groups.size) {
    return showStart(mark, h("p", {}, t(cloud.problem === "signedOut" ? "Sign in again to keep going" : "Can't reach iCloud")), h("button.main", { type: "button", onclick: () => location.reload() }, t("Sign in")));
  }

  // Someone who already uses the iPhone app has a name and a symbol in their groups.
  const me = store.joined.map((g) => store.me(g.id))[0];
  if (me) {
    store.myName = me.name;
    store.symbol = remembered.get("symbol") ?? store.joined.find((g) => g.isMine)?.currency ?? store.joined[0].currency;
  } else if (remembered.get("name") && remembered.get("user") === store.myID) {
    store.myName = remembered.get("name");
    store.symbol = remembered.get("symbol") ?? localSymbol();
  } else {
    const answer = await welcome();
    store.myName = answer.name;
    store.symbol = answer.symbol;
    remembered.set("name", answer.name);
    remembered.set("symbol", answer.symbol);
    remembered.set("user", store.myID);
  }

  store.addEventListener("change", render);
  render();
  if (invited) openInvite(invited);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) cloud.refresh(); });
  setInterval(() => { if (!document.hidden) cloud.refresh(); }, 30_000);
  addEventListener("beforeunload", (event) => { if (cloud.hasUnsent) event.preventDefault(); });
}

async function openInvite(code) {
  history.replaceState(null, "", "#/");
  if (!(await join(code))) toast(t("That link didn't work"));
}

start();
