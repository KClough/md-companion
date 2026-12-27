// SPDX-License-Identifier: GPL-3.0-only
//! The shop: everything on its shelf, what each thing does and what buying it changes. The figures are the game's own,
//! from work RAM and the cartridge; the words are ours.

use shared::comparetable::{CompareCell, CompareRow, CompareTable};
use shared::Bytes;

/// Weapons and familiars are numbered from here on; below it are the things of the item table.
pub const WEAPON: i32 = 0xc0;
pub const WEAPONS: i32 = 11;
/// The three places a weapon can be carried in, and the weapons' records ($12D04).
pub const HANDS: [i32; 3] = [0xef8c, 0xf01e, 0xf0b0];
const RECORD: i32 = 0xf552;
/// The item table, ten bytes each, and where the address of its names lies.
pub const ITEMS: i32 = 0xf8c2;
const NAMES: i32 = 0xf160;
/// The familiar, which is no weapon but is sold like a thing.
const FAMILIAR: i32 = 0x27;
/// What the energy bar holds.
pub const FULL: i32 = 24;
/// The place of the way out on the shelf.
const EXIT: i32 = 17;

#[derive(Clone)]
pub struct Weapon {
    pub id: i32,
    pub name: String,
    pub base: i32,
    pub power: i32,
}

#[derive(Clone)]
pub struct Kit {
    pub hands: [Option<Weapon>; 3],
    pub gold: i64,
    pub energy: i32,
    pub lives: i32,
    /// What it can take and what a hit of it takes; none without a familiar.
    pub familiar: Option<(i32, i32)>,
    pub shield: bool,
    pub bag: [i32; 4],
    /// The marked slot: a purchase never goes there ($861E).
    marked: i32,
    arc: &'static str,
    /// The firepower this level expects ($1274A).
    want: i32,
}

/// The cartridge these addresses were read from: its weapon and stock tables are where they should be.
pub fn known(rom: &[u8]) -> bool {
    rom.u32(0x12d04) == 0xffff_f552 && rom.u32(0x8d76) == 0x8da6
}

fn text(from: &[u8], at: i32) -> String {
    let rest = from.get(at.max(0) as usize..).unwrap_or_default();
    let name: String = rest.iter().take(40).take_while(|&&c| c != 0).map(|&c| c as char).collect();
    name.trim().to_string()
}

fn record(id: i32) -> i32 {
    RECORD + 0x50 * id
}

pub fn name(rom: &[u8], ram: &[u8], id: i32) -> String {
    if id >= WEAPON {
        return if id < WEAPON + WEAPONS { text(ram, record(id - WEAPON) + 0x20) } else { String::new() };
    }
    let names = ram.u32(NAMES) as i32;
    if id < 0 || names <= 0 || names as usize >= rom.len() {
        return String::new();
    }
    text(rom, names + ram.s16(ITEMS + id * 10 + 8))
}

pub fn price(ram: &[u8], id: i32) -> i32 {
    if id >= WEAPON {
        ram.u16(record(id - WEAPON) + 0x4a)
    } else {
        ram.u16(ITEMS + id * 10 + 6)
    }
}

fn weapon(ram: &[u8], id: i32) -> Option<Weapon> {
    let at = record(id);
    (id < WEAPONS).then(|| Weapon { id, name: text(ram, at + 0x20), base: ram.u16(at + 6), power: ram.u16(at + 8) })
}

pub fn kit(ram: &[u8]) -> Kit {
    let life = ram.s16(0xf156);
    Kit {
        hands: HANDS.map(|at| weapon(ram, ram.u16(at))),
        gold: i64::from(ram.u32(0xf296)),
        energy: ram.s16(0xef3e).max(0),
        lives: ram.u16(0xf1cc),
        familiar: (life >= 0).then(|| (life, ram.u16(0xf158))),
        shield: ram.u16(0xef5a) != 0,
        bag: [0, 2, 4, 6].map(|i| ram.s16(0xf22e + i)),
        marked: ram.u16(0xf236),
        arc: match ram.s16(0xf53c) {
            -1 => "close",
            -10 => "wide",
            _ => "normal",
        },
        want: ram.u16(0xf362),
    }
}

/// What the game counts as firepower ($12CC6).
fn firepower(k: &Kit) -> i32 {
    let of = |w: &Weapon| {
        let more = w.power - w.base;
        w.base * (1 + more.clamp(0, 2)) + (more - 2).max(0)
    };
    k.hands.iter().flatten().map(of).sum()
}

/// Every hit takes this much more while the weapons are weaker than the level expects ($132A6).
fn help(k: &Kit) -> i32 {
    ((k.want - firepower(k)) >> 3).max(0)
}

pub struct Shot {
    pub harm: i32,
    /// Thrown at one press, and in the air at most.
    pub thrown: i32,
    pub flying: i32,
    /// It goes on through what it hits ($132BC).
    pub on: bool,
}

pub fn shot(ram: &[u8], k: &Kit, w: &Weapon) -> Shot {
    let at = record(w.id);
    // $12C3E: the throws. The bomb and the flame ($13188, $12C7E) do not grow in number.
    let grows = ![4, 5, 8, 9].contains(&ram.u32(at + 0x10));
    let thrown = if grows { (w.power - w.base + 1).clamp(1, 3) } else { 1 };
    Shot { harm: w.power + help(k), thrown, flying: thrown * ram.u16(at + 10).max(1), on: ram.u8(at + 0x49) == 0 }
}

/// The place a new weapon goes to ($12D30).
fn hand_for(ram: &[u8], k: &Kit, id: i32) -> usize {
    if id == 2 {
        return 2;
    }
    if ram.u16(record(id)) == 0 {
        return 0;
    }
    match (&k.hands[1], &k.hands[2]) {
        (None, _) => 1,
        (_, None) => 2,
        (Some(second), Some(third)) if second.power >= third.power => 2,
        _ => 1,
    }
}

struct Bought {
    after: Kit,
    /// The weapon that goes, and what the shop gives for it.
    gone: Option<Weapon>,
    back: i32,
    /// No slot for it: the shop takes no money.
    full: bool,
}

/// What energy a thing gives.
fn eaten(id: i32) -> Option<i32> {
    match id {
        0x00 => Some(12),
        0x23 => Some(24),
        0x46 => Some(2),
        0x47 => Some(4),
        0x48 => Some(3),
        _ => None,
    }
}

/// What the shop does with a purchase ($85B8, $868E), on a copy.
fn buy(ram: &[u8], k: &Kit, id: i32) -> Bought {
    let mut out = Bought { after: k.clone(), gone: None, back: 0, full: false };
    let cost = i64::from(price(ram, id));
    let after = &mut out.after;
    if id >= WEAPON {
        let n = id - WEAPON;
        let hand = hand_for(ram, k, n);
        let there = k.hands[hand].as_ref();
        // The money back is worked out from the place, even where the same weapon only grows.
        if let Some(there) = there.filter(|w| w.id != n) {
            out.back = ((there.power - there.base + 1) * price(ram, WEAPON + there.id)) >> 1;
        }
        if let Some(same) = after.hands.iter_mut().flatten().find(|w| w.id == n) {
            same.power += 1;
        } else if let Some(mut w) = weapon(ram, n) {
            out.gone = there.cloned();
            w.power = w.base;
            after.hands[hand] = Some(w);
        }
        after.gold += i64::from(out.back) - cost;
        return out;
    }
    if let Some(by) = eaten(id) {
        let sum = after.energy + by;
        after.energy = sum.min(FULL);
        if let Some((life, _)) = after.familiar.as_mut().filter(|_| sum > FULL) {
            *life += (sum - FULL) * 32;
        }
    } else {
        match id {
            0x02 | 0x03 => after.hands.iter_mut().flatten().for_each(|w| w.power += id - 1),
            0x25 => after.shield = true,
            FAMILIAR => after.familiar = Some(k.familiar.map_or((1000, 4), |(life, harm)| (life + 1000, harm + 1))),
            0x28 => {}
            0x29 if after.familiar.is_some() => after.familiar = after.familiar.map(|(life, harm)| (life, harm + 2)),
            0x2a => after.lives += 1,
            0x33 => after.arc = "normal",
            0x34 => after.arc = "close",
            0x35 => after.arc = "wide",
            _ => {
                let free = after.bag.iter().enumerate().find(|&(slot, &held)| held < 0 && slot as i32 != k.marked);
                let Some((slot, _)) = free else {
                    out.full = true;
                    return out;
                };
                after.bag[slot] = id;
            }
        }
    }
    out.after.gold -= cost;
    out
}

/// A few words for the list, and a sentence for the page of one thing.
fn does(id: i32) -> (&'static str, &'static str) {
    match id {
        0x00 => ("+12 energy", "Half the energy bar. What is too much goes to a familiar."),
        0x02 => ("+1 all weapons", "Each weapon you carry hits harder and throws one more, up to 3."),
        0x03 => ("+2 all weapons", "Each weapon you carry hits harder by 2 and throws up to 3."),
        0x23 => ("Full energy", "Fills the energy bar. What is too much goes to a familiar."),
        0x24 => ("Kills all near", "Use it when you like. It kills what it meets, and takes 50 from a guardian."),
        0x25 => ("Half the harm", "What hurts you takes half, until this world ends."),
        0x26 => ("Safe 15 seconds", "Use it when you like. Nothing hurts you, and what comes close dies, but no guardian."),
        0x27 => ("Fights with you", "It flies beside you and hits what comes near."),
        0x28 => ("Familiar faster", "The familiar flies faster."),
        0x29 => ("Familiar +2 harm", "The familiar hits harder."),
        0x2a => ("+1 life", "One more life."),
        0x2c => ("Stops all 10 sec", "Use it when you like. Monsters stand still for 10 seconds."),
        0x33 => ("Normal spread", "How 2 or 3 thrown together part from each other."),
        0x34 => ("Close spread", "2 or 3 thrown together stay close, so more of them hit one monster."),
        0x35 => ("Wide spread", "2 or 3 thrown together go up, ahead and down."),
        0x46 => ("+2 energy", ""),
        0x47 => ("+4 energy", ""),
        0x48 => ("+3 energy", ""),
        _ => ("", ""),
    }
}

pub struct Offer {
    pub id: i32,
    pub name: String,
    pub price: i32,
    pub does: String,
    /// Better than what it replaces.
    pub good: bool,
    pub on: bool,
}
say::fields!(Offer { id, name, price, does, good, on });

/// A thing the game leaves out of the list without saying so.
pub struct Dear {
    pub name: String,
    pub price: i32,
}
say::fields!(Dear { name, price });

pub struct Shop {
    pub offers: Vec<Offer>,
    /// In the stock, but dearer than the gold in hand.
    pub dear: Vec<Dear>,
    /// The weapons in hand, by name.
    pub hands: Vec<String>,
    /// Cheap things that found no room: the shelf holds 17.
    pub crowded: Vec<String>,
}
say::fields!(Shop { offers, dear, hands, crowded });

/// What the thing under the cursor is, or -1 on the way out.
pub fn pointed(ram: &[u8]) -> i32 {
    let slot = ram.u16(0xeee0);
    let at = slot + ram.u16(0xf294);
    if slot < EXIT && at < ram.u16(0xf2a2) {
        ram.u16(0x0894 + at * 2)
    } else {
        -1
    }
}

fn offer(rom: &[u8], ram: &[u8], k: &Kit, id: i32, on: bool) -> Offer {
    let mut line = Offer { id, name: name(rom, ram, id), price: price(ram, id), does: does(id).0.to_string(), good: false, on };
    if id < WEAPON {
        return line;
    }
    let Bought { after, gone, .. } = buy(ram, k, id);
    let held = |kit: &Kit| kit.hands.iter().flatten().find(|w| w.id == id - WEAPON).cloned();
    let Some(is) = held(&after).map(|w| shot(ram, &after, &w)) else { return line };
    let before = gone.or_else(|| held(k));
    line.does = format!("Harm {}, {} fly", is.harm, is.flying);
    line.good = before.is_none_or(|w| {
        let was = shot(ram, k, &w);
        is.harm * is.flying > was.harm * was.flying
    });
    line
}

pub fn shop(rom: &[u8], ram: &[u8]) -> Shop {
    let k = kit(ram);
    let count = ram.u16(0xf2a2).min(30);
    let first = ram.u16(0xf294).clamp(0, count);
    let ids: Vec<i32> = (0..count).map(|i| ram.u16(0x0894 + i * 2)).collect();
    let at = pointed(ram);
    let crowded = ids[..first as usize].iter().map(|&id| name(rom, ram, id)).collect();
    let offers = ids[first as usize..].iter().map(|&id| offer(rom, ram, &k, id, id == at)).collect();
    // $8BF0: the stock of this shop; $8C62: what was bought here is gone.
    let level = ram.u16(0xeef8);
    let table = if ram.u16(0xef7e) != 0 { 0x8d96 + level * 4 } else { 0x8d76 + (level * 2 + ram.u16(0xf214) - 1) * 4 };
    let list = rom.u32(table) as i32;
    let mut dear = Vec::new();
    for i in 0..30 {
        if list <= 0 || list as usize + 64 >= rom.len() {
            break;
        }
        let id = rom.u16(list + i * 2);
        if id == 0xffff {
            break;
        }
        // No potion for weapons without a weapon, and nothing for a familiar without one ($8C6A).
        let unarmed = k.hands.iter().all(Option::is_none) && (id == 0x02 || id == 0x03);
        if unarmed || (k.familiar.is_none() && (id == 0x28 || id == 0x29)) {
            continue;
        }
        if i64::from(price(ram, id)) > k.gold && !ids.contains(&id) {
            dear.push(Dear { name: name(rom, ram, id), price: price(ram, id) });
        }
    }
    dear.sort_by_key(|d| d.price);
    let hands = k.hands.iter().flatten().map(|w| w.name.clone()).collect();
    Shop { offers, dear, hands, crowded }
}

fn cell(now: i64, after: i64) -> CompareCell {
    CompareCell { now: now.to_string(), after: after.to_string(), dir: (after - now).signum() as i32, plain: None }
}

fn row(label: impl Into<String>, cell: CompareCell) -> CompareRow {
    CompareRow { label: label.into(), what: None, cells: vec![cell], on: None }
}

fn figure(label: impl Into<String>, now: i32, after: i32) -> CompareRow {
    row(label, cell(now.into(), after.into()))
}

/// One thing of the shop, before and after.
pub fn compare(rom: &[u8], ram: &[u8], id: i32) -> Option<CompareTable> {
    let title = name(rom, ram, id);
    if title.is_empty() {
        return None;
    }
    let k = kit(ram);
    let Bought { after, gone, back, full } = buy(ram, &k, id);
    let cost = i64::from(price(ram, id));
    let short = cost > k.gold;
    let (mut rows, mut notes, mut sub) = (Vec::new(), Vec::new(), String::new());
    let harm = |rows: &mut Vec<CompareRow>, now: Option<&Weapon>, then: &Weapon, label: &str| {
        let was = now.map(|w| shot(ram, &k, w));
        let is = shot(ram, &after, then);
        rows.push(figure(format!("{label}arm per hit"), was.as_ref().map_or(0, |s| s.harm), is.harm));
        (was, is)
    };
    if id >= WEAPON {
        let had = k.hands.iter().flatten().find(|w| w.id == id - WEAPON);
        let then = after.hands.iter().flatten().find(|w| w.id == id - WEAPON)?;
        let (was, is) = harm(&mut rows, gone.as_ref().or(had), then, "H");
        rows.push(figure("Thrown at once", was.as_ref().map_or(0, |s| s.thrown), is.thrown));
        rows.push(figure("Can fly at once", was.as_ref().map_or(0, |s| s.flying), is.flying));
        let go = |s: &Shot| if s.on { "flies on" } else { "stops" }.to_string();
        let dir = was.as_ref().map_or(0, |s| i32::from(is.on) - i32::from(s.on));
        let cell = CompareCell { now: was.as_ref().map_or_else(String::new, go), after: go(&is), dir, plain: None };
        rows.push(row("After a hit", cell));
        sub = match (&had, &gone) {
            (Some(_), _) => "You have it: one more makes it stronger".to_string(),
            (None, Some(gone)) => format!("Takes the place of your {}", gone.name),
            _ => "You have room for it".to_string(),
        };
        if back != 0 {
            let who = gone.as_ref().map_or_else(|| "The shop also gives you".to_string(), |g| format!("Your {} brings", g.name));
            notes.push(format!("{who} {back} gold back."));
        }
    } else {
        if id == 0x02 || id == 0x03 {
            for (w, then) in k.hands.iter().zip(&after.hands) {
                let (Some(w), Some(then)) = (w, then) else { continue };
                let (was, is) = harm(&mut rows, Some(w), then, &format!("{}: h", w.name));
                rows.push(figure(format!("{}: can fly", w.name), was.map_or(0, |s| s.flying), is.flying));
            }
        }
        if eaten(id).is_some() {
            rows.push(figure(format!("Energy, of {FULL}"), k.energy, after.energy));
        }
        if after.lives != k.lives {
            rows.push(figure("Spare lives", k.lives, after.lives));
        }
        if let Some((life, harm)) = after.familiar.filter(|&f| Some(f) != k.familiar) {
            let (had_life, had_harm) = k.familiar.unwrap_or_default();
            rows.push(figure("Familiar: harm per hit", had_harm, harm));
            rows.push(figure("Familiar: can take", had_life, life));
        }
        if (0x33..=0x35).contains(&id) {
            let dir = 0;
            rows.push(row("Spread", CompareCell { now: k.arc.to_string(), after: after.arc.to_string(), dir, plain: None }));
            if after.arc == k.arc {
                notes.push("You have this one now.".to_string());
            }
        }
        if id == 0x25 && k.shield {
            notes.push("You have one now. Two do no more than one.".to_string());
        }
        if after.bag != k.bag || full {
            sub = "You carry it until you use it".to_string();
            let free = |bag: &[i32; 4]| bag.iter().filter(|&&held| held < 0).count() as i64;
            let cell = CompareCell { plain: Some(true), dir: 0, ..cell(free(&k.bag), free(&after.bag)) };
            rows.push(row("Slots free, of 4", cell));
        }
        if k.energy >= FULL && rows.first().is_some_and(|r| r.label.starts_with("Energy")) {
            let note = match k.familiar {
                Some(_) => "Your energy is full: all of it goes to the familiar.",
                None => "Your energy is full: this does nothing for you now.",
            };
            notes.push(note.to_string());
        } else if !does(id).1.is_empty() {
            notes.push(does(id).1.to_string());
        }
    }
    let money = CompareCell { dir: 0, ..cell(k.gold, if short { k.gold } else { after.gold }) };
    rows.push(row("Gold", money));
    let (now, then) = (help(&k), help(&after));
    if (id >= WEAPON || id == 0x02 || id == 0x03) && now + then > 0 {
        notes.push(format!("The game helps weak weapons in secret: +{now} on every hit now, +{then} after."));
    }
    let verdict = if short {
        format!("You need {} more gold.", cost - k.gold)
    } else if full {
        "No room. The marked slot does not count. Your gold stays.".to_string()
    } else {
        format!("{} gold left.", after.gold)
    };
    Some(CompareTable {
        title,
        sub,
        price: format!("Costs {cost}"),
        purse: format!("Gold {}", k.gold),
        short,
        layout: "one",
        heads: vec!["Now".to_string(), "After".to_string()],
        rows,
        verdict,
        tone: if short || full { -1 } else { 1 },
        notes,
    })
}

/// A thing the hero carries.
pub struct Held {
    pub id: i32,
    pub name: String,
    pub does: String,
}
say::fields!(Held { id, name, does });

/// What the hero carries, for the page outside a shop.
pub fn carried(rom: &[u8], ram: &[u8]) -> Vec<Held> {
    let k = kit(ram);
    let mut lines: Vec<Held> = k
        .hands
        .iter()
        .flatten()
        .map(|w| {
            let s = shot(ram, &k, w);
            let does = format!("Harm {} a hit, up to {} fly, {}", s.harm, s.flying, if s.on { "fly on" } else { "stop" });
            Held { id: WEAPON + w.id, name: w.name.clone(), does }
        })
        .collect();
    if let Some((life, harm)) = k.familiar {
        lines.push(Held { id: FAMILIAR, name: "Familiar".to_string(), does: format!("Harm {harm}, can take {life}") });
    }
    for id in k.bag {
        if (0..0x82).contains(&id) {
            let words = match does(id).0 {
                "" => "To carry somewhere",
                words => words,
            };
            lines.push(Held { id, name: name(rom, ram, id), does: words.to_string() });
        }
    }
    lines
}
