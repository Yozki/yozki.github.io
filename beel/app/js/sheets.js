import { SplitDraft, dayOf, digitsOf, editable, money, parse, rescale, symbolOf } from "./core.js";
import { h, icon } from "./dom.js";
import { newID } from "./store.js";
import { t } from "./text.js";
import { avatar } from "./views.js";

const emojis = ["🏖️", "🏠", "🍽️", "✈️", "🎉", "🚗", "⚽️", "🎁", "🛒", "❤️", "🎮", "🍕", "🍻", "☕️", "🎬", "🎸", "⛺️", "🐶", "💡", "💼"];

/** A panel over the page. `canLeave` guards against losing something typed with a stray click outside. */
export function sheet({ title, content, action, cancel = t("Cancel"), canLeave = () => true, closed, locked = false }) {
  const close = () => dialog.close();
  const form = h("form", { method: "dialog", onsubmit: (event) => { event.preventDefault(); if (!action?.button.disabled) action?.run(close); } },
    h("div.sheet-bar", {},
      locked ? h("span") : h("button.plain", { type: "button", onclick: close }, cancel),
      typeof title === "string" ? h("h2", {}, title) : title,
      action?.button ?? h("span")),
    content);
  const dialog = h("dialog", { "aria-label": typeof title === "string" ? title : undefined,
    onclick: (event) => { if (event.target === dialog && !locked && canLeave()) close(); },
    oncancel: (event) => { if (locked || !canLeave()) event.preventDefault(); },
    onclose: () => { dialog.remove(); closed?.(); } }, form);
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, form, close };
}

const submit = (label) => h("button.main.small", { type: "submit" }, label);

/** Asks before something that can't be undone. */
export function confirm(question, label) {
  return new Promise((resolve) => {
    let answer = false;
    const { close } = sheet({ title: "", closed: () => resolve(answer), content: h("div.ask", {}, h("p", {}, question),
      h("button.danger", { type: "button", onclick: () => { answer = true; close(); } }, label)) });
  });
}

export function toast(message) {
  document.querySelector(".toast")?.remove();
  const note = h("div.toast", { role: "status" }, message);
  (document.querySelector("dialog[open]:last-of-type") ?? document.body).append(note);
  setTimeout(() => note.remove(), 3000);
}

/** A field that holds a whole number of cents, shown the way people write it. */
function numberField({ label, digits, className = "", type }) {
  const field = h(`input${className}`, { inputmode: "decimal", autocomplete: "off", placeholder: "0", "aria-label": label,
    onfocus: () => field.select(), onblur: () => field.show(field.current), oninput: () => type(parse(field.value, digits())) });
  field.show = (value) => {
    field.current = value;
    if (document.activeElement !== field) field.value = editable(value, digits());
  };
  return field;
}

/** The logo and the amount for a moment, then out of the way. A click skips it. */
function celebrate({ dialog, close }, art, amount, detail) {
  let isOver = false;
  const end = () => { if (!isOver) { isOver = true; close(); } };
  dialog.querySelector("form").replaceWith(h("div.celebration", { role: "status", onclick: end }, art, h("div.money.total", {}, amount), h("p", {}, detail)));
  setTimeout(end, 1700);
}

// MARK: Expenses

const schedules = { "": "Never", P1W: "Every week", P2W: "Every 2 weeks", P1M: "Every month", P1Y: "Every year" };

export function expenseSheet(store, group, original) {
  const id = original?.id ?? newID();
  const draft = original
    ? new SplitDraft({ total: original.amount, mode: original.mode, included: Object.keys(original.shares), typed: original.typed, seed: id })
    : new SplitDraft({ seed: id, included: store.people(group.id).map((m) => m.id) });
  let payerID = original?.payerID ?? store.me(group.id).id;
  let isTouched = false;
  const nameOf = (m) => (m.userID === store.myID ? t("You") : m.name);

  const save = submit(t("Save"));
  const symbol = h("span.quiet");
  const amount = numberField({ label: t("Amount"), digits: () => digitsOf(group.currency), className: ".money.big", type: (value) => { draft.total = value ?? 0; amount.current = draft.total; update(); } });
  const title = h("input", { placeholder: t("What was it?"), "aria-label": t("What was it?"), maxlength: 200, value: original?.title ?? "" });
  const date = h("input", { type: "date", "aria-label": t("Date"), required: true, value: dayOf(original?.date ?? Date.now()) });
  const every = original && store.ruleOf(id)?.every;
  // A schedule from a newer version is shown as "…" and stays as it is.
  const repeat = h("select", { "aria-label": t("Repeat") }, Object.entries({ ...schedules, ...(every && !schedules[every] ? { [every]: "…" } : {}) }).map(([value, label]) => h("option", { value }, t(label))));
  repeat.value = every ?? "";
  const payer = h("select", { "aria-label": t("Paid by"), onchange: () => { payerID = payer.value; } });
  const modes = h("div.tabs.light", { role: "radiogroup", "aria-label": t("Split") });
  const list = h("div");
  const left = h("p.owe.left", { role: "status" });
  let rows = [];

  function build() {
    symbol.textContent = symbolOf(group.currency);
    // Someone removed since is still in an old expense's split.
    const members = store.people(group.id);
    payer.replaceChildren(...members.map((m) => h("option", { value: m.id }, nameOf(m))));
    payer.value = payerID;
    modes.replaceChildren(...[["even", "=", "Evenly"], ["percent", "%", "By percentage"], ["amount", symbolOf(group.currency), "By amount"]].map(([mode, sign, label]) =>
      h("button", { type: "button", role: "radio", "aria-label": t(label), title: t(label), "aria-checked": String(draft.mode === mode),
        onclick: () => { draft.mode = mode; draft.typed = {}; isTouched = true; build(); } }, sign)));
    rows = members.map((m) => {
      const box = h("input", { type: "checkbox", checked: draft.included.has(m.id), onchange: () => {
        if (box.checked) draft.included.add(m.id); else draft.included.delete(m.id);
        delete draft.typed[m.id];
        update();
      } });
      const field = numberField({ label: nameOf(m), digits: () => (draft.mode === "percent" ? 2 : digitsOf(group.currency)), className: ".money",
        type: (value) => { if (value === null) delete draft.typed[m.id]; else draft.typed[m.id] = value; update(); } });
      const fixed = h("span.money.quiet");
      const end = h("span.part", {}, fixed, field, draft.mode === "percent" && h("span.quiet", {}, "%"));
      return { m, end, field, fixed, element: h("div.split", {}, h("label", {}, box, h("span.grow", {}, nameOf(m))), end) };
    });
    list.replaceChildren(...rows.map((r) => r.element));
    update();
  }

  function update() {
    const values = draft.values;
    amount.show(draft.total);
    for (const { m, end, field, fixed } of rows) {
      const isIn = draft.included.has(m.id);
      end.hidden = !isIn;
      field.hidden = draft.mode === "even";
      fixed.hidden = draft.mode !== "even" || !draft.total;
      fixed.textContent = money(values[m.id] ?? 0, group.currency);
      field.show(values[m.id] ?? 0);
    }
    const rest = draft.remaining;
    const text = draft.mode === "percent" ? `${editable(Math.abs(rest), 2)}%` : money(Math.abs(rest), group.currency);
    left.textContent = draft.total > 0 && rest !== 0 ? t(rest > 0 ? "%@ left" : "%@ over", text) : "";
    save.disabled = !draft.isValid;
  }

  const groups = store.joined;
  const picker = !original && groups.length > 1
    ? h("select.title", { "aria-label": t("Group"), onchange: () => {
      const next = store.groups.get(picker.value);
      draft.total = rescale(draft.total, digitsOf(group.currency), digitsOf(next.currency));
      group = next;
      payerID = store.me(group.id).id;
      draft.included = new Set(store.people(group.id).map((m) => m.id));
      draft.typed = {};
      build();
    } }, groups.map((g) => h("option", { value: g.id }, `${g.emoji} ${g.name}`)))
    : `${group.emoji} ${group.name}`;
  if (typeof picker !== "string") picker.value = group.id;

  const photos = original ? store.photosOf(id).filter((p) => p.url?.startsWith("https://")) : [];
  const panel = sheet({
    title: picker,
    canLeave: () => !isTouched,
    action: { button: save, run: (close) => {
      if (!date.value) return;
      const [y, m, d] = date.value.split("-").map(Number);
      // Keeps the time of day unless the day itself was changed.
      const old = original?.date ?? Date.now();
      const when = dayOf(old) === date.value ? old : new Date(y, m - 1, d, 12).getTime();
      const name = title.value.trim() || t("Expense");
      const expense = { id, groupID: group.id, kind: "expense", title: name, amount: draft.total, date: when, payerID, mode: draft.mode,
        typed: draft.mode === "even" ? {} : Object.fromEntries(Object.entries(draft.typed).filter(([key]) => draft.included.has(key))),
        shares: draft.shares, authorID: original?.authorID ?? store.myID, madeAt: original?.madeAt ?? Date.now() };
      store.saveExpense(expense, repeat.value || null);
      if (original) return close();
      celebrate(panel, h("div.tile", {}, h("img", { src: "mark.png", alt: "" })), money(draft.total, group.currency), name);
    } },
    content: h("div.fields", { oninput: () => { isTouched = true; } },
      h("div.card", {}, h("div.field.amount", {}, symbol, amount), h("div.field", {}, title), h("label.field", {}, h("span.grow", {}, t("Date")), date), h("label.field", {}, h("span.grow", {}, t("Repeat")), repeat)),
      photos.length > 0 && h("div.photos", {}, photos.map((p) => h("a", { href: p.url, target: "_blank", rel: "noopener noreferrer" }, h("img", { src: p.url, alt: t("Photo"), referrerpolicy: "no-referrer" })))),
      h("div.card", {}, h("label.field", {}, h("span.grow", {}, t("Paid by")), payer), h("div.field", {}, modes), list),
      left,
      original && h("button.danger", { type: "button", onclick: async () => {
        if (!(await confirm(t("Delete this expense?"), t("Delete expense")))) return;
        store.deleteExpense(id);
        panel.close();
      } }, t("Delete expense"))),
  });
  build();
  if (!original) amount.focus();
}

/** Payments can't be edited, on the iPhone either. */
export async function paymentSheet(store, payment) {
  if (await confirm(t("Delete this payment?"), t("Delete payment"))) store.deleteExpense(payment.id);
}

/** Records money changing hands. The amount starts at the full balance. */
export function settleSheet(store, me, other, balance) {
  const [payer, receiver] = balance > 0 ? [other, me] : [me, other];
  const { currency } = store.groups.get(me.groupID);
  let total = Math.abs(balance);
  const button = h("button.main", { type: "submit" }, t("Settle up"));
  const field = numberField({ label: t("Amount"), digits: () => digitsOf(currency), className: ".money.big", type: (value) => {
    total = value ?? 0;
    field.current = total;
    button.disabled = !total;
  } });
  const summary = balance > 0 ? t("%@ paid you", other.name) : t("You paid to %@", other.name);
  const pair = (middle, kind) => h(`div.pair${kind}`, {}, avatar(payer.name), middle, avatar(receiver.name));
  const panel = sheet({ title: "", content: h("div.settle", {}, pair(icon("arrow"), ""), h("h2", {}, summary), h("div.amount", {}, h("span.quiet", {}, symbolOf(currency)), field), button),
    action: { button: h("span"), run: () => {
      if (!total) return;
      store.recordPayment(payer, receiver, total);
      celebrate(panel, pair(h("span.coin", {}, h("img", { src: "mark.png", alt: "" })), ".hop"), money(total, currency), summary);
    } } });
  field.show(total);
  field.focus();
}

// MARK: Groups

function groupFields(name, emoji) {
  const state = { emoji };
  const field = h("input", { placeholder: t("Name"), "aria-label": t("Name"), maxlength: 100, value: name });
  const shown = h("span.chosen", { "aria-hidden": "true" }, emoji);
  const options = h("div.emojis", { role: "radiogroup", "aria-label": t("Icon") }, emojis.map((option) => h("button", { type: "button", role: "radio", "aria-checked": String(option === emoji), onclick: (event) => {
    state.emoji = shown.textContent = option;
    for (const button of options.children) button.setAttribute("aria-checked", String(button === event.currentTarget));
  } }, option)));
  return { field, get emoji() { return state.emoji; }, element: h("div.card", {}, h("div.field", {}, shown, field), options) };
}

export function newGroupSheet(store, created) {
  const fields = groupFields("", emojis[0]);
  const create = submit(t("Create"));
  create.disabled = true;
  fields.field.addEventListener("input", () => { create.disabled = !fields.field.value.trim(); });
  sheet({ title: t("New group"), content: h("div.fields", {}, fields.element), action: { button: create, run: (close) => {
    const group = store.createGroup(fields.field.value.trim(), fields.emoji);
    close();
    created(group);
  } } });
  fields.field.focus();
}

export function peopleSheet(store, group, { invite, leave }) {
  const fields = groupFields(group.name, group.emoji);
  const list = h("div");
  const myName = h("input", { "aria-label": t("Your name"), maxlength: 100, value: store.myName });
  const newName = h("input", { placeholder: t("Add by name"), "aria-label": t("Add by name"), maxlength: 100, enterkeyhint: "done" });
  const add = () => {
    if (newName.value.trim()) store.addMember(newName.value.trim(), group.id);
    newName.value = "";
    show();
  };
  const fewer = h("input.switch", { type: "checkbox", role: "switch", checked: Boolean(group.simplify), onchange: () => store.updateGroup(group.id, { simplify: fewer.checked }) });
  const fewerCard = h("div.card", {}, h("label.field", {}, h("span.grow", {}, t("Fewer payments")), fewer));
  function show() {
    // Between two people there's nothing to simplify.
    fewerCard.hidden = store.people(group.id).length < 3 && !fewer.checked;
    list.replaceChildren(...store.people(group.id).map((m) => h("div.field", {}, avatar(m.name),
      m.userID === store.myID ? myName : h("span.grow", {}, m.name),
      !m.userID && h("span.quiet", { role: "img", "aria-label": t("Hasn't joined"), title: t("Hasn't joined") }, icon("away", 18)),
      store.canRemove(m) && h("button.plain", { type: "button", "aria-label": `${t("Remove")} ${m.name}`, title: t("Remove"), onclick: () => { store.removeMember(m); show(); } }, icon("close", 18)))));
  }
  show();
  const busy = async (event, work) => {
    const button = event.currentTarget;
    button.disabled = true;
    try { await work(); } catch (error) { console.error(error); toast(t("Can't reach iCloud")); }
    button.disabled = false;
  };
  const leaveLabel = group.isMine ? t("Delete group") : t("Leave group");
  let isGone = false;
  const panel = sheet({
    title: group.name, cancel: "",
    action: { button: submit(t("Done")), run: (close) => { if (document.activeElement === newName && newName.value.trim()) add(); else close(); } },
    closed: () => {
      if (isGone) return;
      if (newName.value.trim()) store.addMember(newName.value.trim(), group.id);
      store.rename(myName.value.trim());
      // Only what was edited here, in case someone else renamed it meanwhile.
      const name = fields.field.value.trim();
      store.updateGroup(group.id, { ...(name && name !== group.name ? { name } : {}), ...(fields.emoji !== group.emoji ? { emoji: fields.emoji } : {}) });
    },
    content: h("div.fields", {},
      h("button.main", { type: "button", onclick: (event) => busy(event, () => invite(group)) }, icon("share", 18), t("Invite")),
      h("div.card", {}, list, h("div.field", {}, newName)),
      fewerCard,
      fields.element,
      h("button.danger", { type: "button", onclick: (event) => busy(event, async () => {
        if (!(await confirm(group.isMine ? t("Delete this group for everyone?") : t("Leave this group?"), leaveLabel))) return;
        await leave(group);
        isGone = true;
        panel.close();
      }) }, leaveLabel)),
  });
}

/** After opening an invite to a group where people were already added by name. */
export function joinSheet(store, group, closed) {
  const pick = (member) => { store.join(group.id, member); panel.close(); };
  const panel = sheet({ title: `${group.emoji} ${group.name}`, locked: true, closed, content: h("div.fields", {}, h("h3", {}, t("Which one is you?")),
    h("div.card", {}, store.people(group.id).filter((m) => !m.userID).map((m) => h("button.field", { type: "button", onclick: () => pick(m) }, avatar(m.name), h("span.grow", {}, m.name))),
      h("button.field", { type: "button", onclick: () => pick(null) }, h("span.avatar.shade0", {}, icon("plus", 18)), h("span.grow", {}, t("Someone else"))))) });
}

export function linkSheet(join) {
  const field = h("input", { type: "url", placeholder: "https://www.icloud.com/share/…", "aria-label": t("Paste the invite link") });
  const button = submit(t("Join"));
  sheet({ title: t("Join with a link"), content: h("div.fields", {}, h("div.card", {}, h("div.field", {}, field))), action: { button, run: async (close) => {
    button.disabled = true;
    if (await join(field.value)) return close();
    button.disabled = false;
    toast(t("That link didn't work"));
  } } });
  field.focus();
}
