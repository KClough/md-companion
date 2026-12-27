// SPDX-License-Identifier: GPL-3.0-only
//! What a choice changes, before it is made: the piece under the cursor at a shop's counter, a piece to sell, the Equip
//! page, a piece just found in the labyrinth and a level just gained, as one table of figures now and after with the
//! answer in a line.
//!
//! The rules are the cartridge's own:
//! - the recount at $17E6 adds up the bag. An effect with bit 7 counts only while the piece is worn, any other from the bag;
//!   bit 6 makes it a percentage;
//! - a blow does half the attack less half the defence of the one hit, a seventh or so either way ($28B62 for the party,
//!   $29A3C for its foes);
//! - a shop keeps a count of the rare goods it was sold.

use crate::panels::{
    name_of, party, DUNGEON_MODE, EXP_ADDR, FACING_ADDR, FLOOR_ADDR, GOLD_ADDR, HP_MAX_ADDR, LEVEL_ADDR, MP_MAX_ADDR, POS_X_ADDR, POS_Y_ADDR,
    SCENE_MODE,
};
use crate::tables::{Cart, Item, HELM, ITEM_COUNT, WEAPON};
use mdpages::beside;
use shared::comparetable::{CompareCell, CompareRow, CompareTable};
use shared::facts::Table;
use shared::Bytes;
use std::collections::BTreeMap;

#[derive(Clone, Debug, PartialEq)]
pub struct Note {
    pub text: String,
    pub dir: i32,
    /// Words that stand by themselves: no arrow.
    pub word: Option<bool>,
}
say::fields!(Note { text, dir, word });

/// Who gains or loses what, in a few words.
#[derive(Clone, Debug, PartialEq)]
pub struct Brief {
    pub name: String,
    pub notes: Vec<Note>,
}
say::fields!(Brief { name, notes });

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}
say::fields!(Rect { x, y, width, height });

/// The highlighted piece of the game's own list, and that list, in the console's picture.
#[derive(Clone, Debug, PartialEq)]
pub struct ListPlace {
    pub row: Rect,
    pub list: Rect,
}
say::fields!(ListPlace { row, list });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct SitdCompare {
    /// "buy", "deal", "order", "sell", "equip", "found", "level", or "idle": at a counter with no piece under the cursor.
    pub kind: &'static str,
    /// Without its heads, which here may be names of items.
    pub table: CompareTable,
    pub heads: Vec<String>,
    pub brief: Vec<Brief>,
    pub place: Option<ListPlace>,
}

/// The purse and the faces, the shopkeeper behind the goods, and the name with the talk; and the windows of the Equip page.
const COUNTER: &[beside::Rect] = &[beside::Rect::new(0, 0, 256, 32), beside::Rect::new(32, 32, 192, 112), beside::Rect::new(16, 144, 240, 80)];
const EQUIP_WINDOWS: &[beside::Rect] = &[beside::Rect::new(16, 8, 232, 208)];

impl SitdCompare {
    fn new(kind: &'static str, title: &str, sub: String) -> SitdCompare {
        SitdCompare { kind, table: CompareTable { title: title.into(), sub, layout: "one", ..CompareTable::default() }, ..SitdCompare::default() }
    }

    fn says(mut self, text: impl Into<String>, tone: i32) -> SitdCompare {
        (self.table.verdict, self.table.tone) = (text.into(), tone);
        self
    }

    /// Empty notes are left out.
    fn notes(mut self, notes: impl IntoIterator<Item = String>) -> SitdCompare {
        self.table.notes = notes.into_iter().filter(|n| !n.is_empty()).collect();
        self
    }

    /// For the small box beside a counter's list or the Equip page.
    pub fn helper(&self) -> Option<beside::Helper> {
        let Rect { x, y, width, height } = self.place.as_ref().filter(|_| !self.brief.is_empty())?.row;
        let line = |Brief { name, notes }: &Brief| {
            let note = |n: &Note| beside::Note { text: n.text.clone(), dir: n.dir, arrow: n.word.is_none() && n.dir != 0 };
            let same = || vec![beside::Note { text: "same".into(), dir: 0, arrow: false }];
            (name.clone(), if notes.is_empty() { same() } else { notes.iter().map(note).collect() })
        };
        let clear = if self.kind == "equip" { EQUIP_WINDOWS } else { COUNTER };
        Some(beside::Helper { row: beside::Rect::new(x, y, width, height), clear: clear.to_vec(), lines: self.brief.iter().map(line).collect() })
    }

    /// As the pages draw it.
    pub fn table(&self) -> mdpages::compare::Table {
        mdpages::compare::Table { heads: self.heads.clone(), ..self.table.table() }
    }
}

impl say::Say for SitdCompare {
    fn say(&self, at: &str, out: &mut String) {
        let mut fields = self.table.fields();
        fields.retain(|(name, _)| name != "heads");
        let own: [(&str, &dyn say::Say); 4] = [("kind", &self.kind), ("heads", &self.heads), ("brief", &self.brief), ("place", &self.place)];
        fields.extend(own.map(|(name, field)| (name.to_string(), field)));
        say::named(fields, at, out);
    }
}

pub const EMPTY: i32 = 0x7f;
const WORN: i32 = 0x80;
const BAGS: i32 = 0x16ea;
const BAG_SIZE: i32 = 8;
const BASE_ATTACK: i32 = 0x16c0;
const BASE_SPEED: i32 = 0x16c6;
const BASE_LUCK: i32 = 0x16cc;
pub const IQ: i32 = 0x16d2;
const DEFENSE: i32 = 0x1500;
const SPEED: i32 = 0x1512;
const LUCK: i32 = 0x1518;
/// The spells learnt, a level for each of 20 places (Milo's nine, then Pyra's), and which spell each place is ($2CEC).
pub const SPELLS: i32 = 0x171a;
const SPELL_COUNT: i32 = 20;
pub const SPELL_IDS: i32 = 0x2cec;
/// Rare goods a shop was sold: a count of up to 15 a piece, two pieces a byte.
const KEPT: i32 = 0x1664;
/// The list a counter shows: where its pieces are, the one under the cursor, how many.
const LIST: i32 = 0x3a08;
const CURSOR: i32 = 0x3a0c;
const LIST_COUNT: i32 = 0x0942;
/// The choice made at a counter: whose, which piece, its place in the bag; and the shop's record.
const CHOSEN_WHO: i32 = 0x3206;
const CHOSEN: i32 = 0x3208;
const CHOSEN_SLOT: i32 = 0x320a;
const SHOP: i32 = 0x3c00;
/// The Equip page: whose, the step, the line under the cursor, and whether the cursor is on the bag; its copy of the bag.
const PAGE_WHO: i32 = 0x2f0e;
const PAGE_STEP: i32 = 0x3a14;
const PAGE_LINE: i32 = 0x3008;
const PAGE_IN_BAG: i32 = 0x3a1c;
const PAGE_BAG: i32 = 0x2f14;
static KINDS: &[&'static str] = &["Weapon", "Armor", "Shield", "Helm", "Item"];
/// The spells a foe casts for harm, by the place of their share in the recount ($2B37C on): Blaze, Freeze, Bolt, Blast, Burst.
pub const HARM_SPELLS: [i32; 5] = [0x0c, 0x0e, 0x0f, 0x02, 0x04];
/// What a piece casts when used in a battle, at no magic points ($2D268): the spell, its level; `all`: your own party is hit too.
static CASTS: Table<i32, Casts> = Table(&[
    (0x05, Casts { spell: 0x0c, level: 3, all: None }),
    (0x06, Casts { spell: 0x0f, level: 2, all: None }),
    (0x07, Casts { spell: 0x0f, level: 3, all: None }),
    (0x08, Casts { spell: 0x0c, level: 4, all: Some(true) }),
    (0x09, Casts { spell: 0x10, level: 1, all: None }),
    (0x0e, Casts { spell: 0x0e, level: 3, all: None }),
    (0x18, Casts { spell: 0x0c, level: 3, all: None }),
    (0x19, Casts { spell: 0x0e, level: 3, all: None }),
    (0x1a, Casts { spell: 0x00, level: 3, all: None }),
    (0x1c, Casts { spell: 0x0c, level: 4, all: Some(true) }),
]);
/// What a cursed piece does to its wearer in a battle, from the battle's own checks for each ($28A08,
/// $2885E, $288A8, $28938, $285C0, $285E2, $28C0C, $289C8, and $1565 for the two that act alone).
/// `bad`: it costs turns, blows, spells or hit points.
static CURSES: Table<i32, Curses> = Table(&[
    (0x09, Curses { says: "In battle its wearer acts alone and takes no orders", bad: true }),
    (0x0f, Curses { says: "About half of its blows fail", bad: true }),
    (0x1b, Curses { says: "Each hit hurts its wielder too, a fifth as much", bad: true }),
    (0x1c, Curses { says: "Each hit hurts one of your party too, a fifth as much", bad: true }),
    (0x28, Curses { says: "Some hits tangle up the one who wields it", bad: true }),
    (0x2d, Curses { says: "In battle its wearer loses every turn", bad: true }),
    (0x3a, Curses { says: "At times it takes its wearer's turn to strike a weak foe", bad: false }),
    (0x4f, Curses { says: "Some of its wearer's spells fail", bad: true }),
    (0x56, Curses { says: "Most of its wearer's blows fail", bad: true }),
    (0x64, Curses { says: "In battle its wearer acts alone and takes no orders", bad: true }),
]);
/// The material that makes only cursed pieces, and what the orders counter makes of it ($20058: four for each member).
pub const DARK_BLOCK: i32 = 0x69;
const DARK_ORDERS: i32 = 0x20058;
const DARK_ONLY: &str = "A DARK BLOCK makes only cursed pieces";
const HARM: &str = "Damage";
const BLOCKS: &str = "Blocks";
const BEFORE_ARMOR: &str = "Damage is before the foe's armor";
/// Where a call returns to, by the depth it is made at: a counter and the Equip page always run at the same one.
const STEP: i32 = 0xffdc;
const INNER: i32 = 0xffd8;
const DEEPER: i32 = 0xffd4;
const TOWN: i32 = 0xffe4;
const IN_TOWN: i32 = 0xcaf8;
/// The shop's own code ($2007A to $20146), and inside it the lists of Buy, Deals and the single bargain.
static SHOP_CODE: &[i32] = &[0x2007a, 0x20146];
static LISTS: Table<i32, &'static str> = Table(&[(0x20186, "buy"), (0x201f0, "deal"), (0x20220, "deal")]);
const LIST_OPEN: i32 = 0x23056;
/// From the piece picked to the last question about it.
static PICKED: Table<i32, &'static str> = Table(&[(0x2018c, "buy"), (0x201f4, "deal"), (0x20224, "deal")]);
/// Bought, or turned down: nothing is on offer any more.
static PICKED_DONE: &[i32] = &[0x202e2, 0x202f6];
const ORDER: i32 = 0x204ae;
static ORDER_ASKED: &[i32] = &[0x20598, 0x2059c];
const SELLING: i32 = 0x203c4;
const SELL_PICK: i32 = 0x23102;
const SELL_BAG: i32 = 0xff98;
const SELL_BAG_OPEN: i32 = 0x1d946;
static SELL_ASKED: &[i32] = &[0x20402, 0x20406, 0x2041e, 0x20424, 0x20428];
static EQUIP_STEPS: &[i32] = &[0x193f2, 0x193fa, 0x19400, 0x19406];
static SHOP_NAMES: &[&'static str] = &["Weapons", "Armorer", "Alkemist", "Orders"];
const ORDERS: i32 = 3;
/// Frames a gain stays up once the party can walk again (it goes at once when it does).
const FREE_FRAMES: i32 = 480;
/// What stands at TOWN in the labyrinth while the party can walk, and with a menu open there (a battle has $2EF2).
static FREE_WALK: &[i32] = &[0x2efc, 0x2ee6];
static LEVEL_LABELS: &[&'static str] = &["Hit points", "Magic points", "Attack", "Defense", "Speed", "Luck", "IQ"];
struct Casts {
    pub spell: i32,
    pub level: i32,
    pub all: Option<bool>,
}
struct Curses {
    pub says: &'static str,
    pub bad: bool,
}

/// A member's figures with a bag as given.
#[derive(Clone, Copy, Debug)]
pub struct Figures {
    pub attack: i32,
    pub defense: i32,
    pub speed: i32,
    pub luck: i32,
    /// A blow lands double when a roll of 0 to 255 is not above it.
    pub critical: i32,
    pub blows: i32,
    /// The share of a spell's harm taken, in percent: the first five are those of `HARM_SPELLS`.
    pub harm: [i32; 12],
}

fn share(value: i32, percent: i32) -> i32 {
    (value * percent + 50) / 100
}

/// The cartridge's own recount ($17E6) with this bag in the member's hands.
pub fn count(ram: &[u8], cart: &Cart, slot: i32, bag: &[i32]) -> Figures {
    let at = |base: i32| ram.u16(base + slot * 2);
    let level = at(LEVEL_ADDR);
    let grown = match slot {
        0 => level >> 2,
        1 => (level * 5) >> 4,
        _ => level >> 1,
    };
    let mut plain = [at(BASE_ATTACK), (at(BASE_SPEED) >> 1) + grown, at(BASE_SPEED), at(BASE_LUCK)];
    let mut percent = [100; 4];
    let (mut critical, mut blows) = (8, 1);
    let mut harm = [100, 100, 100, 100, 100, 75, 75, 75, 75, 75, 100, 100];
    // The last place first: the order the shares are rounded in.
    for &b in bag.iter().rev() {
        let Some(item) = cart.item(b) else { continue };
        for e in item.effects.iter().filter(|e| e.code & 0x80 == 0 || b & WORN != 0) {
            let part = e.code & 0x40 != 0;
            let what = (e.code & 0x1f) as usize;
            let mut spells = |which: &[usize]| {
                for &i in which {
                    harm[i] = if part { share(harm[i], e.value).min(255) } else { (harm[i] + e.value) & 255 };
                }
            };
            match what {
                0..=3 if part => percent[what] = share(percent[what], e.value),
                0..=3 => plain[what] += e.value,
                4 | 5 => spells(&[0, 10]),
                9 => spells(&[10, 11]),
                6..=0x0e => spells(&[what - 4]),
                0x0f => spells(&[0, 1, 2, 3, 4]),
                0x10 => critical = if part { share(critical, e.value) } else { critical + e.value },
                0x11 => blows += e.value,
                _ => {}
            }
        }
    }
    let [attack, defense, speed, luck] = std::array::from_fn(|i| share(plain[i], percent[i]));
    Figures { attack, defense, speed, luck, critical, blows, harm }
}

fn bag_at(ram: &[u8], at: i32) -> Vec<i32> {
    (0..BAG_SIZE).map(|i| ram.u8(at + i * 2 + 1)).collect()
}

pub fn bag_of(ram: &[u8], slot: i32) -> Vec<i32> {
    bag_at(ram, BAGS + slot * BAG_SIZE * 2)
}

fn holds(b: i32) -> bool {
    b & 0x7f != EMPTY
}

pub fn list(words: &[String]) -> String {
    match words {
        [all @ .., last] if !all.is_empty() => format!("{} and {last}", all.join(", ")),
        _ => words.concat(),
    }
}

/// The piece of a kind that is worn, of a bag.
pub fn worn_of<'c>(cart: &'c Cart, bag: &[i32], kind: i32) -> Option<&'c Item> {
    bag.iter().filter(|&&b| b & WORN != 0).filter_map(|&b| cart.item(b)).find(|item| item.kind == kind)
}

/// The bag once `id` is worn in place of what is worn of its kind; none to wear nothing there.
pub fn put_on(cart: &Cart, bag: &[i32], kind: i32, id: Option<i32>) -> Vec<i32> {
    let off = |&b: &i32| if b & WORN != 0 && cart.item(b).is_some_and(|item| item.kind == kind) { b & 0x7f } else { b };
    let mut bare: Vec<i32> = bag.iter().map(off).collect();
    if let Some(id) = id {
        match bare.iter().position(|&b| b == id) {
            Some(at) => bare[at] |= WORN,
            None => bare.push(id | WORN),
        }
    }
    bare
}

fn without(bag: &[i32], place: usize) -> Vec<i32> {
    let mut bag = bag.to_vec();
    bag.remove(place);
    bag
}

/// What a change of bag does to a member.
pub struct Change {
    slot: i32,
    pub now: Figures,
    pub after: Figures,
    /// A blow reaches every foe of a group.
    group_now: bool,
    group_after: bool,
}

pub fn change(ram: &[u8], cart: &Cart, slot: i32, before: &[i32], then: &[i32]) -> Change {
    let group = |bag| worn_of(cart, bag, WEAPON).is_some_and(|item| item.group);
    Change { slot, now: count(ram, cart, slot, before), after: count(ram, cart, slot, then), group_now: group(before), group_after: group(then) }
}

/// A blow's harm before the armour of the one hit, and what armour takes off a blow.
fn half(n: i32) -> i32 {
    n >> 1
}

fn cell(now: impl ToString, after: impl ToString, dir: i32) -> CompareCell {
    CompareCell { now: now.to_string(), after: after.to_string(), dir: dir.signum(), plain: None }
}

fn figure(now: i32, after: i32) -> CompareCell {
    cell(now, after, after - now)
}

const ATTACK_FACTOR: &str = "Wpn factor";
const DEFENSE_FACTOR: &str = "Amr factor";

impl Change {
    /// How much more harm a turn's blows do. More blows of a softer kind are neither better nor worse: armour comes off
    /// each, so which does more is up to the foe.
    fn more_harm(&self) -> i32 {
        let (now, after) = (&self.now, &self.after);
        let each = half(after.attack) - half(now.attack);
        if each * (after.blows - now.blows) < 0 { 0 } else { half(after.attack) * after.blows - half(now.attack) * now.blows }
    }

    fn harm_cell(&self) -> CompareCell {
        let blow = |f: &Figures| if f.blows > 1 { format!("{} x {}", f.blows, half(f.attack)) } else { half(f.attack).to_string() };
        cell(blow(&self.now), blow(&self.after), self.more_harm())
    }

    /// Said where the number of blows changes.
    fn per_blow(&self) -> String {
        if self.now.blows == self.after.blows {
            return String::new();
        }
        let turn = if self.after.blows > self.now.blows { "weaker" } else { "stronger" };
        let turn = if self.more_harm() != 0 { String::new() } else { format!(": {turn} against strong foes") };
        format!("Armor is taken off each blow{turn}")
    }

    /// The share of each harming spell taken, now and after.
    fn spells(&self) -> [(i32, i32); 5] {
        std::array::from_fn(|i| (self.now.harm[i], self.after.harm[i]))
    }

    /// What a member gains by a piece, for telling who gains most.
    fn gain(&self, armour: bool) -> i32 {
        if armour { half(self.after.defense) - half(self.now.defense) } else { self.more_harm() }
    }

    /// One member's table: the figures that matter to this kind, and any other that changes.
    fn rows(&self, cart: &Cart, kind: i32) -> Vec<CompareRow> {
        let (now, after) = (&self.now, &self.after);
        let mut rows = Vec::new();
        let mut row = |label: &str, cell| rows.push(CompareRow { label: label.into(), cells: vec![cell], ..CompareRow::default() });
        if kind == WEAPON || now.attack != after.attack || now.blows != after.blows {
            row(ATTACK_FACTOR, figure(now.attack, after.attack));
            row(HARM, self.harm_cell());
        }
        if self.group_now != self.group_after {
            let hits = |group| if group { "A group" } else { "One foe" };
            row("Hits", cell(hits(self.group_now), hits(self.group_after), if self.group_after { 1 } else { -1 }));
        }
        if now.critical != after.critical {
            let chance = |f: &Figures| format!("{}%", percent_of(f.critical + 1).min(100));
            row("Critical", cell(chance(now), chance(after), after.critical - now.critical));
        }
        if (kind > WEAPON && kind <= HELM) || now.defense != after.defense {
            row(DEFENSE_FACTOR, figure(now.defense, after.defense));
            row(BLOCKS, figure(half(now.defense), half(after.defense)));
        }
        if now.luck != after.luck {
            row("Luck", figure(now.luck, after.luck));
        }
        let spells = self.spells();
        let less = |(a, b): (i32, i32)| cell(format!("{a}%"), format!("{b}%"), a - b);
        let alike = spells.iter().all(|s| *s == spells[0]);
        for (s, id) in spells.into_iter().zip(HARM_SPELLS).filter(|((a, b), _)| a != b).take(if alike { 1 } else { 5 }) {
            row(&if alike { "Spell damage".into() } else { format!("{} damage", cart.spell(id)) }, less(s));
        }
        rows
    }

    /// The answer in words, with the table's own numbers, and whether it is good news.
    fn answer(&self) -> (String, i32) {
        let (now, after) = (&self.now, &self.after);
        let harm = half(after.attack) - half(now.attack);
        let block = half(after.defense) - half(now.defense);
        let more = |n: i32| format!("{} {}", n.abs(), if n > 0 { "more" } else { "less" });
        let mut parts: Vec<(String, i32)> = Vec::new();
        if block != 0 {
            parts.push((format!("blocks {} a blow", more(block)), block.signum()));
        }
        if self.group_now != self.group_after {
            parts.push(if self.group_after { ("hits the whole group".into(), 1) } else { ("hits one foe only".into(), -1) });
        }
        if now.blows != after.blows {
            let word = if after.blows > 1 { "blows" } else { "blow" };
            let text = format!("{} {word} of {}, not {} of {}", after.blows, half(after.attack), now.blows, half(now.attack));
            parts.push((text, self.more_harm().signum()));
        } else if harm != 0 {
            parts.push((format!("{} damage a blow", more(harm)), harm.signum()));
        }
        if parts.is_empty() {
            let shares = self.spells().map(|(a, b)| a - b);
            if shares.iter().any(|&n| n != 0) {
                let text = if shares.iter().any(|&n| n < 0) { "spells hurt more" } else { "spells hurt less" };
                parts.push((text.into(), shares.iter().sum::<i32>().signum()));
            } else if after.luck != now.luck {
                parts.push((format!("{} luck", more(after.luck - now.luck)), (after.luck - now.luck).signum()));
            }
        }
        if parts.is_empty() {
            return ("No better and no worse in a blow".into(), 0);
        }
        // Good and bad are set against each other; like joins like.
        let mut said = String::new();
        for (i, (text, dir)) in parts.iter().enumerate() {
            if let Some((before, was)) = i.checked_sub(1).map(|i| &parts[i]) {
                let turn = was != dir && !(before.starts_with("hits the whole") || *dir == 0);
                said += if turn { ", but " } else { ", " };
            }
            said += text;
        }
        let [good, bad] = [1, -1].map(|dir| i32::from(parts.iter().any(|p| p.1 == dir)));
        (said[..1].to_uppercase() + &said[1..], good - bad)
    }
}

/// `of` in 256, in percent, to the nearest.
fn percent_of(of: i32) -> i32 {
    (of * 200 + 256) / 512
}

/// A curse is part of the price: the answer names it, is no plain good news, and is bad where the curse does harm.
fn with_curse((text, tone): (String, i32), item: &Item) -> (String, i32) {
    if !item.cursed || !item.is_gear() {
        return (text, tone);
    }
    let bad = CURSES.get(item.id).is_some_and(|c| c.bad);
    (format!("{text}, {} cursed", if tone > 0 { "but" } else { "and" }), if bad { -1 } else { tone.min(0) })
}

/// What the figures do not show, from the piece's record; `table` when members share a table with no line for it.
fn traits(cart: &Cart, item: &Item, table: bool) -> Vec<String> {
    let mut out: Vec<String> = CURSES.get(item.id).map(|c| c.says.into()).into_iter().collect();
    if item.cursed && item.is_gear() {
        out.push("Cursed: once worn it stays on until the Shrine or HOLY WATER frees you".into());
    }
    if table {
        if item.group {
            out.push("Each blow hits a whole group".into());
        }
        for e in &item.effects {
            let value = e.value;
            match e.code & 0x1f {
                3 => out.push(format!("Luck grows to {value}%")),
                4 | 5 => out.push(format!("Blaze does {value}% of its damage")),
                6 => out.push(format!("{} does {value}% of its damage", cart.spell(HARM_SPELLS[2]))),
                0x0f => out.push(format!("Spells do {value}% of their damage")),
                0x10 if e.code & 0x40 == 0 => out.push(format!("Critical blows: {}%", percent_of(9 + value))),
                _ => {}
            }
        }
    }
    if let Some(casts) = CASTS.get(item.id) {
        let but = if casts.all == Some(true) { "hits your own party too, and may crack" } else { "and it may crack" };
        out.push(format!("Used in a battle it casts {} {} for no MP, {but}", cart.spell(casts.spell), casts.level));
    }
    out
}

/// The few words for each member; `item` when it is one to put on.
fn brief(ram: &[u8], changes: &[Change], item: Option<&Item>) -> Vec<Brief> {
    let of = |c: &Change| {
        let figures = [("Wpn", c.after.attack - c.now.attack), ("Amr", c.after.defense - c.now.defense)];
        let mut notes: Vec<Note> = figures
            .into_iter()
            .filter(|(_, n)| *n != 0)
            .map(|(text, n)| Note { text: format!("{text} {}", n.abs()), dir: n.signum(), word: None })
            .collect();
        let mut word = |text: String, dir| notes.push(Note { text, dir, word: Some(true) });
        if c.now.blows != c.after.blows {
            word(format!("{} {}", c.after.blows, if c.after.blows > 1 { "blows" } else { "blow" }), 0);
        }
        let spells = c.spells().iter().map(|(a, b)| a - b).sum::<i32>().signum();
        let figures = c.now.attack != c.after.attack || c.now.defense != c.after.defense || c.now.blows != c.after.blows;
        if !figures && spells != 0 {
            word(format!("spells hurt {}", if spells > 0 { "less" } else { "more" }), spells);
        }
        if item.is_some_and(|item| item.cursed && item.is_gear()) {
            word("cursed".into(), -1);
        }
        Brief { name: name_of(ram, c.slot), notes }
    };
    changes.iter().map(of).collect()
}

/// How many of a rare piece a shop has: two counts a byte, the even piece in the upper half.
fn kept_of(ram: &[u8], id: i32) -> i32 {
    ram.u8(KEPT + (id >> 1)) >> (if id & 1 != 0 { 0 } else { 4 }) & 15
}

fn dark_prices(cart: &Cart) -> String {
    let prices = (0..12).filter_map(|i| cart.item(cart.rom.u8(DARK_ORDERS + i))).map(|item| item.price);
    format!("{} to {} gold", prices.clone().min().unwrap_or(0), prices.max().unwrap_or(0))
}

/// A piece on offer ("buy", "deal", "order") or just found ("found"), for everyone in the party who can use it, or for
/// `only` one of them.
pub fn offer(ram: &[u8], cart: &Cart, id: i32, kind: &'static str, only: Option<i32>) -> SitdCompare {
    let item = cart.item(id).expect("callers check the number");
    let name = |slot: i32| name_of(ram, slot);
    let members = only.map_or_else(|| party(ram), |slot| vec![slot]);
    let (gear, bag) = (item.is_gear(), item.works_unworn());
    let gold = i64::from(ram.u32(GOLD_ADDR));
    let price = i64::from(item.price);
    let (buys, order) = (kind != "found", kind == "order");
    let what = KINDS.get(item.kind as usize).unwrap_or(&"Item");
    let what = format!("{what}{}", if gear && !cart.is_listed(id) { ", a rare piece" } else { "" });
    let (users, others): (Vec<i32>, Vec<i32>) = members.iter().partition(|&&slot| if gear { item.who >> slot & 1 != 0 } else { bag });
    let mut view = SitdCompare::new(kind, &item.name, match kind {
        "found" => format!("Found: {what}"),
        "order" => format!("Made to order: {what}"),
        _ => what,
    });
    if buys {
        view.table.price = format!("{price} gold");
        view.table.purse = if gold >= price { format!("{} left", gold - price) } else { format!("{} short", price - gold) };
        view.table.short = gold < price;
    }
    let full = members.iter().all(|&slot| bag_of(ram, slot).into_iter().all(holds));
    let full_words = || String::from(if buys && full { "The bag is full: 8 of 8" } else { "" });
    if !gear && !bag {
        let held = party(ram).into_iter().flat_map(|slot| bag_of(ram, slot)).filter(|b| b & 0x7f == id).count();
        return view.says(if held > 0 { format!("You hold {held}") } else { "You hold none".into() }, 0).notes([full_words()]);
    }
    let resale = if buys { String::new() } else { format!("{} sells for {}", item.name, item.sells_for()) };
    if users.is_empty() {
        let no = if members.len() > 1 { "No one here can use it".into() } else { format!("Not for {}", name(members[0])) };
        return view.says(no, -1).notes([resale]);
    }

    // What was just found is in someone's bag already: the figures before it are those without it.
    let before = |slot: i32| {
        let bag = bag_of(ram, slot);
        match bag.iter().position(|&b| !buys && b == id) {
            Some(at) => without(&bag, at),
            None => bag,
        }
    };
    let worn = |slot: i32| if gear { worn_of(cart, &before(slot), item.kind) } else { None };
    let (stuck, able): (Vec<i32>, Vec<i32>) = users.iter().partition(|&&slot| worn(slot).is_some_and(|w| w.cursed));
    let changed = |&slot: &i32| {
        let before = before(slot);
        let then = if gear { put_on(cart, &before, item.kind, Some(id)) } else { [&before[..], &[id]].concat() };
        change(ram, cart, slot, &before, &then)
    };
    let changes: Vec<Change> = able.iter().map(changed).collect();
    let stays = |slot: i32| format!("{} worn is cursed and stays on", worn(slot).map_or("", |w| &w.name));
    let single = changes.len() == 1 && stuck.is_empty();
    let mut common = traits(cart, item, !single);
    if bag {
        common.push("Works unworn, for the one who carries it".into());
    }
    if order && item.cursed {
        common.push(format!("{DARK_ONLY}, for {}", dark_prices(cart)));
    }
    if kind == "deal" {
        common.push(format!("Only {} of these here", kept_of(ram, id).max(1)));
    }
    let names: Vec<String> = others.iter().map(|&slot| name(slot)).collect();
    let last = [
        if gear && !names.is_empty() { format!("Not for {}", list(&names)) } else { String::new() },
        resale,
        if order {
            "It is ready on a later visit".into()
        } else if buys && full {
            full_words()
        } else if buys && gear {
            "It goes in the bag: put it on with Item, Equip".into()
        } else {
            String::new()
        },
    ];
    if changes.is_empty() {
        return view.says(format!("The {}", stays(stuck[0])), -1).notes(common.into_iter().chain(last));
    }

    view.brief = brief(ram, &changes, Some(item));
    if single {
        let c = &changes[0];
        let old = worn(c.slot);
        let same = old.is_some_and(|old| old.id == id);
        let (text, tone) = with_curse(c.answer(), item);
        if item.kind == WEAPON {
            common.push(BEFORE_ARMOR.into());
        }
        common.push(c.per_blow());
        if let Some(old) = old.filter(|_| !same && tone >= 0) {
            common.push(format!("{} comes off: a shop pays {} for it", old.name, old.sells_for()));
            if view.table.short && gold + i64::from(old.sells_for()) >= price {
                common.push("Sold first, it would pay for this".into());
            }
        }
        if members.len() > 1 {
            view.table.sub += &format!(" for {}", name(c.slot));
        }
        view.heads = if gear { vec![old.map_or("Nothing", |old| &old.name).into(), item.name.clone()] } else { vec!["Now".into(), "With it".into()] };
        view.table.rows = c.rows(cart, item.kind);
        let (text, tone) = if same { ("The same as the one worn".into(), 0) } else { (text, tone) };
        return view.says(text, tone).notes(common.into_iter().chain(last));
    }
    let armour = item.kind != WEAPON;
    let most = changes.iter().map(|c| c.gain(armour)).max().unwrap_or(0);
    let best: Vec<&Change> = changes.iter().filter(|c| c.gain(armour) == most).collect();
    let (first, tone) = best[0].answer();
    let text = first[..1].to_lowercase() + &first[1..];
    // A shield or an armour that changes the blows too gets a column for them.
    let side = armour && changes.iter().any(|c| c.now.attack != c.after.attack);
    let alike = best.iter().all(|c| c.answer().0 == first);
    let who = if best.len() == party(ram).len() { "Everyone".into() } else { list(&best.iter().map(|c| name(c.slot)).collect::<Vec<_>>()) };
    let gains = if alike {
        text
    } else {
        format!("{}, {} damage a blow", text.split(',').next().unwrap_or(""), if tone > 0 { "and more" } else { "but less" })
    };
    let said = if most > 0 || tone > 0 { (format!("{who}: {gains}"), tone) } else { ("No one gains by it".into(), if most < 0 { -1 } else { 0 }) };
    let (text, tone) = with_curse(said, item);
    let row = |c: &Change| {
        let mut cells = if armour {
            vec![figure(c.now.defense, c.after.defense), figure(half(c.now.defense), half(c.after.defense))]
        } else {
            vec![figure(c.now.attack, c.after.attack)]
        };
        if !armour || side {
            cells.push(c.harm_cell());
        }
        CompareRow { label: name(c.slot), cells, ..CompareRow::default() }
    };
    view.table.layout = "many";
    view.table.rows = changes.iter().map(row).collect();
    let mut heads = if armour { vec![DEFENSE_FACTOR, BLOCKS] } else { vec![ATTACK_FACTOR] };
    if !armour || side {
        heads.push(HARM);
    }
    view.heads = heads.into_iter().map(String::from).collect();
    if !armour {
        common.push(BEFORE_ARMOR.into());
    }
    common.extend(changes.iter().map(Change::per_blow).find(|words| !words.is_empty()));
    common.extend(stuck.iter().map(|&slot| format!("{}: the {}", name(slot), stays(slot))));
    view.says(text, tone).notes(common.into_iter().chain(last))
}

/// A piece of someone's at the counter: the price given and what goes with it.
fn sale(ram: &[u8], cart: &Cart, slot: i32, place: usize) -> Option<SitdCompare> {
    let bag = bag_of(ram, slot);
    let b = *bag.get(place)?;
    let item = cart.item(b)?;
    let gain = item.sells_for();
    let worn = b & WORN != 0;
    let kind = KINDS.get(item.kind as usize).unwrap_or(&"Item");
    let mut view = SitdCompare::new("sell", &item.name, format!("{kind} of {}", name_of(ram, slot)));
    if worn && item.cursed {
        return Some(view.says("Cursed: no shop takes it while it is worn", -1));
    }
    view.table.price = format!("+{gain} gold");
    view.table.purse = format!("{} then", i64::from(ram.u32(GOLD_ADDR)) + i64::from(gain));
    let note = if item.is_gear() && !cart.is_listed(item.id) {
        let shop = if item.kind == WEAPON { "weapon shop" } else { "Armorer" };
        format!("Rare: the {shop} then has it under Deals, for {}", item.price)
    } else {
        format!("Bought again it costs {}", item.price)
    };
    if !worn && !item.works_unworn() {
        return Some(view.says("Not worn: no figure changes", 0).notes([note]));
    }
    let c = change(ram, cart, slot, &bag, &without(&bag, place));
    view.heads = vec!["Now".into(), "Without it".into()];
    view.table.rows = c.rows(cart, item.kind);
    let (text, tone) = c.answer();
    let notes = [c.per_blow(), note];
    view.brief = brief(ram, &[c], None);
    Some(view.says(text, tone).notes(notes))
}

/// The Equip page: the line under the cursor against what is worn of that kind.
fn equip_page(ram: &[u8], cart: &Cart, kind: i32) -> Option<SitdCompare> {
    let slot = ram.u16(PAGE_WHO);
    if slot > 2 || ram.u8(PAGE_STEP) != kind {
        return None;
    }
    // The page wears each piece for a moment to write its own figures: its copy of the bag is steady.
    let bag = bag_at(ram, PAGE_BAG);
    let line = (ram.u8(PAGE_IN_BAG) != 0).then(|| ram.u16(PAGE_LINE) >> 1);
    let item = match line {
        Some(line) => Some(cart.item(*bag.get(line as usize)?).filter(|item| item.kind == kind)?),
        None => None,
    };
    let old = worn_of(cart, &bag, kind);
    let what = KINDS[kind as usize];
    let title = item.map_or("Nothing", |item| &item.name);
    let mut view = SitdCompare::new("equip", title, what.into());
    view.table.price = name_of(ram, slot);
    let nothing = Rect { x: 18, y: 178, width: 108, height: 36 };
    view.place = Some(match line {
        Some(line) => ListPlace {
            row: Rect { x: 142, y: 16 + line * 24, width: 96, height: 24 },
            list: Rect { x: 130, y: 8, width: 116, height: 208 },
        },
        None => ListPlace { row: nothing, list: nothing },
    });
    let mut notes = item.map_or(Vec::new(), |item| traits(cart, item, false));
    if kind == WEAPON {
        notes.push(BEFORE_ARMOR.into());
    }
    let id = item.map(|item| item.id);
    let heads = vec![old.map_or("Nothing", |old| &old.name).into(), title.into()];
    if let Some(old) = old.filter(|old| old.cursed && Some(old.id) != id) {
        view.heads = heads;
        return Some(view.says(format!("The {} worn is cursed and stays on", old.name), -1));
    }
    if item.is_none() && old.is_none() {
        let some = bag.iter().filter_map(|&b| cart.item(b)).any(|item| item.kind == kind && item.who >> slot & 1 != 0);
        let words = format!("No {} {}", what.to_lowercase(), if some { "worn" } else { "to put on" });
        return Some(view.says(words, 0).notes(notes));
    }
    view.heads = heads;
    let c = change(ram, cart, slot, &bag, &put_on(cart, &bag, kind, id));
    let (text, tone) = match item {
        None => c.answer(),
        Some(_) if id == old.map(|old| old.id) => ("Worn now".into(), 0),
        Some(item) => with_curse(c.answer(), item),
    };
    view.table.rows = c.rows(cart, kind);
    notes.push(c.per_blow());
    view.brief = brief(ram, &[c], item);
    Some(view.says(text, tone).notes(notes))
}

/// What the game asks right now, or none away from a counter and the Equip page.
pub fn compare_view(ram: &[u8], cart: &Cart) -> Option<SitdCompare> {
    let inner = ram.address(INNER);
    if let Some(step) = EQUIP_STEPS.iter().position(|&at| at == inner) {
        return equip_page(ram, cart, step as i32);
    }
    let at = ram.address(STEP);
    if ram.address(TOWN) != IN_TOWN || !(SHOP_CODE[0]..=SHOP_CODE[1]).contains(&at) {
        return None;
    }
    Some(counter(ram, cart, inner).unwrap_or_else(|| idle(ram, cart)))
}

fn counter(ram: &[u8], cart: &Cart, inner: i32) -> Option<SitdCompare> {
    let deeper = ram.address(DEEPER);
    let (who, chosen) = (ram.u16(CHOSEN_WHO), ram.u16(CHOSEN));
    if let Some(kind) = LISTS.get(inner).filter(|_| deeper == LIST_OPEN) {
        let (cursor, many) = (ram.u16(CURSOR), ram.u8(LIST_COUNT));
        let id = ram.u8((ram.address(LIST) & 0xffff) + cursor) & 0x7f;
        if cursor >= many || many > 7 || id >= ITEM_COUNT {
            return None;
        }
        let place = ListPlace {
            row: Rect { x: 50 + 24 * cursor, y: 100, width: 24, height: 36 },
            list: Rect { x: 48, y: 100, width: 24 * many + 4, height: 36 },
        };
        return Some(SitdCompare { place: Some(place), ..offer(ram, cart, id, kind, None) });
    }
    if let Some(kind) = PICKED.get(inner).filter(|_| !PICKED_DONE.contains(&deeper) && chosen < ITEM_COUNT) {
        return Some(offer(ram, cart, chosen, kind, None));
    }
    if inner == ORDER && ORDER_ASKED.contains(&deeper) && chosen < ITEM_COUNT && who < 3 {
        return Some(offer(ram, cart, chosen, "order", Some(who)));
    }
    if inner == SELLING && deeper == SELL_PICK && ram.address(SELL_BAG) == SELL_BAG_OPEN {
        let owner = ram.address(SELL_BAG + 4);
        return if (0..3).contains(&owner) { sale(ram, cart, owner, (ram.u16(LIST) >> 1) as usize) } else { None };
    }
    if SELL_ASKED.contains(&inner) && who < 3 {
        return sale(ram, cart, who, ram.u16(CHOSEN_SLOT) as usize);
    }
    None
}

/// At the counter with nothing under the cursor: the money, so that the page stays while the player is in the shop; at the
/// orders counter with a DARK BLOCK in a bag, what it would be made into.
fn idle(ram: &[u8], cart: &Cart) -> SitdCompare {
    let shop = cart.rom.u8(ram.address(SHOP));
    let dark = shop == ORDERS && party(ram).into_iter().any(|slot| bag_of(ram, slot).contains(&DARK_BLOCK));
    let mut view = SitdCompare::new("idle", SHOP_NAMES.get(shop as usize).unwrap_or(&"Shop"), String::new());
    view.table.price = format!("{} gold", ram.u32(GOLD_ADDR));
    if dark {
        view.says(DARK_ONLY, -1).notes([format!("They cost {}", dark_prices(cart))])
    } else {
        view.says("Pick a piece to compare it", 0).notes(["A shop pays three quarters of a piece's price".into()])
    }
}

/// A member at one moment, for what a level adds.
#[derive(Clone)]
struct Standing {
    level: i32,
    exp: u32,
    /// In the order of `LEVEL_LABELS`.
    figures: [i32; 7],
    spells: [i32; SPELL_COUNT as usize],
}

fn standing(ram: &[u8], slot: i32) -> Standing {
    let at = |base: i32| ram.u16(base + slot * 2);
    Standing {
        level: at(LEVEL_ADDR),
        exp: ram.u32(EXP_ADDR + slot * 4),
        figures: [HP_MAX_ADDR, MP_MAX_ADDR, BASE_ATTACK, DEFENSE, SPEED, LUCK, IQ].map(at),
        // Milo's nine places, then Pyra's eleven.
        spells: std::array::from_fn(|i| if slot > 0 && (i < 9) == (slot == 1) { ram.u8(SPELLS + i as i32) } else { 0 }),
    }
}

struct Look {
    place: [i32; 4],
    members: BTreeMap<i32, Standing>,
    held: [i32; 0x80],
}

/// Watches the labyrinth for a piece found and a level gained; each shows until the party walks on.
#[derive(Default)]
pub struct GainWatch {
    last: Option<Look>,
    levels: BTreeMap<i32, Standing>,
    piece: Option<i32>,
    until: Option<u64>,
}

impl GainWatch {
    /// Time jumped, or another place: what was seen before says nothing of now.
    pub fn clear(&mut self) {
        *self = GainWatch::default();
    }

    fn drop(&mut self) {
        *self = GainWatch { last: self.last.take(), ..GainWatch::default() };
    }

    pub fn look(&mut self, frame: u64, ram: &[u8], cart: &Cart) -> Option<SitdCompare> {
        if ram.u16(SCENE_MODE) != DUNGEON_MODE || ram.u16(HP_MAX_ADDR) == 0 {
            self.clear();
            return None;
        }
        let members: BTreeMap<i32, Standing> = party(ram).into_iter().map(|slot| (slot, standing(ram, slot))).collect();
        let mut held = [0; 0x80];
        for b in members.keys().flat_map(|&slot| bag_of(ram, slot)) {
            held[(b & 0x7f) as usize] += 1;
        }
        let place = [FLOOR_ADDR, POS_X_ADDR, POS_Y_ADDR, FACING_ADDR].map(|at| ram.u8(at));
        let last = self.last.replace(Look { place, members: members.clone(), held })?;
        if last.members.len() != members.len() {
            return None;
        }
        if last.place != place {
            self.drop();
        }
        for (slot, now) in &members {
            let Some(before) = last.members.get(slot).filter(|b| now.level > b.level && b.level != 0 && now.exp >= b.exp) else { continue };
            self.levels.entry(*slot).or_insert(before.clone());
            (self.piece, self.until) = (None, None);
        }
        let counts = |id: i32| cart.item(id).is_some_and(|item| item.is_gear() || item.works_unworn());
        let gained = (0..ITEM_COUNT).find(|&id| held[id as usize] > last.held[id as usize] && counts(id));
        if gained.is_some() {
            self.drop();
            self.piece = gained;
        }
        if self.levels.is_empty() && self.piece.is_none() {
            return None;
        }
        if FREE_WALK.contains(&ram.address(TOWN)) && frame > *self.until.get_or_insert(frame + FREE_FRAMES as u64) {
            self.drop();
        }
        if !self.levels.is_empty() {
            return Some(level_view(ram, cart, &self.levels, &members));
        }
        // Put on, given to the shop or thrown away: the choice is made.
        let piece = self.piece.filter(|id| party(ram).into_iter().any(|slot| bag_of(ram, slot).contains(id)))?;
        Some(offer(ram, cart, piece, "found", None))
    }
}

fn level_view(ram: &[u8], cart: &Cart, from: &BTreeMap<i32, Standing>, now: &BTreeMap<i32, Standing>) -> SitdCompare {
    let pairs: Vec<(String, &Standing, &Standing)> = from.iter().map(|(slot, before)| (name_of(ram, *slot), before, &now[slot])).collect();
    let learnt = |(name, before, after): &(String, &Standing, &Standing)| {
        let more = (0..SPELL_COUNT as usize).filter(|&i| after.spells[i] > before.spells[i]);
        let spells: Vec<String> = more.map(|i| format!("{} {}", cart.spell(cart.rom.u8(SPELL_IDS + i as i32)), after.spells[i])).collect();
        (!spells.is_empty()).then(|| format!("{name} learnt {}", list(&spells)))
    };
    let learnt: Vec<String> = pairs.iter().filter_map(learnt).collect();
    let mut view = SitdCompare::new("level", "Levels gained", String::new());
    let verdict = if let [(name, before, after)] = &pairs[..] {
        view.table.title = name.clone();
        view.table.sub = format!("Level {} to {}", before.level, after.level);
        view.heads = vec!["Before".into(), "Now".into()];
        let shown = LEVEL_LABELS.iter().zip(before.figures.into_iter().zip(after.figures)).filter(|(_, (a, b))| *a != 0 || *b != 0);
        view.table.rows = shown.map(|(label, (a, b))| CompareRow { label: label.to_string(), cells: vec![figure(a, b)], ..CompareRow::default() }).collect();
        let up = half(after.figures[2]) - half(before.figures[2]);
        let health = format!("{} more hit points", after.figures[0] - before.figures[0]);
        learnt.first().cloned().unwrap_or(if up > 0 { format!("{up} more damage a blow, {health}") } else { health })
    } else {
        let levels = pairs.iter().map(|(name, before, after)| format!("{name} {} to {}", before.level, after.level));
        view.table.sub = levels.collect::<Vec<_>>().join(", ");
        view.table.layout = "many";
        view.heads = LEVEL_LABELS[..4].iter().map(|l| l.to_string()).collect();
        let cells = |before: &Standing, after: &Standing| (0..4).map(|i| figure(before.figures[i], after.figures[i])).collect();
        view.table.rows = pairs.iter().map(|(name, before, after)| CompareRow { label: name.clone(), cells: cells(before, after), ..CompareRow::default() }).collect();
        let names: Vec<String> = pairs.iter().map(|p| p.0.clone()).collect();
        if learnt.is_empty() { format!("{} grew stronger", list(&names)) } else { learnt.join(", ") }
    };
    view.says(verdict, 1).notes(["As on the Status page".into()])
}
