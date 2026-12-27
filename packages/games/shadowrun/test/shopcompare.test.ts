// What the panel says an item would change (shopcompare.ts), against what the game did when the item was
// bought by scripted button presses, then made-up memory for the cases a new game cannot reach. The figures
// come from the player's own ROM; skipped without it or without the saved positions.

import { test } from "node:test";
import assert from "node:assert/strict";
import { u16, u32 } from "../../shared/bytes.ts";
import { shadowrunRom, startAt, stateFile } from "../bot/run.ts";
import { Follower, WAY_IN } from "../bot/follow.ts";
import { currentScreen, fieldGuide } from "../fieldguide.ts";
import { freeStorage, implantBit, shopOffer, type Offer } from "../shopcompare.ts";
import { itemName, shopList } from "../shops.ts";

const rom = shadowrunRom();
const file = (name: string) => stateFile(name + ".state");
const need = (...names: string[]) => ({ skip: !rom ? "no Shadowrun ROM" : names.every(file) ? false : "no saved position" });
const at = (name: string) => new Follower(startAt(rom!, file(name)!));
const JOSHUA = 0x100;
const RICKY = 0x200;
const DECK = 0xfbbe;

const offer = (fw: Follower): Offer => {
  assert.equal(currentScreen(fw.ram), "shop");
  const o = fieldGuide(rom!, fw.ram).offer;
  assert.ok(o, "an item is under the cursor");
  return o;
};
const nuyen = (ram: Uint8Array) => u32(ram, 0xfbfe);
/** "Memory: 30 Mp > 40 Mp" by label. */
const says = (o: Offer, label: string) => {
  const r = o.rows.find((x) => x.label === label);
  return r && [r.now, r.after];
};
/** From a shop's menu into list `list`, at row `row`. */
function into(fw: Follower, list: number, row: number): Follower {
  for (let i = 0; i < list; i++) fw.tap("Right");
  fw.tap("A", 100);
  fw.tap("Down", 80);
  for (let i = 0; i < row; i++) fw.tap("Right");
  return fw;
}
/** Buys the item under the cursor; the offer must hold through the Yes or No box, and the price be what is taken. */
function buy(fw: Follower): Offer {
  const said = offer(fw);
  const before = nuyen(fw.ram);
  assert.equal(said.held, before);
  fw.tap("A", 100);
  assert.deepEqual(offer(fw), said, "the same comparison beside the question");
  fw.tap("Up");
  fw.tap("A", 160);
  assert.equal(before - nuyen(fw.ram), said.price, "the price asked is the price paid");
  return said;
}
const ares = (runner: boolean): Follower => {
  const fw = at("runner-hired");
  assert.equal(fw.walk(WAY_IN + 11), "in");
  fw.wait(60);
  fw.tap("A");
  if (runner) fw.tap("C", 150);
  return fw;
};
const bag = (ram: Uint8Array, who: number) => [...ram.subarray(who + 0x66, who + 0x6e)];

test("a gun bought at Ares: into the first free place, bare, the old one still in hand", need("runner-hired"), () => {
  const fw = into(ares(false), 0, 1);
  const hand = [...fw.ram.subarray(JOSHUA + 0x56, JOSHUA + 0x58)];
  const free = bag(fw.ram, JOSHUA).indexOf(0);
  const said = buy(fw);
  assert.equal(said.buyer, "Joshua");
  assert.equal(said.price, 300);
  assert.equal(bag(fw.ram, JOSHUA)[free], 3);
  assert.equal(said.name, itemName(rom!, 2));
  assert.equal(fw.ram[JOSHUA + 0x6e + free], 0);
  assert.deepEqual([...fw.ram.subarray(JOSHUA + 0x56, JOSHUA + 0x58)], hand);
  assert.equal(says(said, "Rounds a clip")![1], String(rom![0xd4540 + 2 * 48 + 0x24]));
  assert.match(said.why, /4 of 8 places free.*stays in hand/);
});

test("C hands the counter to a hired runner: the comparison and the goods are the runner's", need("runner-hired"), () => {
  const gun = into(ares(true), 0, 1);
  const said = buy(gun);
  assert.equal(said.buyer, "Ricky");
  assert.equal(says(said, "Rounds a clip")![0], "6");
  assert.equal(said.answer, "Hits harder, more rounds");
  assert.ok(bag(gun.ram, RICKY).includes(3));
  assert.ok(!bag(gun.ram, JOSHUA).includes(3));
  const kit = into(ares(true), 2, 1);
  const medkit = buy(kit);
  assert.deepEqual(says(medkit, "Uses carried"), ["0", "6"]);
  const place = bag(kit.ram, RICKY).indexOf(16);
  assert.equal(kit.ram[RICKY + 0x6e + place], 6);
  assert.deepEqual(says(medkit, "Bag places free"), ["2", "1"]);
  assert.equal(bag(kit.ram, RICKY).filter((x) => !x).length, 1);
});

test("a clip, armour and a silencer at Weapons World", need("shop-guns"), () => {
  const clip = into(at("shop-guns"), 2, 0);
  const one = buy(clip);
  assert.deepEqual(says(one, "Spare clips"), ["10", String(clip.ram[JOSHUA + 0x4f])]);
  const armour = into(at("shop-guns"), 1, 1);
  const worn = armour.ram[JOSHUA + 0x76];
  const said = buy(armour);
  assert.deepEqual(said.heads, ["Worn: Armor Vest", "New: Armor Clothing"]);
  assert.equal(said.answer, "Better against blades, worse against guns");
  assert.equal(armour.ram[JOSHUA + 0x76], worn, "bought armour is not put on");
  assert.ok(bag(armour.ram, JOSHUA).includes(45));
  // The fittings' counter wants a gun chosen first (list 4), then its own list (3).
  const fit = into(at("shop-guns"), 4, 0);
  fit.tap("A", 100);
  fit.tap("Up", 80);
  fit.tap("Left");
  fit.tap("A", 100);
  fit.tap("Down", 80);
  fit.tap("Right");
  const silencer = buy(fit);
  assert.equal(silencer.item, "");
  assert.equal(silencer.answer, "Shots indoors raise no alarm");
  assert.equal(fit.ram[JOSHUA + 0x6e] & 2, 2);
  // From now on another gun is told apart by what it lacks.
  fit.tap("Up", 80);
  for (let i = 0; i < 6; i++) fit.tap("Left");
  assert.match(offer(into(fit, 0, 3)).why, /It comes without the Model 101T's silencer\.$/);
});

test("implants: Essence, Magic and nuyen after the operation are the ones forecast", need("shop-clinic", "shop-clinic-shaman"), () => {
  for (const name of ["shop-clinic", "shop-clinic-shaman"]) {
    const fw = at(name);
    fw.wait(4);
    const caster = fw.ram[JOSHUA + 0x9b] < 2;
    const said = buy(fw);
    const essence = `${fw.ram[JOSHUA + 0x7e]}.${fw.ram[JOSHUA + 0x8e]}`;
    assert.equal(says(said, "Essence")![1], essence);
    assert.deepEqual(says(said, "Magic"), caster ? ["6", String(fw.ram[JOSHUA + 0x7f])] : undefined);
    assert.equal(said.answer, caster ? "Costs 1 point of Magic" : "Costs 0.2 Essence");
    assert.equal(said.tone, caster ? "bad" : "plain");
    assert.equal(u16(fw.ram, JOSHUA + 0x90) & 1, 1);
    const again = offer(fw);
    assert.equal(again.answer, "Already fitted");
  }
});

test("a hired caster loses Magic to an implant as the player's own does", need("shop-clinic-runner"), () => {
  const fw = at("shop-clinic-runner");
  fw.wait(4);
  const own = [...fw.ram.subarray(JOSHUA + 0x7e, JOSHUA + 0x92)];
  const said = buy(fw);
  assert.equal(said.buyer, "Ricky");
  assert.equal(said.answer, "Costs 1 point of Magic");
  assert.deepEqual(says(said, "Magic"), ["6", String(fw.ram[RICKY + 0x7f])]);
  assert.equal(says(said, "Essence")![1], `${fw.ram[RICKY + 0x7e]}.${fw.ram[RICKY + 0x8e]}`);
  assert.deepEqual([...fw.ram.subarray(JOSHUA + 0x7e, JOSHUA + 0x92)], own);
});

test("a spell for the shaman and one for the hired caster, each into their own list", need("shop-magic"), () => {
  /** What a character knows, spell by spell, from the list the record points at. */
  const knows = (ram: Uint8Array, who: number) => {
    const list = 0xf9fa + u16(ram, who + 0xa0) * 0x22;
    const all = new Map<number, number>();
    for (let i = 0; i <= u16(ram, list); i++) all.set(ram[list + 2 + 2 * i], ram[list + 3 + 2 * i]);
    return all;
  };
  for (const who of [JOSHUA, RICKY]) {
    const fw = at("shop-magic");
    if (who === RICKY) fw.tap("C", 150);
    into(fw, 0, 1);
    const said = offer(fw);
    assert.equal(said.buyer, who === RICKY ? "Ricky" : "Joshua");
    assert.equal(said.answer, "A new spell");
    const [before, others] = [knows(fw.ram, who), knows(fw.ram, who === RICKY ? JOSHUA : RICKY)];
    const spell = rom![0x1aaf40 + 2 * 32 + 4];
    assert.ok(!before.has(spell));
    const money = nuyen(fw.ram);
    // The talismonger asks nothing: A learns the spell at once.
    fw.tap("A", 160);
    assert.equal(money - nuyen(fw.ram), said.price);
    assert.equal(knows(fw.ram, who).get(spell), 1);
    assert.deepEqual(knows(fw.ram, who === RICKY ? JOSHUA : RICKY), others);
    into(fw, 0, 1);
    assert.deepEqual(says(offer(fw), "Level"), ["1", "2"]);
  }
  // A focus is for one spell: a known one is worth saying nothing against, an unknown one is.
  const foci = into(at("shop-magic"), 2, 1);
  assert.equal(offer(foci).answer, "For a spell not known yet");
});

test("a program, memory and storage for the deck", need("shop-decks"), () => {
  const slow = into(at("shop-decks"), 0, 1);
  const said = buy(slow);
  assert.equal(said.buyer, "");
  assert.equal(slow.ram[DECK + 15], 1);
  assert.equal(says(said, "Storage left")![1], freeStorage(rom!, slow.ram) + " Mp");
  const attack = offer(into(at("shop-decks"), 0, 0));
  assert.equal(attack.answer, "Too big to load in this deck");
  assert.deepEqual([attack.price, attack.held], [3840, 504]);
  for (const [row, label, field] of [
    [0, "Memory", 2],
    [1, "Storage", 4],
  ] as const) {
    const fw = into(at("shop-decks"), 4, row);
    const upgrade = buy(fw);
    assert.equal(says(upgrade, label)![1], u16(fw.ram, DECK + field) + " Mp");
  }
  const deck = offer(into(at("shop-decks"), 3, 0));
  assert.equal(deck.name, "Cyber Shack PCD-500");
  assert.equal(deck.answer, "More memory, loads twice as fast");
});

test("no frame pairs an item with another item's price", need("shop-guns", "shop-clinic", "shop-decks"), () => {
  for (const [name, list, rows] of [
    ["shop-guns", 0, 6],
    ["shop-guns", 2, 4],
    ["shop-decks", 0, 2],
    ["shop-decks", 3, 3],
    ["shop-clinic", -1, 8],
  ] as const) {
    const fw = at(name);
    fw.wait(4);
    if (list >= 0) into(fw, list, 0);
    const prices = new Map<string, number | null>();
    for (const key of [...Array(rows - 1).fill("Right"), ...Array(rows - 1).fill("Left")])
      for (let f = 0; f < 24; f++) {
        fw.frame(f < 4 ? [key] : []);
        const { offer: o, drawing, counter } = fieldGuide(rom!, fw.ram);
        assert.ok(counter, "the counter stays while it draws");
        if (drawing) {
          assert.equal(o, null);
          continue;
        }
        assert.ok(o, `${name}: an item on every settled frame`);
        if (!prices.has(o.name)) prices.set(o.name, o.price);
        assert.equal(o.price, prices.get(o.name), `${name}: ${o.name}`);
      }
    assert.equal(prices.size, rows, `${name} list ${list}`);
  }
});

// ---- From here on the memory is made up: a real position with fields written by hand, to test the code only.
interface Case {
  shop?: number;
  kind?: number;
  list?: number;
  row?: number;
  set?: [at: number, ...bytes: number[]][];
}
const made = (name: string, c: Case): Offer | null => {
  const ram = new Uint8Array(startAt(rom!, file(name)!).ram);
  ram[0xf0d1] = 1;
  for (const [field, value] of [
    [0xf0b6, c.shop],
    [0xf0b7, c.kind],
    [0xf0b8, c.list],
    [0xf0d0, c.row],
  ] as const)
    if (value !== undefined) ram[field] = value;
  for (const [address, ...bytes] of c.set ?? []) ram.set(bytes, address);
  // The rating on offer, as the deck counter's own code writes it for the row it draws.
  if (ram[0xf0b7] === 2 && ram[0xf0b8] < 3) {
    const program = rom![0x1ab276 + (ram[0xf0b6] === 6 ? 0 : 0x30) + ram[0xf0b8] * 16 + ram[0xf0d0] * 2];
    if (program < 12) ram[0xf0d6] = ram[0xfbbe + 14 + program] + 1;
  } else if (ram[0xf0b7] === 2 && ram[0xf0b8] === 5) ram[0xf0d6] = ram[0xfbbe + 7 + ram[0xf0d0]] + 1;
  return shopOffer(rom!, ram);
};
const GUNS = 0xff;
const MAGIC = 0;
const CLINIC = 1;
const DECKS = 2;

/** Nuyen for anything, written by hand. */
const rich = (fw: Follower) => fw.ram.set([0, 13, 187, 160], 0xfbfe);
/** One of the cartridge's own routines on the memory as it is, up to one of the addresses in `ends`; the machine is put back after. */
function routine(fw: Follower, start: number, ends: number[], set: Record<number, number> = {}) {
  const { machine: m } = fw;
  const before = m.snapshot();
  const { cpu } = m;
  Object.assign(cpu.r, { 5: 10, 6: 0, 8: 0xff0100, 15: 0xfffe00, ...set });
  fw.ram.set([0, 0, 2, 0], 0xfe00);
  cpu.pc = start;
  for (let n = 0; !ends.includes(cpu.pc & 0xffffff); n++) {
    assert.ok(n < 9999, "the routine ends");
    cpu.step();
  }
  const out = { r: [...cpu.r].map((x) => x >>> 0), uses: [...fw.ram.subarray(JOSHUA + 0x6e, JOSHUA + 0x76)] };
  m.restore(before);
  return out;
}
const RETURNED = [0x200];
/** Joshua's bag and what each place holds, by hand: [place, item, uses or rating]. */
const pack = (fw: Follower, ...things: [number, number, number][]) => {
  fw.ram.fill(0, JOSHUA + 0x66, JOSHUA + 0x76);
  for (const [place, id, uses] of things) {
    fw.ram[JOSHUA + 0x66 + place] = id;
    fw.ram[JOSHUA + 0x6e + place] = uses;
  }
};

test("made up: a second talisman or spell lock does nothing behind the first, as the game's own code finds", need("shop-magic"), () => {
  const boxes = (fw: Follower) => routine(fw, 0x55e62, RETURNED).r[5];
  const pool = (fw: Follower) => routine(fw, 0x55ed6, RETURNED).r[1];
  for (const [id, row, old, bought, measure] of [
    [39, 1, 2, 4, boxes],
    [40, 3, 1, 4, pool],
  ] as const) {
    const fw = at("shop-magic");
    rich(fw);
    pack(fw, [0, 2, 0], [2, id, old]);
    fw.ram[JOSHUA + 0x67] = 44;
    into(fw, 1, row);
    const before = measure(fw);
    const said = buy(fw);
    assert.equal(fw.ram[JOSHUA + 0x6e + 3], bought);
    assert.equal(measure(fw), before, "no difference to the game");
    assert.equal(said.answer, "Does nothing until the old one is gone");
    assert.equal(said.tone, "bad");
    assert.deepEqual(says(said, "Rating in use"), [String(old), String(old)]);
    assert.match(said.name, /, rating 4$/);
    fw.ram[JOSHUA + 0x68] = 0;
    assert.notEqual(measure(fw), before, "and it works once the old one is gone");
    // A free place before the old one: the new one is found first.
    pack(fw, [0, 2, 0], [1, 44, 0], [3, id, old]);
    // The menu stands on the list the purchase was made in.
    assert.equal(offer(into(fw, 0, row)).answer, `A higher rating: ${bought}, not ${old}`);
  }
});

test("made up: only the last passkey in the bag is tried at a door, and the first one in the party", need("shop-guns"), () => {
  const opens = (fw: Follower) =>
    [1, 2, 3].filter((door) => {
      fw.ram[0xe16e] = door;
      return routine(fw, 0x21628, RETURNED).r[8] === 0x11cd22;
    }).length;
  for (const [place, old, answer, after] of [
    [2, 1, "A higher rating: 2, not 1", 2],
    [7, 1, "Does nothing until the old one is gone", 1],
    [2, 3, "Weaker, and used instead of the old one", 2],
    [7, 3, "No better than the one carried", 3],
  ] as const) {
    const fw = at("shop-guns");
    rich(fw);
    fw.ram[0xf0b6] = 2;
    pack(fw, [0, 2, 0], [1, 44, 0], [place, 20, old]);
    into(fw, 2, 1);
    assert.equal(opens(fw), old);
    const said = buy(fw);
    assert.equal(said.answer, answer);
    assert.deepEqual(says(said, "Rating in use"), [String(old), String(after)]);
    assert.equal(opens(fw), after);
  }
  const ricky = at("runner-hired").ram;
  ricky.set([0, 0xff, 2, 0], 0xfc04);
  ricky.set([2, GUNS, 2], 0xf0b6);
  ricky.set([1, 1], 0xf0d0);
  ricky[JOSHUA + 0x66 + 7] = 20;
  ricky[JOSHUA + 0x6e + 7] = 1;
  assert.equal(shopOffer(rom!, ricky)!.answer, "Doors only try Joshua's passkey");
});

test("made up: the game does not look for a focus or a fetish in the bag's last place", need("shop-magic"), () => {
  const guns = Array.from({ length: 7 }, (_, i): [number, number, number] => [i, 2, 0]);
  const force = (fw: Follower) => routine(fw, 0x104f6, [0x1050e], { 5: 35 }).r[6];
  const fw = at("shop-magic");
  rich(fw);
  pack(fw, ...guns);
  // Rockskin's focus, a spell the shaman knows.
  const said = buy(into(fw, 2, 4));
  assert.equal(fw.ram[JOSHUA + 0x66 + 7], 35);
  assert.equal(force(fw), 0);
  assert.equal(said.answer, "Does nothing in the bag's last place");
  assert.equal(said.tone, "bad");
  pack(fw, ...guns.slice(1), [0, 35, 2]);
  assert.equal(force(fw), 2);
  // A fetish pays for a spell's strain, two uses here, from any place but the last.
  const fetish = at("shop-magic");
  rich(fetish);
  pack(fetish, ...guns);
  assert.equal(buy(into(fetish, 1, 0)).answer, "Does nothing in the bag's last place");
  const strain = () => routine(fetish, 0x1042c, [0x10460, 0x10466, 0x1047c], { 1: 2 }).uses;
  assert.equal(strain()[7], 10);
  pack(fetish, [6, 19, 10]);
  assert.equal(strain()[6], 8);
});

test("made up: the shop's limit on a deck is where it stops selling, not where the deck stops", need("shop-decks"), () => {
  const fw = at("shop-decks");
  rich(fw);
  fw.ram.set([0, 225], DECK + 4);
  const said = buy(into(fw, 4, 1));
  assert.deepEqual(says(said, "Storage"), ["225 Mp", "250 Mp"]);
  assert.equal(u16(fw.ram, DECK + 4), 250);
  assert.equal(said.why, "With an MPCP of 3, the shop sells no more once the deck has 240 Mp.");
  into(fw, 0, 1); // the menu stands on the upgrades still
  const money = nuyen(fw.ram);
  assert.equal(offer(fw).answer, "The shop sells this deck no more");
  assert.equal(offer(fw).why, said.why);
  fw.tap("A", 160);
  assert.equal(nuyen(fw.ram), money);
});

test("made up: the Crime Mall's HK227-S comes fitted, and no other gun on sale does", need("shop-guns"), () => {
  const fw = at("shop-guns");
  rich(fw);
  fw.ram[0xf0b6] = 2;
  const free = bag(fw.ram, JOSHUA).indexOf(0);
  const said = buy(into(fw, 0, 0));
  assert.equal(said.item, "HK227-S (smg)");
  assert.equal(fw.ram[JOSHUA + 0x6e + free], 0x18);
  assert.deepEqual(says(said, "Fitted"), ["nothing", "Laser Sight, Gas Vent II"]);
  assert.equal(said.rows.find((r) => r.label === "Fitted")!.tone, "plain", "nothing said of its worth");
  const fitted = [0, 1, 2].flatMap((shop) =>
    Array.from({ length: 8 }, (_, row) => made("shop-guns", { shop, kind: GUNS, list: 0, row }))
      .filter((o) => o?.rows.some((r) => r.label === "Fitted"))
      .map((o) => `${shop} ${o!.item}`),
  );
  assert.deepEqual(fitted, ["2 HK227-S (smg)"]);
  // The old gun's own fittings stand beside them.
  const silenced = made("shop-guns", { shop: 2, kind: GUNS, list: 0, row: 0, set: [[JOSHUA + 0x6e, 2]] })!;
  assert.equal(says(silenced, "Fitted")![0], "Silencer");
});

test("made up: a spell at the caster's Magic, where A still takes the last price and adds a level", need("shop-magic"), () => {
  const learn = (magic: number, row: number, level = 0, held = 900000) => {
    const fw = at("shop-magic");
    fw.ram[JOSHUA + 0x7f] = magic;
    const list = 0xf9fa + u16(fw.ram, JOSHUA + 0xa0) * 0x22;
    if (level) fw.ram[list + 3] = level;
    into(fw, 0, 1);
    if (!row) fw.tap("Left");
    fw.ram.set([0, held >> 16, (held >> 8) & 255, held & 255], 0xfbfe);
    const [said, first] = [offer(fw), fw.ram[list + 3]];
    fw.tap("A", 160);
    return { said, paid: held - nuyen(fw.ram), raised: fw.ram[list + 3] - first };
  };
  const trap = learn(3, 0);
  assert.deepEqual([trap.paid, trap.raised], [969, 1]);
  assert.equal(trap.said.price, null, "the shop shows no price");
  assert.equal(trap.said.answer, "No price shown, but A takes ¥969");
  assert.equal(trap.said.why, "The shop asks nothing first: it takes the last price it showed and adds a level.");
  assert.equal(trap.said.tone, "bad");
  // Too little nuyen for that price, or level 6: A does nothing.
  const poor = learn(3, 0, 0, 500);
  assert.deepEqual([poor.paid, poor.raised, poor.said.answer], [0, 0, "As high as it goes for now"]);
  const top = learn(6, 0, 6);
  assert.deepEqual([top.paid, top.raised, top.said.answer], [0, 0, "At the highest level, 6"]);
  // A spell not known yet is sold whatever the caster's Magic.
  const none = learn(0, 1);
  assert.equal(none.said.answer, "A new spell");
  assert.equal(none.paid, none.said.price);
});

test("made up: what the gun shops refuse, and a buyer or a row that is not sure", need("shop-guns"), () => {
  const guns = (c: Case) => made("shop-guns", { shop: 0, kind: GUNS, ...c });
  const full: Case["set"] = [[JOSHUA + 0x66, 2, 44, 14, 16, 16, 16, 16, 16]];
  assert.equal(guns({ list: 0, row: 1, set: full })!.answer, "The bag is full");
  assert.equal(guns({ list: 2, row: 1, set: full })!.answer, "The bag is full");
  assert.equal(guns({ list: 1, row: 1, set: full })!.tone, "bad");
  // Clips take no place, and stop at 20.
  assert.equal(guns({ list: 2, row: 0, set: full })!.answer, "One more clip");
  assert.equal(guns({ list: 2, row: 0, set: [[JOSHUA + 0x4f, 20]] })!.answer, "No room for another clip");
  // No gun at all, and one in the bag while a spell is readied.
  assert.equal(
    guns({
      list: 0,
      row: 1,
      set: [
        [JOSHUA + 0x56, 0x7f, 0],
        [JOSHUA + 0x66, 0],
      ],
    })!.answer,
    "The first gun in the bag",
  );
  assert.equal(guns({ list: 0, row: 1, set: [[JOSHUA + 0x56, 0x80, 3]] })!.heads[0], "In the bag: Model 101T");
  // The skill a gun uses is its own only when that is the better.
  assert.deepEqual(says(guns({ list: 0, row: 1, set: [[JOSHUA + 0x82, 6]] })!, "Skill used"), ["Pistols 6", "Pistols 6"]);
  assert.deepEqual(says(guns({ list: 0, row: 4, set: [[JOSHUA + 0x82, 6]] })!, "Skill used"), ["Pistols 6", "Firearms 4"]);
  assert.equal(guns({ list: 0, row: 6 }), null, "past the last gun");
  assert.equal(guns({ list: 4, row: 0 }), null, "choosing a gun");
  assert.equal(guns({ list: 5, row: 0 }), null, "selling");
  for (const pointer of [0, 0xff0400, 0xff0180]) {
    const bytes = [pointer >>> 24, (pointer >> 16) & 255, (pointer >> 8) & 255, pointer & 255] as const;
    assert.equal(guns({ list: 0, row: 1, set: [[0xfc04, ...bytes]] }), null, "no buyer");
  }
  const passkey = (held: number[]) =>
    guns({ shop: 2, list: 2, row: 1, set: [[JOSHUA + 0x66, 2, 44, held[0] ?? 0, 0, 0, 0, 0, 0, 0, 0, held[1] ?? 0]] })!;
  assert.equal(passkey([20, 3]).answer, "Weaker, and used instead of the old one");
  assert.equal(passkey([20, 2]).answer, "No better than the one carried");
  assert.equal(passkey([20, 1]).answer, "A higher rating: 2, not 1");
  assert.equal(passkey([]).answer, "The first one for Joshua");
});

test("made up: fittings the shop will not sell, and a laser sight a smartgun takes off", need("shop-guns"), () => {
  const fit = (row: number, id: number, fitted: number) =>
    made("shop-guns", {
      shop: 0,
      kind: GUNS,
      list: 3,
      row,
      set: [
        [0xf0c2, 0],
        [JOSHUA + 0x66, id],
        [JOSHUA + 0x6e, fitted],
      ],
    })!;
  assert.equal(fit(1, 5, 0).tone, "good");
  assert.equal(fit(1, 5, 2).answer, "The Warhawk has one already");
  assert.equal(fit(2, 5, 0).answer, "Not for pistols");
  assert.equal(fit(1, 8, 0).answer, "SMGs take the suppressor");
  assert.equal(fit(3, 5, 1).answer, "Not with a smartgun system");
  const smart = fit(0, 5, 8);
  assert.equal(smart.answer, "Takes the laser sight's place");
  assert.deepEqual(says(smart, "Laser Sight"), ["fitted", "taken off"]);
});

test("made up: the clinic's steps, refusals and the last of the Essence", need("shop-clinic", "shop-clinic-shaman"), () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((r) => implantBit(0, r)),
    [0, 1, 2, 3, 4],
  );
  assert.equal(implantBit(8, 2), -1);
  assert.equal(implantBit(4, 3), 3);
  assert.deepEqual(
    [0, 0x20, 0x40, 0x80, 0x100].map((w) => implantBit(w, 5)),
    [5, 6, 7, 8, -1],
  );
  assert.deepEqual(
    [0, 0x200, 0x400, 0x800].map((w) => implantBit(w, 6)),
    [9, 10, 11, -1],
  );
  assert.deepEqual(
    [0, 0x1000, 0x2000, 0x4000].map((w) => implantBit(w, 7)),
    [12, 13, 14, -1],
  );
  const samurai = (row: number, implants: number, essence = [5, 9]) =>
    made("shop-clinic", {
      kind: CLINIC,
      row,
      set: [
        [JOSHUA + 0x90, implants >> 8, implants & 255],
        [JOSHUA + 0x7e, essence[0]],
        [JOSHUA + 0x8e, essence[1]],
      ],
    })!;
  assert.equal(samurai(2, 8).answer, "Spurs are fitted already");
  assert.deepEqual(says(samurai(3, 4), "Essence"), ["5.9", "5.8"], "spurs over razors cost a tenth less");
  assert.deepEqual(says(samurai(3, 0), "Essence"), ["5.9", "5.7"]);
  assert.equal(samurai(5, 0x100).answer, "Already at the last step, 4 of 4");
  assert.deepEqual(says(samurai(6, 0x200), "Step"), ["1", "2 of 3"]);
  assert.equal(samurai(7, 0, [2, 0]).answer, "Not enough Essence");
  assert.equal(samurai(7, 0, [2, 1]).tone, "plain");
  // A caster between two whole points loses none.
  const shaman = made("shop-clinic-shaman", {
    kind: CLINIC,
    row: 0,
    set: [
      [JOSHUA + 0x7e, 5, 5],
      [JOSHUA + 0x8e, 9],
    ],
  })!;
  assert.equal(shaman.answer, "Costs 0.2 Essence, no Magic");
  assert.deepEqual(says(shaman, "Magic"), ["5", "5"]);
});

test("made up: decks and programs at their limits", need("shop-decks"), () => {
  const deck = (list: number, row: number, set: Case["set"] = [], shop = 6) => made("shop-decks", { shop, kind: DECKS, list, row, set })!;
  assert.equal(deck(3, 0, [[DECK + 13, 0]]).answer, "This is the deck in use");
  assert.equal(deck(3, 0, [[DECK + 13, 2]]).answer, "Not a step up");
  assert.equal(deck(3, 0, [[DECK + 13, 2]]).price, null);
  // Load speed and Response bought for the old deck go with it; greater memory and storage stay.
  const lost = deck(3, 0, [[DECK + 2, 0, 80, 0, 200, 30, 2]]);
  assert.equal(lost.answer, "Better deck, but upgrades are lost");
  assert.deepEqual(says(lost, "Load speed"), ["30 Mp", "20 Mp"]);
  assert.equal(says(lost, "Memory"), undefined);
  assert.equal(deck(3, 0, [[DECK + 6, 30]]).answer, "Better deck, slower to load");
  assert.equal(deck(0, 0, [[DECK + 4, 0, 50]]).answer, "No room left in this deck");
  assert.equal(
    deck(0, 0, [
      [DECK + 14, 8],
      [DECK + 4, 3, 232],
    ]).answer,
    "Already at the highest rating",
  );
  assert.equal(deck(0, 0, [[DECK + 2, 1, 0, 0, 200, 50]]).answer, "Stronger, and it still fits");
  assert.equal(deck(4, 0, [[DECK + 2, 0, 120]]).answer, "The shop sells this deck no more");
  assert.equal(deck(4, 3, [[DECK + 7, 3]]).price, null);
  assert.equal(deck(5, 1).answer, "As high as the MPCP allows");
  assert.equal(
    deck(5, 1, [
      [DECK, 6],
      [DECK + 13, 1],
    ]).answer,
    "Raises Bod by 1",
  );
  assert.equal(deck(5, 0).answer, "The MPCP needs no repair");
  assert.deepEqual(says(deck(5, 0, [[DECK, 2]]), "MPCP"), ["2", "3"]);
});

test("made up: magic is for casters, each with their own list, up to their Magic", need("shop-clinic", "runner-hired"), () => {
  const shop = { shop: 5, kind: MAGIC, list: 0 };
  assert.equal(made("shop-clinic", { ...shop, row: 0 })!.answer, "Not for Joshua");
  assert.equal(made("shop-clinic", { ...shop, list: 1, row: 1 })!.tone, "bad");
  // Ricky, hired, buys: his record, his spells.
  const ricky = (c: Case) => made("runner-hired", { ...shop, ...c, set: [[0xfc04, 0, 0xff, 2, 0], ...(c.set ?? [])] })!;
  const known = ricky({ row: 5 });
  assert.equal(known.buyer, "Ricky");
  assert.equal(known.item, itemName(rom!, 50 + 11));
  const fresh = ricky({ row: 0 });
  assert.equal(fresh.answer, "A new spell");
  assert.deepEqual(says(fresh, "Level"), ["none", "1"]);
  const least = ricky({ row: 0, set: [[RICKY + 0x7f, 0]] });
  assert.equal(least.answer, "A new spell");
  // A focus for a spell nobody knows does nothing yet.
  assert.equal(ricky({ list: 2, row: 2 }).answer, "For a spell not known yet");
});

test(
  "every item of every shop has words that fit, and none promises what the cartridge does not settle",
  need("shop-clinic", "shop-clinic-shaman"),
  () => {
    const seen = new Set<string>();
    for (const name of ["shop-clinic", "shop-clinic-shaman"])
      for (let shop = 0; shop < 12; shop++)
        for (const kind of [GUNS, MAGIC, CLINIC, DECKS])
          for (let list = 0; list < 6; list++)
            for (let row = 0; row < 8; row++) {
              const sells =
                kind === GUNS ? shop < 3 : kind === MAGIC ? shop > 2 && shop < 6 : kind === DECKS ? shop === 2 || shop === 6 : shop > 6;
              if (!sells) continue;
              const o = made(name, { shop, kind, list, row });
              if (!o) continue;
              if (o.item) seen.add(`${shop} ${o.item}`);
              const text = JSON.stringify([o.name, o.heads, o.rows, o.answer, o.why]);
              assert.doesNotMatch(text, /undefined|NaN|null|chance|accura|to hit\b/i, o.name);
              assert.ok(o.name && o.answer.length <= 44 && o.why.length <= 130, `${o.name}: ${o.answer} / ${o.why}`);
              assert.ok(o.rows.length <= 6);
            }
    // Everything the catalogue lists was met under a cursor, by the catalogue's own name.
    for (const s of shopList(rom!))
      for (const x of s.sections) for (const i of x.items) assert.ok(seen.has(`${s.n} ${i.name}`), `${s.name}: ${i.name}`);
  },
);
