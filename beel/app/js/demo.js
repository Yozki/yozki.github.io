import { SplitDraft, dayAfter, dayOf } from "./core.js";
import { Store, newID } from "./store.js";
import { isSpanish } from "./text.js";

/** The same sample groups as the iPhone app's demo. Nothing is saved or sent. */
export function demoStore() {
  const say = (english, spanish) => (isSpanish() ? spanish : english);
  const store = new Store();
  store.myID = "me";
  store.myName = "Leo";

  function group(id, name, emoji, people) {
    store.groups.set(id, { id, isMine: true, zoneID: { zoneName: id }, name, emoji, currency: "$", madeAt: Date.now(), editedAt: 0 });
    store.loaded.add(id);
    return people.map(([person, userID]) => {
      const member = { id: `${id}.${person}`, groupID: id, name: person, userID, editedAt: 0 };
      store.members.set(member.id, member);
      return member;
    });
  }
  function add(title, amount, payer, people, daysAgo) {
    const id = newID();
    const date = Date.now() - 86_400_000 * daysAgo;
    const { shares } = new SplitDraft({ total: amount, included: people.map((p) => p.id), seed: id });
    store.expenses.set(id, { id, groupID: payer.groupID, kind: "expense", title, amount, date, payerID: payer.id, mode: "even", typed: {}, shares,
      authorID: payer.userID ?? "me", madeAt: date, editedAt: date });
  }

  const b = group("demo-beach", "Mazatlán", "🏖️", [["Leo", "me"], ["Ana", "ana"], ["Luis", "luis"], ["Sofía", null]]);
  add("Hotel", 840_000, b[0], b, 6);
  add(say("Seafood", "Mariscos"), 186_000, b[1], b, 5);
  add(say("Gas", "Gasolina"), 95_000, b[2], [b[0], b[2]], 4);
  add(say("Coffee", "Café"), 24_500, b[0], [b[0], b[1]], 3);
  add("Tacos", 64_000, b[0], b, 3);
  add("Taxi", 18_000, b[1], [b[0], b[1]], 3);
  add(say("Ice cream", "Helados"), 22_000, b[2], b, 2);
  add("Kayak", 120_000, b[0], b, 2);
  add(say("Breakfast", "Desayuno"), 71_600, b[1], b, 2);
  add(say("Groceries", "Súper"), 53_280, b[0], b, 1);
  add(say("Pharmacy", "Farmacia"), 19_000, b[2], [b[0], b[2]], 1);
  const h = group("demo-home", say("Home", "Casa"), "🏠", [["Leo", "me"], ["Ana", "ana"]]);
  add(say("Groceries", "Súper"), 213_455, h[1], h, 2);
  add("Internet", 69_900, h[1], h, 9);
  const internet = [...store.expenses.values()].at(-1);
  const start = dayOf(internet.date);
  store.repeats.set(`${internet.id}.repeat`, { id: `${internet.id}.repeat`, groupID: "demo-home", every: "P1M", start, next: dayAfter(start, "P1M", dayOf(Date.now())), editedAt: 0 });
  const a = group("demo-austin", "Austin", "🎸", [["Leo", "me"], ["Diego", "diego"]]);
  add(say("Concert", "Concierto"), 18_000, a[1], a, 12);
  return store;
}
