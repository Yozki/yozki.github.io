import { SplitDraft, balances, dayAfter, dayOf, digitsOf, dueDays, isReadable, noonOf, simplified } from "./core.js";

export const newID = () => crypto.randomUUID().toUpperCase();
/** Edits always move forward in time, even if this computer's clock is behind. */
const stamp = (old = 0) => Math.max(Date.now(), old + 1);
/** Every expense in a repeating series has an ID starting with the same base. */
const baseOf = (expenseID) => expenseID.split(".")[0];
/** iCloud takes at most 200 records at once. */
const mostAtOnce = 150;
const byName = (a, b) => {
  const [x, y] = [a.name.toLowerCase(), b.name.toLowerCase()];
  return x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : 1;
};

/** Everything on screen. The web version of Beel/Data/Store.swift; `outbox` is where edits go to reach iCloud. */
export class Store extends EventTarget {
  myID = null;
  myName = "";
  symbol = "$";
  groups = new Map(); // { id, isMine, zoneID, name, emoji, currency, simplify, madeAt, editedAt }
  members = new Map(); // { id, groupID, name, userID, editedAt }
  expenses = new Map(); // { id, groupID, kind, title, amount, date, payerID, mode, typed, shares, authorID, madeAt, editedAt }
  photos = new Map(); // { id, groupID, expenseID, madeAt, url }
  repeats = new Map(); // { id, groupID, every, start, next, editedAt }
  loaded = new Set();
  lastGroupID = null;
  outbox = null;

  changed() { this.dispatchEvent(new Event("change")); }

  table(type) { return { Group: this.groups, Member: this.members, Expense: this.expenses, Photo: this.photos, Repeat: this.repeats }[type]; }
  /** The type and value behind a record name, whatever it is. */
  find(id) {
    for (const type of ["Group", "Member", "Expense", "Photo", "Repeat"]) {
      const item = this.table(type).get(id);
      if (item) return { type, item, groupID: type === "Group" ? id : item.groupID };
    }
    return null;
  }

  // MARK: Reading

  /** Groups I've joined, most recently active first. */
  get joined() {
    const mine = new Set([...this.members.values()].filter((m) => m.userID === this.myID).map((m) => m.groupID));
    const latest = {};
    for (const e of this.expenses.values()) latest[e.groupID] = Math.max(latest[e.groupID] ?? 0, e.madeAt);
    const when = (group) => latest[group.id] ?? group.madeAt;
    return [...this.groups.values()].filter((g) => mine.has(g.id)).sort((a, b) => when(b) - when(a) || (a.id < b.id ? 1 : -1));
  }

  /** A group I accepted an invite to but have no name in yet. */
  get toJoin() {
    return [...this.groups.values()].filter((g) => !g.isMine && this.loaded.has(g.id) && !this.me(g.id)).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
  }

  people(groupID) {
    return [...this.members.values()].filter((m) => m.groupID === groupID)
      .sort((a, b) => (b.userID === this.myID) - (a.userID === this.myID) || byName(a, b));
  }

  me(groupID) {
    return [...this.members.values()].filter((m) => m.groupID === groupID && m.userID && m.userID === this.myID).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
  }

  history(groupID) {
    return [...this.expenses.values()].filter((e) => e.groupID === groupID)
      .sort((a, b) => b.date - a.date || b.madeAt - a.madeAt || (a.id < b.id ? 1 : -1));
  }

  photosOf(expenseID) {
    return [...this.photos.values()].filter((p) => p.expenseID === expenseID).sort((a, b) => a.madeAt - b.madeAt || (a.id < b.id ? -1 : 1));
  }

  balances(groupID) {
    const me = this.me(groupID);
    if (!me) return {};
    return (this.groups.get(groupID)?.simplify ? simplified : balances)([...this.expenses.values()].filter((e) => e.groupID === groupID), me.id);
  }

  /** The rule an expense repeats by, if it does. */
  ruleOf(expenseID) { return this.repeats.get(`${baseOf(expenseID)}.repeat`); }

  series(expenseID) {
    const base = baseOf(expenseID);
    return [...this.expenses.values()].filter((e) => baseOf(e.id) === base);
  }

  /** What a rule has to add by today: copies of its latest expense, and the rule moved on. */
  due(rule, today = dayOf(Date.now())) {
    if (!isReadable(rule) || rule.next > today) return null;
    const latest = this.series(rule.id).sort((a, b) => b.date - a.date || (a.id < b.id ? 1 : -1))[0];
    if (!latest) return { isOver: true };
    const days = dueDays(rule, today);
    const now = days.slice(0, mostAtOnce);
    const expenses = now.map((day) => {
      const id = `${baseOf(rule.id)}.${day}`;
      const draft = new SplitDraft({ total: latest.amount, mode: latest.mode, included: Object.keys(latest.shares), typed: latest.typed, seed: id });
      const madeAt = Date.now();
      return { ...latest, id, date: noonOf(day), shares: draft.isValid ? draft.shares : latest.shares, authorID: this.myID, madeAt, editedAt: madeAt };
    }).filter((e) => !this.expenses.has(e.id));
    return { expenses, rule: { ...rule, next: days[mostAtOnce] ?? dayAfter(rule.start, rule.every, today) } };
  }

  /** Everyone I share a balance with: [{ id, name, parts: [{ group, member, minor, currency }] }]. */
  get everyone() {
    const result = new Map();
    for (const group of this.joined) {
      for (const [id, minor] of Object.entries(this.balances(group.id))) {
        const member = this.members.get(id);
        if (!member) continue;
        const key = member.userID ?? member.id;
        if (!result.has(key)) result.set(key, { id: key, name: member.name, parts: [] });
        result.get(key).parts.push({ group, member, minor, currency: group.currency, digits: digitsOf(group.currency) });
      }
    }
    return [...result.values()].sort(byName);
  }

  // MARK: Editing

  createGroup(name, emoji) {
    const now = Date.now();
    const id = newID();
    this.groups.set(id, { id, isMine: true, zoneID: { zoneName: id }, name, emoji, currency: this.symbol, madeAt: now, editedAt: now });
    this.loaded.add(id);
    this.lastGroupID = id;
    this.outbox?.createZone(id);
    this.#push(id);
    this.join(id, null);
    return this.groups.get(id);
  }

  updateGroup(id, fields) { this.#edit(this.groups, id, fields); }

  /** Puts me in the group: as a new person, or as someone already added by name. */
  join(groupID, existing) {
    if (!this.myID || this.me(groupID)) return;
    const member = existing ?? { id: `${groupID}.${this.myID}`, groupID };
    this.members.set(member.id, { ...member, userID: this.myID, name: this.myName, editedAt: stamp(member.editedAt) });
    this.#push(member.id);
  }

  rename(name) {
    if (!name || name === this.myName) return;
    this.myName = name;
    for (const m of [...this.members.values()]) if (m.userID === this.myID) this.#edit(this.members, m.id, { name });
  }

  addMember(name, groupID) {
    const id = newID();
    this.members.set(id, { id, groupID, name, userID: null, editedAt: Date.now() });
    this.#push(id);
  }

  /** Only people added by name, who never joined and have no history. */
  canRemove(member) {
    return !member.userID && ![...this.expenses.values()].some((e) => e.payerID === member.id || member.id in e.shares);
  }

  removeMember(member) { if (this.canRemove(member)) this.#drop([member.id]); }

  /** `every` is how often it repeats, null for never. Left out, its schedule stays as it is. */
  saveExpense(expense, every) {
    const old = this.expenses.get(expense.id);
    this.expenses.set(expense.id, { ...expense, editedAt: stamp(old?.editedAt) });
    this.lastGroupID = expense.groupID;
    this.#push(expense.id);
    if (every !== undefined) this.#setRepeat(expense, every, old);
  }

  #setRepeat(expense, every, old) {
    const rule = this.ruleOf(expense.id);
    if (!every) {
      if (rule) this.#drop([rule.id]);
      return;
    }
    const [day, today] = [dayOf(expense.date), dayOf(Date.now())];
    const isMoved = old && rule && dayOf(old.date) === rule.start && day !== rule.start;
    if (rule?.every === every && !isMoved) return;
    const id = `${baseOf(expense.id)}.repeat`;
    this.repeats.set(id, { id, groupID: expense.groupID, every, start: day, next: dayAfter(day, every, today), editedAt: stamp(rule?.editedAt) });
    this.#push(id);
  }

  recordPayment(payer, receiver, amount) {
    if (!(amount > 0)) return;
    const now = Date.now();
    this.saveExpense({ id: newID(), groupID: payer.groupID, kind: "payment", title: "", amount, date: now, payerID: payer.id,
      mode: "amount", typed: {}, shares: { [receiver.id]: amount }, authorID: this.myID, madeAt: now });
  }

  deleteExpense(id) {
    const rule = this.series(id).length === 1 && this.ruleOf(id);
    this.#drop([...this.photosOf(id).map((p) => p.id), ...(rule ? [rule.id] : []), id]);
  }

  stopRepeat(id) { this.#drop([id]); }

  // MARK: Local removal (nothing is sent)

  forget(id) { for (const table of [this.members, this.expenses, this.photos, this.repeats]) table.delete(id); }

  forgetGroup(groupID) {
    for (const table of [this.members, this.expenses, this.photos, this.repeats]) {
      for (const item of [...table.values()]) if (item.groupID === groupID) table.delete(item.id);
    }
    this.groups.delete(groupID);
    this.loaded.delete(groupID);
    if (this.lastGroupID === groupID) this.lastGroupID = null;
  }

  // MARK: Helpers

  #edit(table, id, fields) {
    const old = table.get(id);
    if (!old || Object.keys(fields).every((key) => old[key] === fields[key])) return;
    table.set(id, { ...old, ...fields, editedAt: stamp(old.editedAt) });
    this.#push(id);
  }

  #push(id) {
    this.outbox?.save(id);
    this.changed();
  }

  #drop(ids) {
    const groupID = this.find(ids.at(-1))?.groupID;
    ids.forEach((id) => this.forget(id));
    this.outbox?.delete(ids, groupID);
    this.changed();
  }
}
