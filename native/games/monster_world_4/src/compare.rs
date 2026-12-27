// SPDX-License-Identifier: GPL-3.0-only
//! What a purchase really changes: the piece under the arrow at a trader's stands against the one Asha has on, and a heart
//! machine's jars against the hearts she has lost. Worked out from the cartridge's own tables, as the game does it: $29778
//! when a piece is put on, $018578 at every stroke, $011048 at every hit, $655A when her last heart is gone.
//!
//! The game's shops give a number for strength, defence or endurance. That hides which strokes are special, which attacks a
//! shield stops, and that new armour brings room for hearts but no hearts.

use crate::goals::{has_flag, HAS_MEDICINE};
use crate::names::Names;
use crate::status::{can_nurse, ARMOUR, BLUE, GOLD, HEARTS, ROOM_FOR, SHIELD, SWORD};
use mdpages::beside::{self, Helper, Rect};
use shared::comparetable::{CompareCell, CompareRow, CompareTable};
use shared::Bytes;

/// Tables in the cartridge, a byte for each of eight pieces.
const STROKE: i32 = 0x297d4;
const SPECIAL: i32 = 0x297dc;
const SPECIAL_EVERY: i32 = 0x297e4;
const FENDS_EVERY: i32 = 0x297ec;
const STOPS: i32 = 0x297f4;
const RED_HEARTS: i32 = 0x29806;
/// After so many foes beaten with one sword its special stroke comes every third time ($1EAC counts, $29790 asks).
const FOES: i32 = 100;
const FULL_EVERY: i32 = 3;
/// What a heart machine's jars cost and hold, by the numbers in its record.
const JAR_GOLD: i32 = 0x28bb8;
const JAR_HEARTS: i32 = 0x28bbe;

const MEDICINE: i32 = 0x1c;
const NOTHING: i32 = 0xff;

/// What Asha is busy with.
const BUSY: i32 = 0xcc92;
const TALK: i32 = 2;
const MACHINE: i32 = 15;
/// The full screen opened last. It stays after the screen is gone.
const SCREEN: i32 = 0xde0d;
const SHOP_SCREEN: i32 = 10;
/// The place in the trader's script just past its command to open the stands; then the stands, an object and a price each.
const SCRIPT: i32 = 0xdaf4;
const STANDS: i32 = 0xdaf8;
const ARROW: i32 = 0xdb04;
/// The machine Asha stands at, the machines' records, the record of the jars shown, and the hand's place: 0, 2 or 4.
const AT: i32 = 0xda72;
const RECORDS: i32 = 0xbb76;
const JARS: i32 = 0xddd8;
const HAND: i32 = 0xdddc;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    /// A piece on offer.
    Buy,
    /// Hers already.
    Worn,
    /// All the stands.
    Look,
    /// A heart machine.
    Jar,
}

impl say::Say for Kind {
    fn say(&self, at: &str, out: &mut String) {
        ["buy", "worn", "look", "jar"][*self as usize].say(at, out);
    }
}

/// A change in a few words, and whether it is for the better.
#[derive(Clone, Debug, PartialEq)]
pub struct Note {
    pub text: String,
    pub dir: i32,
}
say::fields!(Note { text, dir });

fn note(text: impl Into<String>, dir: i32) -> Note {
    Note { text: text.into(), dir }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Choice {
    pub kind: Kind,
    pub table: CompareTable,
    pub brief: Vec<Note>,
    /// The few words for a box beside the game, where the arrow is at something for sale.
    pub helper: Option<Helper>,
}

/// The stands down to the arrow under them, and what the box must leave clear there: all but the bottom left corner, left
/// of Exit.
const STANDS_ROW: Rect = Rect::new(0, 80, 256, 94);
const STANDS_CLEAR: [Rect; 2] = [Rect::new(0, 0, 256, 174), Rect::new(146, 174, 110, 50)];
/// The same for a machine's jars: only its foot is free.
const MACHINE_CLEAR: Rect = Rect::new(0, 0, 256, 210);

impl say::Say for Choice {
    fn say(&self, at: &str, out: &mut String) {
        let mut fields = self.table.fields();
        fields.extend([("kind".into(), &self.kind as &dyn say::Say), ("brief".into(), &self.brief)]);
        say::named(fields, at, out);
    }
}

/// What a comparison needs to know of Asha.
struct Worn {
    sword: i32,
    shield: i32,
    armour: i32,
    /// Foes beaten with this sword.
    foes: i32,
    hearts: i32,
    blue: i32,
    medicine: bool,
    nurse: bool,
    /// Pieces she has had, a bit each: swords, shields, armour.
    owned: [i32; 3],
    gold: i32,
}

impl Worn {
    fn read(ram: &[u8]) -> Worn {
        Worn {
            sword: ram.u8(SWORD),
            shield: ram.u8(SHIELD),
            armour: ram.u8(ARMOUR),
            foes: ram.u8(0xde29),
            hearts: ram.u16(HEARTS),
            blue: ram.u16(BLUE),
            medicine: ram.u8(HAS_MEDICINE) != 0,
            nurse: can_nurse(ram),
            owned: [0xde16, 0xde17, 0xde18].map(|at| ram.u8(at)),
            gold: ram.address(GOLD),
        }
    }

    fn has_on(&self, item: i32) -> bool {
        [self.sword, self.shield, self.armour].contains(&item) || item == MEDICINE && self.medicine
    }
}

fn cell(now: impl ToString, after: impl ToString, dir: i32) -> CompareCell {
    CompareCell { now: now.to_string(), after: after.to_string(), dir, plain: None }
}

fn row(label: &str, cell: CompareCell) -> CompareRow {
    CompareRow { label: label.into(), what: None, cells: vec![cell], on: None }
}

fn number(label: &str, now: i32, after: i32) -> CompareRow {
    row(label, cell(now, after, (after - now).signum()))
}

fn list(words: &[&str], last: &str) -> String {
    match words {
        [] => String::new(),
        [one] => one.to_string(),
        [first @ .., end] => format!("{} {last} {end}", first.join(", ")),
    }
}

fn ordinal(n: i32) -> String {
    format!("{n}{}", ["th", "th", "nd", "rd"].get(n as usize).unwrap_or(&"th"))
}

fn hearts(n: i32) -> String {
    format!("{n} {}", if n == 1 { "heart" } else { "hearts" })
}

fn capital(words: &str) -> String {
    let mut letters = words.chars();
    letters.next().map_or(String::new(), |first| first.to_uppercase().chain(letters).collect())
}

/// How often something comes, given that it is every `n`th time; 0 is never.
fn often(n: i32) -> String {
    if n == 0 { "never".into() } else { format!("every {}", ordinal(n)) }
}

fn compare_often(now: i32, after: i32) -> i32 {
    let worth = |n: i32| if n == 0 { i32::MAX } else { n };
    (worth(now) > worth(after)) as i32 - (worth(now) < worth(after)) as i32
}

struct Answer {
    rows: Vec<CompareRow>,
    verdict: String,
    tone: i32,
    notes: Vec<String>,
    brief: Vec<Note>,
}

/// Fifteen strokes hold a whole number of threes and of fives.
const ROUND: i32 = 15;

struct Sword {
    stroke: i32,
    special: i32,
    every: i32,
    /// The harm of `ROUND` strokes.
    total: i32,
}

impl Sword {
    fn read(rom: &[u8], n: i32, foes: i32) -> Sword {
        let [stroke, special, every] = [STROKE, SPECIAL, SPECIAL_EVERY].map(|table| rom.u8(table + n));
        let every = if every != 0 && foes >= FOES { FULL_EVERY } else { every };
        let specials = if every == 0 { 0 } else { ROUND / every };
        Sword { stroke, special, every, total: (ROUND - specials) * stroke + specials * special }
    }

    fn special(&self) -> i32 {
        if self.every == 0 { 0 } else { self.special }
    }

    /// With two places after the point at most, so that who works out the share from 1.33 and 2 finds the same.
    fn average(&self) -> f64 {
        (f64::from(self.total) / f64::from(ROUND) * 100.0).round() / 100.0
    }
}

fn sword_answer(rom: &[u8], w: &Worn, item: i32, old: &str) -> Answer {
    let (now, after) = (Sword::read(rom, w.sword, w.foes), Sword::read(rom, item, 0));
    let tone = (after.total - now.total).signum();
    let times = f64::from(after.total) / f64::from(now.total);
    let share = (f64::from((after.total - now.total).abs()) / f64::from(now.total) * 100.0).round();
    let amount = match tone {
        _ if times >= 3.0 => format!("{} times the harm", (times * 10.0).round() / 10.0),
        _ if times == 2.0 => "Twice the harm".into(),
        1 => format!("{share}% more harm"),
        -1 => format!("{share}% less harm"),
        _ => "The same harm".into(),
    };
    let every = ordinal(after.every);
    let mostly_weaker = after.stroke < now.stroke && tone >= 0;
    let verdict = match tone {
        _ if mostly_weaker => format!(
            "{amount} in all, but every {every} stroke does {}, the others only {}: foes that fell at one blow may take several.",
            after.special, after.stroke
        ),
        1 if after.stroke == now.stroke => {
            format!("{amount}: strokes as before, but every {every} does {} instead of {}.", after.special, after.stroke)
        }
        1 => format!("{amount}: tougher foes fall in fewer strokes."),
        -1 => format!("{amount}: tougher foes take more strokes to fell."),
        _ => format!("{amount}."),
    };
    let mut notes = Vec::new();
    if after.every != 0 {
        let (all, most) = (after.every, after.every - 1);
        notes.push(format!("Of {all} strokes {most} do {} and one does {}. Misses count too.", after.stroke, after.special));
        notes.push(format!("After {FOES} foes: every {} stroke is special.", ordinal(FULL_EVERY)));
    }
    if now.every != 0 && w.foes != 0 {
        notes.push(format!("The {} foes beaten with {old} no longer count.", w.foes));
    }
    let special = |s: &Sword| if s.special() == 0 { "none".into() } else { s.special().to_string() };
    let mut brief = vec![note(amount[..1].to_lowercase() + &amount[1..], tone)];
    if mostly_weaker {
        brief.push(note("most strokes weaker", -1));
    }
    Answer {
        rows: vec![
            number("Harm of a stroke", now.stroke, after.stroke),
            row("Special stroke", cell(special(&now), special(&after), (after.special() - now.special()).signum())),
            row("It comes", cell(often(now.every), often(after.every), compare_often(now.every, after.every))),
            row("Average stroke", cell(now.average(), after.average(), tone)),
        ],
        verdict,
        tone,
        notes,
        brief,
    }
}

/// The kinds of attack that a shield can stop, by the game's bits, and where the three elements were met.
const KINDS: [(i32, &str, &str, &str); 4] = [
    (0x02, "Ordinary", "ordinary", ""),
    (0x04, "Fire", "fire", "from Altar Road on"),
    (0x08, "Thunder", "thunder", "at the Stream Sanctuary and the Sky Castle"),
    (0x10, "Ice", "ice", "in the Ice Pyramid"),
];

fn shield_answer(rom: &[u8], w: &Worn, item: i32) -> Answer {
    struct Stops {
        label: &'static str,
        word: &'static str,
        met: &'static str,
        now: i32,
        after: i32,
        dir: i32,
    }
    let every = |shield: i32, bit: i32| if rom.u8(STOPS + shield - 8) & bit != 0 { rom.u8(FENDS_EVERY + shield - 8) } else { 0 };
    let kinds = KINDS.map(|(bit, label, word, met)| {
        let (now, after) = (every(w.shield, bit), every(item, bit));
        Stops { label, word, met, now, after, dir: compare_often(now, after) }
    });
    let those = |which: &dyn Fn(&Stops) -> bool| kinds.iter().filter(|k| which(k)).collect::<Vec<_>>();
    let words = |of: &[&Stops], last: &str| list(&of.iter().map(|k| k.word).collect::<Vec<_>>(), last);
    let up = those(&|k| k.dir > 0);
    let lost = those(&|k| k.dir < 0 && k.after == 0);
    let slower = those(&|k| k.dir < 0 && k.after != 0);
    let mut drawback = Vec::new();
    if !lost.is_empty() {
        drawback.push(format!("{} attacks then always cost a heart", words(&lost, "and")));
    }
    if let [first, ..] = slower[..] {
        drawback.push(format!("of {} attacks only every {}, not every {}", words(&slower, "and"), ordinal(first.after), ordinal(first.now)));
    }
    let gain = up.first().map(|first| format!("every {} {} attack costs no heart", ordinal(first.after), words(&up, "or")));
    let tone = i32::from(!up.is_empty()) - i32::from(!drawback.is_empty());
    let drawback = Some(drawback.join("; ")).filter(|words| !words.is_empty());
    let verdict = match (gain, drawback) {
        (Some(gain), Some(drawback)) => format!("{gain}. But {drawback}."),
        (one, other) => format!("{}.", one.or(other).unwrap_or("it stops the same".into())),
    };
    let ordinary = if kinds[0].now != 0 || kinds[0].after != 0 { " Ordinary: no fire, thunder or ice." } else { "" };
    let mut notes = vec![format!("The shield does this by itself, but not while she strikes or holds it up (Down).{ordinary}")];
    let met = up.iter().filter(|k| !k.met.is_empty()).enumerate();
    let met: Vec<String> = met.map(|(i, k)| format!("{} {}{}", k.word, if i == 0 { "is met " } else { "" }, k.met)).collect();
    if !met.is_empty() {
        notes.push(format!("{}.", capital(&met.join("; "))));
    }
    let mut brief = Vec::new();
    if !up.is_empty() {
        brief.push(note(format!("stops {}", words(&up, "and")), 1));
    }
    if !lost.is_empty() {
        brief.push(note(format!("not {}", words(&lost, "and")), -1));
    } else if !slower.is_empty() {
        brief.push(note(format!("{} less often", words(&slower, "and")), -1));
    }
    let rows = kinds.iter().map(|k| row(k.label, cell(often(k.now), often(k.after), k.dir))).collect();
    Answer { rows, verdict: capital(&verdict), tone, notes, brief }
}

fn armour_answer(rom: &[u8], w: &Worn, item: i32) -> Answer {
    let room = |armour: i32| rom.u8(RED_HEARTS + armour - 16) + w.blue;
    let (now, after) = (room(w.armour), room(item));
    let left = w.hearts.min(after);
    let (more, lost) = (after - now, w.hearts - left);
    let verdict = match more {
        1.. => format!("Room for {more} more: once filled, she takes {more} more hits before she falls."),
        0 => "Room for as many hearts as before.".into(),
        _ => {
            let sooner = if more == -1 { "a hit".into() } else { format!("{} hits", -more) };
            let goes = if lost == 1 { "goes" } else { "go" };
            let at_once = if lost != 0 { format!(", and {} {goes} at once", hearts(lost)) } else { String::new() };
            format!("Room for {} fewer: she falls {sooner} sooner{at_once}.", -more)
        }
    };
    let empty = "The new places come empty: hearts found, or a heart machine, fill them.";
    Answer {
        rows: vec![number("Room for hearts", now, after), number("Hearts she has", w.hearts, left)],
        verdict,
        tone: more.signum(),
        notes: if more > 0 { vec![empty.into()] } else { Vec::new() },
        brief: vec![note(format!("room for {now} to {after}"), more.signum())],
    }
}

fn medicine_answer(rom: &[u8], w: &Worn) -> Answer {
    let room = rom.u8(RED_HEARTS + w.armour - 16) + w.blue;
    let good = i32::from(w.nurse);
    let (verdict, brief) = if w.nurse {
        let words = format!("When her last heart goes, Pepelogoo gives it to her: she gets up once, with all {}.", hearts(room));
        (words, "gets her up once")
    } else {
        ("No use just now: Pepelogoo gives it to her, and cannot at the moment.".into(), "no use just now")
    };
    Answer {
        rows: vec![row("Medicine", cell("none", 1, good))],
        verdict,
        tone: good,
        notes: vec!["Only one is carried at a time.".into()],
        brief: vec![note(brief, good)],
    }
}

fn heads() -> Vec<String> {
    vec!["Now".into(), "After".into()]
}

/// What is left in her purse, or missing.
fn purse(w: &Worn, price: i32) -> String {
    if price > w.gold { format!("{} short", price - w.gold) } else { format!("{} left", w.gold - price) }
}

/// What having this piece instead of the one she has on would change; none when she has it on.
fn offer(rom: &[u8], names: &Names, w: &Worn, item: i32, price: i32) -> Option<Choice> {
    if w.has_on(item) || item >= 24 && item != MEDICINE {
        return None;
    }
    let old = names.of([w.sword, w.shield, w.armour, 0][item as usize >> 3]);
    let mut answer = match item {
        MEDICINE => medicine_answer(rom, w),
        0..=7 => sword_answer(rom, w, item, &old),
        8..=15 => shield_answer(rom, w, item),
        _ => armour_answer(rom, w, item),
    };
    if item != MEDICINE {
        // Any trader who still has a piece given up asks 100 gold for it, as for this one.
        let was_hers = w.owned[item as usize >> 3] >> (item & 7) & 1 != 0;
        answer.notes.push(if was_hers {
            format!("It was hers before: only {price} gold.")
        } else {
            format!("{old} is given up. Back from a trader: 100 gold.")
        });
    }
    let table = CompareTable {
        title: names.of(item),
        sub: if item == MEDICINE { String::new() } else { format!("in place of {old}") },
        price: format!("{price} gold"),
        purse: purse(w, price),
        short: price > w.gold,
        layout: "one",
        heads: heads(),
        rows: answer.rows,
        verdict: answer.verdict,
        tone: answer.tone,
        notes: answer.notes,
    };
    Some(Choice { kind: Kind::Buy, table, brief: answer.brief, helper: None })
}

fn boxed(choice: &Choice, row: Rect, clear: &[Rect]) -> Option<Helper> {
    let note = |n: &Note| beside::Note { text: n.text.clone(), dir: n.dir, arrow: n.dir != 0 };
    let line = (choice.table.title.clone(), choice.brief.iter().map(note).collect());
    (!choice.brief.is_empty()).then(|| Helper { row, clear: clear.to_vec(), lines: vec![line] })
}

fn plain(kind: Kind, title: String, verdict: &str) -> Choice {
    let table = CompareTable { title, verdict: verdict.into(), layout: "one", ..CompareTable::default() };
    Choice { kind, table, brief: Vec::new(), helper: None }
}

/// The trader's stands while they are on the screen.
fn stands(rom: &[u8], ram: &[u8], names: &Names) -> Option<Choice> {
    if ram.u8(BUSY) != TALK || ram.u8(SCREEN) != SHOP_SCREEN {
        return None;
    }
    // The script waits at its own command while the stands are open; bought or left, it goes on. With every piece hers it
    // never opened them, and only the stands themselves say so.
    let script = ram.address(SCRIPT);
    if script < 2 || script + 3 > rom.len() as i32 || rom.u16(script - 2) != 0xbf1b {
        return None;
    }
    let is_open = |i: i32| ram.u16(STANDS + 4 * i) < 0x8000;
    let price = |i: i32| ram.u16(STANDS + 4 * i + 2);
    if !(0..3).any(is_open) {
        return None;
    }
    let w = Worn::read(ram);
    let at = ram.u16(ARROW);
    let item = if at < 3 { rom.u8(script + at) } else { NOTHING };
    if item != NOTHING {
        let words = if is_open(at) { "Bought: it is hers now." } else { "Hers already: the stand is empty." };
        let offered = is_open(at).then(|| offer(rom, names, &w, item, price(at))).flatten();
        let offered = offered.map(|c| Choice { helper: boxed(&c, STANDS_ROW, &STANDS_CLEAR), ..c });
        return Some(offered.unwrap_or_else(|| plain(Kind::Worn, names.of(item), words)));
    }
    // The arrow is at Exit, or at a stand without a piece: all of them at once.
    let each = |i: i32| {
        let Choice { table, brief, .. } = offer(rom, names, &w, rom.u8(script + i), price(i)).filter(|_| is_open(i))?;
        let words = brief.into_iter().map(|b| b.text).collect::<Vec<_>>().join(", ");
        let what = if table.short { format!("{}, {}", table.price, table.purse) } else { table.price };
        let cell = cell("", if words.is_empty() { "no change" } else { &words }, table.tone);
        Some(CompareRow { what: Some(what), ..row(&table.title, cell) })
    };
    let rows: Vec<CompareRow> = (0..3).filter_map(each).collect();
    if rows.is_empty() {
        return None;
    }
    let mut all = plain(Kind::Look, "On the stands".into(), "Put the arrow at a piece for all it changes.");
    all.table.purse = format!("{} gold", w.gold);
    all.table.rows = rows;
    Some(all)
}

/// A heart machine's jars while it is on the screen.
fn machine(rom: &[u8], ram: &[u8]) -> Option<Choice> {
    if ram.u8(BUSY) != MACHINE {
        return None;
    }
    let jars = ram.address(JARS);
    // On the way to a machine the last one's record is still there: it must be the one she stands at.
    if jars <= 0 || jars + 12 > rom.len() as i32 || jars != ram.address(RECORDS + ram.u16(AT)) {
        return None;
    }
    let at = ram.u16(HAND) >> 1;
    if at > 2 {
        return None;
    }
    struct Jar {
        sold: bool,
        hearts: i32,
        gold: i32,
    }
    let read = |i: i32| {
        let jar = jars + 4 * i;
        let (flag, holds, costs) = (rom.u16(jar), rom.u8(jar + 2), rom.u8(jar + 3));
        let sold = holds > 2 || costs > 2 || flag < 0x400 && has_flag(ram, flag);
        Jar { sold, hearts: rom.u8(JAR_HEARTS + holds), gold: rom.u16(JAR_GOLD + 2 * costs) }
    };
    let all = [0, 1, 2].map(read);
    let jar = &all[at as usize];
    let w = Worn::read(ram);
    let sub = "Heart machine".to_string();
    if jar.sold {
        let mut empty = plain(Kind::Jar, "Empty jar".into(), "This jar is sold.");
        empty.table.sub = sub;
        return Some(empty);
    }
    let room = ram.u16(ROOM_FOR);
    let filled = |jar: &Jar| room.min(w.hearts + jar.hearts);
    let after = filled(jar);
    let gain = after - w.hearts;
    let wasted = jar.hearts - gain;
    let cheaper = all.iter().filter(|j| !j.sold && j.gold < jar.gold && filled(j) == after).map(|j| j.gold).min();
    let verdict = match cheaper {
        _ if gain == 0 => "Her hearts are full: the machine takes no gold now.".into(),
        Some(gold) => format!("The jar at {gold} gold does the same for her."),
        None if wasted != 0 => format!("It fills her: {} of the {} count.", hearts(gain), jar.hearts),
        None => format!("All {} count: {gain} more {} before she falls.", jar.hearts, if gain == 1 { "hit" } else { "hits" }),
    };
    let brief = match cheaper {
        _ if gain == 0 => "full already".into(),
        Some(gold) => format!("{gold} gold does the same"),
        None => format!("{gain} more"),
    };
    let mut rows = vec![number("Hearts", w.hearts, after), row("Hearts wasted", cell("", wasted, 0))];
    if gain != 0 {
        rows.push(row("Gold a heart", cell("", (f64::from(jar.gold) / f64::from(gain)).round(), 0)));
    }
    let tone = i32::from(gain != 0 && cheaper.is_none());
    let table = CompareTable {
        title: hearts(jar.hearts),
        sub,
        price: format!("{} gold", jar.gold),
        purse: purse(&w, jar.gold),
        short: jar.gold > w.gold,
        layout: "one",
        heads: heads(),
        rows,
        verdict,
        tone,
        notes: vec![format!("She has room for {}.", hearts(room))],
    };
    let jar = Choice { kind: Kind::Jar, table, brief: vec![note(brief, tone)], helper: None };
    let row = Rect::new(24 + 80 * at, 48, 64, 160);
    Some(Choice { helper: boxed(&jar, row, &[MACHINE_CLEAR]), ..jar })
}

impl Choice {
    /// The choice on the console's screen.
    pub fn read(rom: &[u8], ram: &[u8], names: &Names) -> Option<Choice> {
        if ram.u8(0x9f1a) & 0xc0 == 0 {
            return None;
        }
        stands(rom, ram, names).or_else(|| machine(rom, ram))
    }
}
