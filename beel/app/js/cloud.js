// Talks to the same iCloud database as the iPhone app, through Apple's CloudKit JS. The web version of Beel/Data/Sync.swift.
//
// A group is one record zone. Groups I created are in my private database, groups I joined in my shared one.

const SHARE = "cloudkit.zoneshare";
const text = (value) => ({ value: value ?? "", type: "STRING" });
const time = (value) => ({ value, type: "TIMESTAMP" });

const write = {
  Group: (g) => ({ name: text(g.name), emoji: text(g.emoji), currency: text(g.currency), madeAt: time(g.madeAt), editedAt: time(g.editedAt),
    ...(g.simplify === undefined ? {} : { simplify: { value: g.simplify ? 1 : 0, type: "INT64" } }) }),
  Member: (m) => ({ name: text(m.name), ...(m.userID ? { userID: text(m.userID) } : {}), editedAt: time(m.editedAt) }),
  Expense: (e) => ({
    kind: text(e.kind), title: text(e.title), amount: { value: e.amount, type: "INT64" }, date: time(e.date), payerID: text(e.payerID),
    mode: text(e.mode), typed: text(JSON.stringify(e.typed)), shares: text(JSON.stringify(e.shares)), authorID: text(e.authorID),
    madeAt: time(e.madeAt), editedAt: time(e.editedAt),
  }),
  Repeat: (r) => ({ every: text(r.every), start: text(r.start), next: text(r.next), editedAt: time(r.editedAt) }),
};

function amounts(json) {
  try {
    const entries = Object.entries(JSON.parse(json ?? "{}"));
    return entries.every(([, value]) => Number.isInteger(value)) ? Object.fromEntries(entries) : {};
  } catch { return {}; }
}

const read = {
  Group: (f, base, zone) => ({ id: base.id, isMine: zone.isMine, zoneID: zone.zoneID, name: f.name ?? "", emoji: f.emoji ?? "", currency: f.currency || "$", madeAt: f.madeAt ?? Date.now(), editedAt: f.editedAt ?? 0,
    simplify: f.simplify === undefined ? undefined : f.simplify === 1 }),
  Member: (f, base) => ({ ...base, name: f.name ?? "", userID: f.userID || null, editedAt: f.editedAt ?? 0 }),
  Expense: (f, base) => ({
    ...base, kind: f.kind === "payment" ? "payment" : "expense", title: f.title ?? "", amount: f.amount ?? 0, date: f.date ?? Date.now(),
    payerID: f.payerID ?? "", mode: ["even", "percent"].includes(f.mode) ? f.mode : "amount", typed: amounts(f.typed), shares: amounts(f.shares),
    authorID: f.authorID ?? "", madeAt: f.madeAt ?? Date.now(), editedAt: f.editedAt ?? 0,
  }),
  Repeat: (f, base) => ({ ...base, every: f.every ?? "", start: f.start ?? "", next: f.next ?? "", editedAt: f.editedAt ?? 0 }),
  Photo: (f, base) => ({ ...base, expenseID: f.expenseID ?? "", madeAt: f.madeAt ?? 0, url: f.image?.downloadURL?.replace("${f}", "receipt.jpg") ?? null }),
};

/** The part of an invite link that names the share, from an iCloud link, a Beel link or the code by itself. */
export function shareCode(link) {
  return link.trim().match(/^(?:https:\/\/(?:www\.)?icloud\.com\/share\/|https:\/\/\S+#\/join\/)?([\w-]{16,})(?:[#?].*)?$/)?.[1] ?? null;
}

/** CloudKit JS reports some failures by rejecting and others inside a successful answer. */
async function ask(promise) {
  const answer = await promise;
  if (answer.hasErrors) {
    // In an all-or-nothing save, the others only say that something else went wrong.
    throw answer.errors.find((error) => error.ckErrorCode !== "ATOMIC_ERROR") ?? answer.errors[0];
  }
  return answer;
}

export class Cloud {
  /** null, "offline", "storageFull", "signedOut" or "refused" */
  problem = null;
  #store;
  #container;
  #tags = new Map(); // record name → iCloud's version tag, needed on every update
  #tokens = new Map(); // zone → how far its changes have been read
  #pending = new Map(); // record name → "save", or { delete: groupID }
  #newZones = new Set();
  #line = Promise.resolve();

  #patience; // pauses before each quiet retry, in milliseconds
  #failures = 0;
  #retry = null; // the next quiet retry, while one is coming

  constructor(store, container, patience = [2_000, 5_000, 10_000]) {
    this.#patience = patience;
    this.#store = store;
    this.#container = container;
    store.outbox = this;
  }

  get hasUnsent() { return this.#pending.size > 0; }

  #database(isMine) { return isMine ? this.#container.privateCloudDatabase : this.#container.sharedCloudDatabase; }

  /** One thing at a time, so an answer never overwrites something newer. */
  #inTurn(work) {
    const result = this.#line.then(work);
    this.#line = result.catch(() => {});
    return result;
  }

  #note(error) {
    const code = error?.ckErrorCode ?? error?.serverErrorCode;
    const problem = ["AUTHENTICATION_REQUIRED", "AUTHENTICATION_FAILED"].includes(code) ? "signedOut"
      : code === "QUOTA_EXCEEDED" ? "storageFull"
      : !code || ["NETWORK_ERROR", "THROTTLED", "TRY_AGAIN_LATER", "SERVICE_UNAVAILABLE"].includes(code) ? "offline" : "refused";
    console.error("iCloud:", code, error?.reason ?? error);
    if (problem !== "offline") this.problem = problem;
    else if (!this.#retry) {
      // Connections drop for a moment all the time, such as when a computer wakes up. Only a lasting failure is worth showing.
      const pause = this.#patience[this.#failures];
      if (pause === undefined) this.problem = problem;
      else {
        this.#failures += 1;
        this.#retry = new Promise((done) => setTimeout(done, pause)).then(() => {
          this.#retry = null;
          return this.refresh();
        });
      }
    }
  }

  #worked() {
    this.problem = null;
    this.#failures = 0;
  }

  // MARK: Fetching

  /** Sends what's waiting, then reads what's new. Resolves to whether it worked. */
  refresh() {
    return this.#inTurn(async () => {
      let isDone = false;
      try {
        await this.#send();
        await this.#fetch(true);
        await this.#fetch(false);
        await this.#addDue();
        this.#worked();
        isDone = true;
      } catch (error) { this.#note(error); }
      this.#store.changed();
      return isDone;
    });
  }

  /** Like `refresh`, but waits out the quiet retries: when this is false, there's a problem to show. */
  async load() {
    let isDone = await this.refresh();
    while (!isDone && !this.problem) isDone = await (this.#retry ?? this.refresh());
    return isDone;
  }

  async #fetch(isMine) {
    const database = this.#database(isMine);
    const { zones } = await ask(database.fetchAllRecordZones());
    const found = zones.map((zone) => zone.zoneID).filter((id) => id.zoneName !== "_defaultZone");
    const names = new Set(found.map((id) => id.zoneName));
    for (const group of [...this.#store.groups.values()]) {
      if (group.isMine === isMine && !names.has(group.id) && !this.#newZones.has(group.id)) this.#forgetGroup(group.id);
    }
    for (const zoneID of found) {
      for (let more = true; more;) {
        const syncToken = this.#tokens.get(zoneID.zoneName);
        const [changes] = (await ask(database.fetchRecordZoneChanges([{ zoneID, ...(syncToken ? { syncToken } : {}) }]))).zones;
        for (const record of changes.records) this.#receive(record, { zoneID, isMine });
        this.#tokens.set(zoneID.zoneName, changes.syncToken);
        more = changes.moreComing;
      }
      this.#store.loaded.add(zoneID.zoneName);
    }
  }

  // MARK: Repeating expenses

  /** Adds what repeating expenses owe by today. Only right after reading, so nothing is added from an old picture. */
  async #addDue() {
    // Every round either moves a rule on or reads what someone else did. The limit is for surprises.
    for (let round = 0; round < 20; round++) {
      let isDone = true;
      for (const rule of [...this.#store.repeats.values()]) {
        const group = this.#store.groups.get(rule.groupID);
        const isWaiting = [rule, ...this.#store.series(rule.id)].some(({ id }) => this.#pending.has(id));
        const due = group && this.#store.me(group.id) && !isWaiting && this.#store.due(rule);
        if (!due) continue;
        if (due.isOver) this.#store.stopRepeat(rule.id);
        else {
          isDone = false;
          if (!(await this.#commit(due, group))) await this.#fetch(group.isMine);
        }
      }
      if (isDone) return;
    }
  }

  /** All or nothing, and only if nobody changed the rule: two people opening Beel at once can't add the same rent twice. */
  async #commit({ expenses, rule }, group) {
    const records = [...expenses.map((e) => ({ recordName: e.id, recordType: "Expense", fields: write.Expense(e) })),
      { recordName: rule.id, recordType: "Repeat", fields: write.Repeat(rule), recordChangeTag: this.#tags.get(rule.id) }];
    try {
      const saved = await ask(this.#database(group.isMine).newRecordsBatch({ zoneID: group.zoneID, atomic: true }).createOrUpdate(records).commit());
      for (const record of saved.records) this.#tags.set(record.recordName, record.recordChangeTag);
    } catch (error) {
      // iCloud says "try again later" to the second of two saves at the same instant.
      if (["CONFLICT", "EXISTS", "NOT_FOUND", "TRY_AGAIN_LATER"].includes(error.ckErrorCode)) return false;
      throw error;
    }
    for (const e of expenses) this.#store.expenses.set(e.id, e);
    this.#store.repeats.set(rule.id, rule);
    return true;
  }

  #receive(record, zone) {
    const id = record.recordName;
    if (record.deleted) {
      this.#store.forget(id);
      this.#tags.delete(id);
      this.#pending.delete(id);
      return;
    }
    if (!read[record.recordType]) return;
    this.#tags.set(id, record.recordChangeTag);
    const waiting = this.#pending.get(id);
    const fields = Object.fromEntries(Object.entries(record.fields).map(([key, field]) => [key, field.value]));
    // Changed here and not sent yet: deleting beats editing, and the newest edit wins.
    if (waiting?.delete || (waiting && this.#store.find(id)?.item.editedAt > (fields.editedAt ?? 0))) return;
    this.#pending.delete(id);
    this.#store.table(record.recordType).set(id, read[record.recordType](fields, { id, groupID: zone.zoneID.zoneName }, zone));
  }

  #forgetGroup(id) {
    for (const [name, change] of [...this.#pending]) {
      if (change.delete === id || this.#store.find(name)?.groupID === id) this.#pending.delete(name);
    }
    this.#store.forgetGroup(id);
    this.#tokens.delete(id);
    this.#newZones.delete(id);
  }

  // MARK: Outbox

  createZone(id) { this.#newZones.add(id); }
  save(id) { this.#pending.set(id, "save"); this.#soon(); }
  delete(ids, groupID) { for (const id of ids) this.#pending.set(id, { delete: groupID }); this.#soon(); }

  #soon() {
    this.#inTurn(async () => {
      if (!this.#pending.size) return;
      const before = this.problem;
      try {
        await this.#send();
        this.#worked();
      } catch (error) { this.#note(error); }
      if (before !== this.problem) this.#store.changed();
    });
  }

  async #send() {
    for (const id of this.#newZones) {
      await ask(this.#database(true).saveRecordZones([id]));
      this.#newZones.delete(id);
    }
    for (const [id, change] of [...this.#pending]) {
      if (this.#pending.get(id) !== change) continue;
      const group = this.#store.groups.get(change.delete ?? this.#store.find(id)?.groupID);
      if (!group) this.#pending.delete(id);
      else if (change.delete) await this.#sendDelete(id, group);
      else await this.#sendSave(id, group);
    }
  }

  async #sendDelete(id, group) {
    try {
      if (this.#tags.has(id)) {
        await ask(this.#database(group.isMine).newRecordsBatch({ zoneID: group.zoneID }).forceDelete([{ recordName: id }]).commit());
      }
    } catch (error) {
      if (error.ckErrorCode !== "NOT_FOUND") throw error;
    }
    this.#pending.delete(id);
    this.#tags.delete(id);
  }

  async #sendSave(id, group, tries = 3) {
    const { type, item } = this.#store.find(id);
    const database = this.#database(group.isMine);
    const recordChangeTag = this.#tags.get(id);
    try {
      const { records } = await ask(database.saveRecords(
        [{ recordName: id, recordType: type, fields: write[type](item), ...(recordChangeTag ? { recordChangeTag } : {}) }], { zoneID: group.zoneID }));
      this.#tags.set(id, records[0].recordChangeTag);
      // Edited again while this was on its way: leave it waiting.
      if (this.#store.find(id)?.item === item) this.#pending.delete(id);
    } catch (error) {
      const code = error.ckErrorCode;
      if (code === "ZONE_NOT_FOUND") this.#forgetGroup(group.id);
      else if (code === "NOT_FOUND") {
        // Deleted by someone else while it was being edited here.
        this.#store.forget(id);
        this.#pending.delete(id);
        this.#store.changed();
      } else if (["CONFLICT", "EXISTS"].includes(code) && tries > 0) {
        const { records } = await ask(database.fetchRecords([id], { zoneID: group.zoneID }));
        this.#receive(records[0], group);
        this.#store.changed();
        if (this.#pending.has(id)) await this.#sendSave(id, group, tries - 1);
      } else throw error;
    }
  }

  // MARK: Sharing

  /** Joins the group behind an invite link, and reads it. */
  async accept(code) {
    await ask(this.#container.acceptShares([code]));
    if (!(await this.load())) throw new Error("Joined, but couldn't read the group");
  }

  /** The code for a group's invite link, making the link if there isn't one yet. */
  invite(groupID) {
    return this.#inTurn(async () => {
      const group = this.#store.groups.get(groupID);
      const database = this.#database(group.isMine);
      await this.#send();
      try {
        const { records: [share] } = await ask(database.fetchRecords([SHARE], { zoneID: group.zoneID }));
        if (share?.shortGUID) return share.shortGUID;
      } catch (error) {
        if (error.ckErrorCode !== "NOT_FOUND") throw error;
      }
      if (!group.isMine) throw new Error("Only the group's creator can make a link");
      const { records: [share] } = await ask(database.saveRecords(
        [{ recordName: SHARE, recordType: "cloudkit.share", publicPermission: "READ_WRITE", fields: { "cloudkit.title": text(`${group.emoji} ${group.name}`) } }],
        { zoneID: group.zoneID }));
      if (!share?.shortGUID) throw new Error("iCloud gave no link");
      return share.shortGUID;
    });
  }

  /** Deletes a group I created for everyone, or leaves one I joined. */
  leave(groupID) {
    return this.#inTurn(async () => {
      const group = this.#store.groups.get(groupID);
      if (group.isMine) await ask(this.#database(true).deleteRecordZones([group.id]));
      else await ask(this.#database(false).newRecordsBatch({ zoneID: group.zoneID }).forceDelete([{ recordName: SHARE }]).commit());
      this.#forgetGroup(groupID);
      this.#store.changed();
    });
  }
}
