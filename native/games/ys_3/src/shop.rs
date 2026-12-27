// SPDX-License-Identifier: GPL-3.0-only
//! What a choice changes for Adol, before it is made: a piece at a counter, a square of the Equipment page, a piece
//! found, a level gained. One table and one sentence.

use crate::areas::has;
use crate::cart::*;
use crate::foes::{foes_here, guardian_here, most_blows, off, worst_hit, Foe};
use mdpages::compare::{Cell, Row, Table};
use shared::Bytes;

const SHOP_LIST: i32 = 0xe1fa;
const PAGE_LINE: i32 = 0xe290;
const DOSES: i32 = 0xe2e4;
/// The main program's stack while it waits: return addresses at fixed depths.
const WAITS_IN: i32 = 0xffc8;
const ASKED_BY: i32 = 0xffd0;
const PAGE_WAIT: i32 = 0xffd4;
/// The list routine at $867A, waiting for a press.
const LIST_WAITS: u32 = 0x8732;
/// The medicine list before the serum is made.
const HERB_ONLY: i32 = 0x89c8;
const YES_NO: i32 = 0x879e;
const YES_NO_RECHARGE: i32 = 0x87be;
const RECHARGE_PRICE: i32 = 100;
const HERB: i32 = 20;
const SERUM: i32 = 21;
const MIRROR: i32 = 22;
const AMULET: i32 = 23;
const JEWEL: i32 = 24;
const DOSE: i32 = 32;
const KINDS: [&str; 5] = ["Sword", "Armor", "Shield", "Ring", "Item"];

/// The lists of the two shops by the address that asked for them: the menu's record, and what each line sells after the
/// first.
const LISTS: [(i32, i32, &[i32]); 6] = [
    (0x79e8, 0x883e, &[0, 2]),
    (0x7b2c, 0x8892, &[5, 6, 8]),
    (0x7c94, 0x88f6, &[10, 12, 13]),
    (0x7f44, 0x895a, &[RECHARGE]),
    (0x8156, 0x8a0a, &[HERB, SERUM]),
    (0x825c, 0x8a52, &[MIRROR, AMULET, NECKLACE]),
];
/// The "yes or no" after a line, by the address that asked it.
pub const QUESTIONS: &[(i32, i32)] = &[
    (0x7a56, 0),
    (0x7ac0, 2),
    (0x7ba0, 5),
    (0x7c0e, 6),
    (0x7c7c, 8),
    (0x7d08, 10),
    (0x7d76, 12),
    (0x7de4, 13),
    (0x801e, RECHARGE),
    (0x81c2, HERB),
    (0x8232, SERUM),
    (0x82cc, MIRROR),
    (0x833c, AMULET),
    (0x83ae, NECKLACE),
];

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Buy,
    Equip,
    Found,
    Level,
}

impl say::Say for Kind {
    fn say(&self, at: &str, out: &mut String) {
        match self {
            Kind::Buy => "buy",
            Kind::Equip => "equip",
            Kind::Found => "found",
            Kind::Level => "level",
        }
        .say(at, out);
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}
say::fields!(Rect { x, y, width, height });

/// Where the line under the game's cursor is, and the list's window.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Place {
    pub row: Rect,
    pub list: Rect,
}
say::fields!(Place { row, list });

#[derive(Clone, Debug, PartialEq)]
pub struct Note {
    pub text: String,
    pub dir: i32,
}
say::fields!(Note { text, dir });

/// The change in a few words, for the small box beside the list.
#[derive(Clone, Debug, PartialEq)]
pub struct Brief {
    pub name: String,
    pub notes: Vec<Note>,
}
say::fields!(Brief { name, notes });

#[derive(Clone, Debug, PartialEq)]
pub struct Compare {
    pub kind: Kind,
    pub title: String,
    pub sub: String,
    pub price: String,
    pub purse: String,
    pub short: bool,
    pub heads: Vec<String>,
    pub rows: Vec<Line>,
    pub verdict: String,
    pub tone: i32,
    pub notes: Vec<String>,
    /// None when nothing is listed.
    pub place: Option<Place>,
    pub brief: Vec<Brief>,
}

/// A row of the table: a figure now and after. `now` is empty where only the figure after is known.
#[derive(Clone, Debug, PartialEq)]
pub struct Line {
    pub label: &'static str,
    pub now: String,
    pub after: String,
    pub dir: i32,
}

impl say::Say for Line {
    fn say(&self, at: &str, out: &mut String) {
        struct Figures<'a>(&'a Line);
        impl say::Say for Figures<'_> {
            fn say(&self, at: &str, out: &mut String) {
                let Line { now, after, dir, .. } = self.0;
                let all: [(&str, &dyn say::Say); 3] = [("now", now), ("after", after), ("dir", dir)];
                say::named(all.into_iter().map(|(name, field)| (name.into(), field)).collect(), &format!("{at}[0]"), out);
            }
        }
        let cells = Figures(self);
        say::named(vec![("label".into(), &self.label as &dyn say::Say), ("cells".into(), &cells)], at, out);
    }
}

impl say::Say for Compare {
    fn say(&self, at: &str, out: &mut String) {
        let Compare { kind, title, sub, price, purse, short, heads, rows, verdict, tone, notes, place, brief } = self;
        let all: [(&str, &dyn say::Say); 14] = [
            ("kind", kind), ("title", title), ("sub", sub), ("price", price), ("purse", purse), ("short", short),
            ("layout", &"one"), ("heads", heads), ("rows", rows), ("verdict", verdict), ("tone", tone), ("notes", notes),
            ("place", place), ("brief", brief),
        ];
        say::named(all.into_iter().map(|(name, field)| (name.into(), field)).collect(), at, out);
    }
}

impl Compare {
    fn new(kind: Kind, title: String, sub: String) -> Compare {
        Compare {
            kind,
            title,
            sub,
            price: String::new(),
            purse: String::new(),
            short: false,
            heads: vec!["Now".into(), "After".into()],
            rows: Vec::new(),
            verdict: String::new(),
            tone: 0,
            notes: Vec::new(),
            place: None,
            brief: Vec::new(),
        }
    }

    pub fn table(&self) -> Table {
        let row = |line: &Line| Row {
            label: line.label.into(),
            cells: vec![Cell { now: line.now.clone(), after: line.after.clone(), dir: line.dir, plain: false }],
            ..Row::default()
        };
        Table {
            title: self.title.clone(),
            sub: self.sub.clone(),
            price: self.price.clone(),
            purse: self.purse.clone(),
            short: self.short,
            many: false,
            heads: self.heads.clone(),
            rows: self.rows.iter().map(row).collect(),
            verdict: self.verdict.clone(),
            tone: self.tone,
            notes: self.notes.clone(),
        }
    }
}

fn cell(label: &'static str, now: impl ToString, after: impl ToString, dir: i32) -> Line {
    Line { label, now: now.to_string(), after: after.to_string(), dir }
}

/// A line for two figures, better when it grows (or, `less`, when it falls).
fn line(label: &'static str, now: i32, after: i32, unit: &str, less: bool) -> Line {
    let dir = (after - now).signum() * if less { -1 } else { 1 };
    cell(label, format!("{now}{unit}"), format!("{after}{unit}"), dir)
}

fn blow_row(foes: &[Foe], now: i32, after: i32, twice: [bool; 2]) -> Option<Line> {
    let row = || line("Blows to beat", most_blows(foes, now, twice[0]), most_blows(foes, after, twice[1]), "", true);
    (!foes.is_empty()).then(row)
}

fn hit_row(foes: &[Foe], now: i32, after: i32, half: bool) -> Option<Line> {
    let row = || line("A hit costs", worst_hit(foes, now, half), worst_hit(foes, after, half), " HP", true);
    (!foes.is_empty()).then(row)
}

const GUARDIANS: &str = "Four of the guardians hit just as hard whatever you wear to meet them.";
const COUNTED: &str = "Counted for the toughest foe here.";

/// What a change of sword, armor or shield does: the lines, and the sentence with the same figures.
struct Change {
    rows: Vec<Line>,
    by: i32,
    text: String,
    brief: String,
    note: String,
}

fn gear_change(ram: &[u8], kind_line: i32, now: Figures, after: Figures, foes: &[Foe]) -> Change {
    let ring = ring_on(ram);
    let counted = |any: bool| if any { format!("{COUNTED} ") } else { String::new() };
    let more = |by: i32, [more, less]: [&'static str; 2]| if by > 0 { more } else { less };
    if kind_line == 0 {
        let twice = ring == POWER_RING;
        let mut rows = vec![line("Strength", now.strength, after.strength, "", false)];
        if twice {
            rows.push(line("Blow at most", 2 * now.strength, 2 * after.strength, " HP", false));
        }
        rows.extend(blow_row(foes, now.strength, after.strength, [twice; 2]));
        let by = (after.strength - now.strength) * if twice { 2 } else { 1 };
        let doubled = if twice { ", doubled by your ring" } else { "" };
        return Change {
            rows,
            by,
            text: format!("An ordinary blow takes up to {} HP {}{doubled}", by.abs(), more(by, ["more", "less"])),
            brief: format!("{} strength", (after.strength - now.strength).abs()),
            note: format!("{}A blow takes your strength less the foe's defence, at least 1 HP.", counted(!foes.is_empty())),
        };
    }
    let half = ring == SHIELD_RING;
    let hits = if guardian_here(ram) { None } else { hit_row(foes, now.defence, after.defence, half) };
    let saved = off(after.defence) - off(now.defence);
    let by = if half { saved.signum() * ((saved.abs() + 1) / 2) } else { saved };
    let rule = if half {
        "Your Shield Ring halves what is left of a hit."
    } else {
        "Half your defence comes off each hit, and at least 1 HP gets through."
    };
    let halved = if half { ", halved by your ring" } else { "" };
    let note = format!("{}{rule}", counted(hits.is_some()));
    let mut rows = vec![
        line("Defence", now.defence, after.defence, "", false),
        line("Defence stops", off(now.defence), off(after.defence), " HP", false),
    ];
    rows.extend(hits);
    Change {
        rows,
        by,
        text: format!("A foe's hit costs up to {} HP {}{halved}", by.abs(), more(by, ["less", "more"])),
        brief: format!("{} defence", (after.defence - now.defence).abs()),
        note,
    }
}

/// What a ring does: the lines for a change from `before` to `after` (-1 for none).
fn ring_rows(ram: &[u8], before: i32, after: i32) -> Vec<Line> {
    let power = ram.u16(POWER);
    let foes = foes_here(ram);
    let either = |ring: i32| (before == ring) != (after == ring);
    let words = |label, ring: i32, without: &str, with: &str| {
        let gain = after == ring;
        let [now, then] = if gain { [without, with] } else { [with, without] };
        cell(label, now, then, if gain { 1 } else { -1 })
    };
    let mut rows = Vec::new();
    if either(POWER_RING) {
        rows.push(words("Harm of a blow", POWER_RING, "once", "twice"));
        let strength = ram.u16(STRENGTH);
        rows.extend(blow_row(&foes, strength, strength, [before == POWER_RING, after == POWER_RING]));
    }
    let taken = |ring: i32| -> i32 {
        match ring {
            PROTECT_RING => 0,
            SHIELD_RING => 1,
            _ => 2,
        }
    };
    if taken(before) != taken(after) {
        let said = ["none", "half", "all"];
        let dir = (taken(before) - taken(after)).signum();
        rows.push(cell("Harm you take", said[taken(before) as usize], said[taken(after) as usize], dir));
        if !foes.is_empty() && !guardian_here(ram) {
            let costs = |ring: i32| {
                if ring == PROTECT_RING {
                    0
                } else {
                    worst_hit(&foes, ram.u16(DEFENCE), ring == SHIELD_RING)
                }
            };
            rows.push(line("A hit costs", costs(before), costs(after), " HP", true));
        }
    }
    if either(TIME_RING) {
        rows.push(words("Foes' speed", TIME_RING, "full", "a quarter"));
    }
    if after == HEAL_RING {
        let hp = ram.u16(HP);
        let back = (ram.u16(HP_MAX) - hp).max(0).min(power);
        rows.push(line("HP", hp, hp + back, "", false));
        rows.push(cell("Ring power", power, power - back, 0));
    } else if after >= 0 {
        let now = if before >= 0 && before != HEAL_RING { clock(lasting(before, power)) } else { String::new() };
        rows.push(cell("Power lasts about", now, clock(lasting(after, power)), 0));
    }
    rows
}

const RING_SAYS: [&str; 5] = [
    "Every blow does twice the harm",
    "A foe's hit costs half the HP",
    "Foes move at a quarter of their speed",
    "",
    "Foes' blows take no HP",
];
/// What is given up with the ring worn before, in a fight.
const RING_LOST: [&str; 5] = [
    "your blows do half the harm of now",
    "a hit costs twice the HP of now",
    "foes move at full speed again",
    "no HP comes back",
    "foes' blows cost HP again",
];

/// The sentence and its tone for ring `ring` in the place of `before` (-1 for none).
fn ring_says(ram: &[u8], before: i32, ring: i32) -> (String, i32) {
    let mut text = RING_SAYS[ring as usize].to_string();
    if ring == HEAL_RING {
        let back = (ram.u16(HP_MAX) - ram.u16(HP)).min(ram.u16(POWER));
        text = if back > 0 {
            format!("Gives back {back} HP for {back} ring power")
        } else {
            "Gives back HP as you lose it, 1 for 1 ring power".into()
        };
    }
    if ring == SHIELD_RING && before == PROTECT_RING {
        return ("A foe's hit costs HP again, but half of it".into(), -1);
    }
    let shields = |ring| ring == SHIELD_RING || ring == PROTECT_RING;
    if before >= 0 && before != ring && !(shields(before) && shields(ring)) {
        return (format!("{text}, but {}", RING_LOST[before as usize]), 0);
    }
    (text, 1)
}

fn ring_notes(ring: i32, rows: &[Line]) -> Vec<String> {
    let mut notes: Vec<&str> = Vec::new();
    if ring == TIME_RING {
        notes.push("Some of the strongest foes keep their full speed in a fight.");
    }
    if ring == PROTECT_RING {
        notes.push("Power runs down four times as fast as with another ring, and a few things still kill at a touch.");
    }
    if ring != HEAL_RING {
        notes.push("Ring power runs down as long as the ring is on. Each foe beaten gives 1 back.");
    }
    if rows.iter().any(|r| r.label == "Blows to beat" || r.label == "A hit costs") {
        notes.push(COUNTED);
    }
    notes.into_iter().map(String::from).collect()
}

/// One of the items, bought (all its doses) or chosen on the page (the next one).
fn item_change(view: &mut Compare, ram: &[u8], item: i32, buying: bool) {
    let doses = |at: i32| if buying { 3 } else { ram.u8(DOSES + at) };
    let times = |n: i32| match n {
        1 => "once".into(),
        2 => "twice".into(),
        n => format!("{n} times"),
    };
    let uses = |label, at| cell(label, "", doses(at), 0);
    let (rows, verdict, notes) = match item {
        HERB => {
            let most = ram.u16(HP_MAX);
            let row = line("HP", ram.u16(HP), most, "", false);
            (vec![row], format!("Fills your HP up to {most}, once"), vec!["You can carry one at a time.".to_string()])
        }
        SERUM => {
            let power = ram.u16(POWER);
            let after = (power + DOSE * if buying { 3 } else { 1 }).min(FULL_POWER);
            let verdict = if buying {
                format!("Three doses of {DOSE} ring power for the road")
            } else {
                format!("A dose gives {DOSE} ring power")
            };
            let note = if buying {
                Some(format!("Ring power Recharge at this counter fills all {FULL_POWER} for {RECHARGE_PRICE} gold."))
            } else {
                (power >= FULL_POWER).then(|| "Ring power is full: a dose used now is lost.".into())
            };
            let rows = vec![line("Ring power", power, after, "", false), uses("Doses", 0)];
            (rows, verdict, note.into_iter().collect())
        }
        MIRROR => (
            vec![cell("Foes stand still", "", "10 s", 0), uses("Uses", 1)],
            format!("Stops the foes for 10 seconds, {}", times(doses(1))),
            vec!["Touching a stopped foe still costs HP. Some of the strongest foes do not stop.".into()],
        ),
        AMULET => (
            vec![uses("Uses", 2)],
            format!("Beats every foe in sight at once, {}", times(doses(2))),
            vec!["Some of the strongest foes are not beaten by it, and it stops early if a foe brings you a level.".into()],
        ),
        JEWEL => (Vec::new(), "Lights dark places while it is chosen".into(), Vec::new()),
        _ => (Vec::new(), "One more life: when your HP run out it breaks and fills them".into(), Vec::new()),
    };
    (view.rows, view.verdict, view.tone, view.notes) = (rows, verdict, 1, notes);
}

/// The best piece of a line that is carried but not worn, when it adds more than `least`.
fn better_carried(ram: &[u8], cart: &Cartridge, kind_line: i32, least: i32) -> Option<i32> {
    let mut best = None;
    let mut most = least;
    for i in 0..5 {
        let adds = cart.adds(kind_line, i);
        if has(ram, 5 * kind_line + i) && adds > most {
            (best, most) = (Some(5 * kind_line + i), adds);
        }
    }
    best
}

/// A thing offered, found or chosen, against what is worn now; `price` when it is for sale.
pub fn offer(ram: &[u8], cart: &Cartridge, thing: i32, kind: Kind, price: Option<i32>) -> Option<Compare> {
    if thing < RECHARGE || ram.u16(HP_MAX) == 0 {
        return None;
    }
    let name = if thing == RECHARGE { "Ring power".to_string() } else { cart.names.get(thing as usize)?.clone() };
    let kind_line = if thing == NECKLACE || thing == RECHARGE { 4 } else { thing / 5 };
    let have = thing != RECHARGE && has(ram, thing);
    let full = thing == RECHARGE && ram.u16(POWER) >= FULL_POWER;
    let held = ram.u16(GOLD);
    let buying = kind == Kind::Buy;
    let refused = buying && (have || full);
    let sub = if thing == RECHARGE { "Recharge" } else { KINDS.get(kind_line as usize)? };
    let mut view = Compare::new(kind, name.clone(), sub.into());
    if let Some(price) = price.filter(|_| buying) {
        view.price = format!("{price} gold");
        view.short = !refused && price > held;
        view.purse = if refused {
            format!("{held} gold held")
        } else if view.short {
            format!("{} gold short", price - held)
        } else {
            format!("{} left", held - price)
        };
    }

    if thing == RECHARGE {
        let power = ram.u16(POWER);
        let ring = worn(ram, 3);
        view.rows = vec![line("Ring power", power, FULL_POWER, "", false)];
        if ring >= 0 && ring != HEAL_RING {
            let [now, then] = [power, FULL_POWER].map(|p| clock(lasting(ring, p)));
            view.rows.push(cell("Power lasts about", now, then, i32::from(!full)));
        }
        let any = owns_a_ring(ram);
        view.verdict = if full {
            "Full already: the shop takes no gold"
        } else if any {
            "Fills it to the top"
        } else {
            "You have no ring to use it with yet"
        }
        .into();
        view.tone = i32::from(!full && any);
        if !full {
            view.notes = vec!["The price is the same however much is missing.".into()];
        }
    } else if kind_line < 3 {
        let on = worn_now(ram);
        let level = ram.u16(LEVEL);
        let place = thing % 5;
        let old = on[kind_line as usize];
        let mut new = on;
        new[kind_line as usize] = place;
        let change = gear_change(ram, kind_line, cart.figures(level, on), cart.figures(level, new), &foes_here(ram));
        if old >= 0 && old != place {
            view.sub = format!("{sub}, for the {}", cart.names[(5 * kind_line + old) as usize]);
        }
        view.rows = change.rows;
        view.verdict = if change.by != 0 { change.text } else { "No better and no worse".into() };
        view.tone = change.by.signum();
        view.notes = vec![change.note];
        if kind_line != 0 {
            view.notes.push(GUARDIANS.into());
        }
        if buying && !have {
            view.notes.insert(0, "It works once you put it on, under EQUIPMENT in the Start menu.".into());
        }
        let least = cart.adds(kind_line, place).max(cart.adds(kind_line, old));
        if let Some(better) = better_carried(ram, cart, kind_line, least) {
            view.verdict = format!("You already carry the {}, which is better", cart.names[better as usize]);
            view.tone = -1;
        }
        let note = (change.by != 0).then(|| Note { text: change.brief, dir: change.by.signum() });
        view.brief = vec![Brief { name: name.clone(), notes: note.into_iter().collect() }];
    } else if kind_line == 3 {
        let ring = thing - 15;
        let before = ring_on(ram);
        view.rows = ring_rows(ram, if before == ring { -1 } else { before }, ring);
        if before >= 0 && before != ring {
            view.sub = format!("Ring, for the {}", cart.names[(15 + before) as usize]);
        }
        let (text, tone) = ring_says(ram, before, ring);
        let powered = ram.u16(POWER) != 0;
        view.verdict = if powered { text } else { format!("{text}, once you have ring power") };
        view.tone = if powered { tone } else { 0 };
        view.notes = ring_notes(ring, &view.rows);
    } else {
        item_change(&mut view, ram, thing, kind != Kind::Equip);
    }

    if buying && have {
        view.verdict = if kind_line < 3 && worn(ram, kind_line) != thing % 5 {
            "You have this already: put it on in the Start menu"
        } else {
            "You have this already, and the shop sells no second"
        }
        .into();
        view.tone = 0;
    }
    if view.rows.iter().all(|r| r.now.is_empty()) {
        view.heads.clear();
    }
    if buying {
        let notes = if refused {
            vec![Note { text: if full { "full" } else { "have it" }.into(), dir: 0 }]
        } else {
            let mut notes = view.brief.pop().map_or_else(Vec::new, |b| b.notes);
            let text = match price {
                Some(price) if view.short => format!("{} short", price - held),
                _ => view.price.clone(),
            };
            notes.push(Note { text, dir: 0 });
            notes
        };
        view.brief = vec![Brief { name, notes }];
    }
    Some(view)
}

/// The game's own Equipment page is open, its foot description included.
fn on_page(ram: &[u8]) -> bool {
    if ram.u32(TALK) != START_MENU || ram.u8(0xe1f1) & 0x10 == 0 {
        return false;
    }
    let at = ram.u32(PAGE_WAIT);
    (0x8e46..=0x8e4e).contains(&at) || (0x9122..0x9204).contains(&at)
}

/// The line and square under the page's cursor: what Adol would leave with.
fn page_view(ram: &[u8], cart: &Cartridge) -> Option<Compare> {
    let kind_line = ram.u16(PAGE_LINE);
    if kind_line > 4 {
        return None; // the right half: things of the story
    }
    let square = chosen(ram, kind_line);
    let thing = 5 * kind_line + square;
    let have = square >= 0 && has(ram, thing);
    let kind = KINDS[kind_line as usize];
    let none = kind.to_lowercase();
    let place = Place {
        row: Rect { x: 96 + 18 * square.max(0), y: 62 + 18 * kind_line, width: 16, height: 16 },
        list: Rect { x: 96, y: 62, width: 88, height: 88 },
    };
    let title = if have {
        cart.names[thing as usize].clone()
    } else if square < 0 {
        format!("No {none}")
    } else {
        "Empty square".into()
    };
    let mut view = Compare::new(Kind::Equip, title.clone(), kind.into());
    view.place = Some(place);
    let nothing = if square < 0 {
        format!("No {none} on")
    } else {
        format!("You do not have this one: leave now and no {none} is on")
    };
    let brief = |notes| vec![Brief { name: title, notes }];

    if kind_line < 3 {
        // The game counts again only as the page closes: until then the figures of the way in are kept.
        let now = Figures { strength: ram.u16(STRENGTH), defence: ram.u16(DEFENCE) };
        let after = cart.figures(ram.u16(LEVEL), worn_now(ram));
        let change = gear_change(ram, kind_line, now, after, &foes_here(ram));
        view.rows = change.rows;
        view.notes = vec![change.note];
        if kind_line != 0 {
            view.notes.push(GUARDIANS.into());
        }
        view.tone = change.by.signum();
        let mut low = change.text.clone();
        low.get_mut(..1).into_iter().for_each(str::make_ascii_lowercase);
        if !have {
            view.verdict = if change.by != 0 { format!("{nothing}, and {low}") } else { nothing };
            if square >= 0 {
                view.tone = -1;
            }
        } else {
            view.verdict = if change.by != 0 { change.text } else { "Worn now".into() };
        }
        let least = if have { cart.adds(kind_line, square) } else { 0 };
        if let Some(better) = better_carried(ram, cart, kind_line, least) {
            view.notes.insert(0, format!("You carry the {}, which is better.", cart.names[better as usize]));
        }
        let note = (change.by != 0).then(|| Note { text: change.brief, dir: view.tone });
        view.brief = brief(note.into_iter().collect());
        return Some(view);
    }
    if kind_line == 3 {
        let bits = ram.u8(RING_ON) & 31;
        let before = if bits != 0 { bits.trailing_zeros() as i32 } else { -1 };
        let powered = ram.u16(POWER) != 0;
        if have && !powered {
            view.verdict = "No ring power: the ring comes off as you leave".into();
            view.tone = -1;
            view.notes = vec!["Beat foes for ring power, 1 each, or buy it.".into()];
        } else {
            view.rows = ring_rows(ram, before, if have { square } else { -1 });
            if have {
                (view.verdict, view.tone) = ring_says(ram, before, square);
                view.notes = ring_notes(square, &view.rows);
            } else {
                view.verdict =
                    if before >= 0 || square < 0 { format!("{nothing}, so ring power is saved") } else { nothing };
                view.tone = if square >= 0 { -1 } else { 0 };
            }
        }
        let text = if !have { "none on" } else if powered { "on" } else { "no power" };
        view.brief = brief(vec![Note { text: text.into(), dir: 0 }]);
        return Some(view);
    }
    if !have {
        view.heads.clear();
        view.verdict = if square < 0 {
            "No item chosen".into()
        } else {
            "You do not have this one: leave now and no item is chosen".into()
        };
        return Some(view);
    }
    offer(ram, cart, thing, Kind::Equip, None).map(|view| Compare { place: Some(place), ..view })
}

/// Where a shop's list stands on the picture, from the menu's own record.
fn list_place(rom: &[u8], menu: i32, cursor: i32) -> Place {
    let [x, y, columns, rows] = [2, 4, 6, 8].map(|o| rom.u16(menu + o));
    let titled = rom.u8(rom.u32(menu + 10) as i32) != 0;
    let lower = rom.u8(rom.u32(menu + 16) as i32) == 0x5f;
    let list = Rect { x: x + 32, y: y + 32, width: 8 * (columns + 2), height: 8 * (rows + 2) };
    let row_y = y + 52 + if lower { 4 } else { 0 } - if titled { 0 } else { 12 } + 12 * cursor;
    Place { row: Rect { x: x + 38, y: row_y, width: list.width - 12, height: 12 }, list }
}

/// A shop's list or question is open and waits for a press.
pub fn shop_waits(ram: &[u8]) -> bool {
    ram.u32(TALK) == IN_TALK && ram.u32(WAITS_IN) == LIST_WAITS
}

/// What the shop's list or the Equipment page now has under its cursor.
pub fn compare_view(ram: &[u8], rom: &[u8], cart: &Cartridge) -> Option<Compare> {
    if ram.u16(HP_MAX) == 0 {
        return None;
    }
    if on_page(ram) {
        return page_view(ram, cart);
    }
    if !shop_waits(ram) {
        return None;
    }
    let asked = ram.u32(ASKED_BY);
    let cursor = ram.u16(WAITS_IN + 6);
    let list = LISTS.iter().find(|l| l.0 as u32 == asked);
    let thing = match list {
        Some((_, _, goods)) => *goods.get((cursor - 1) as usize)?,
        None => QUESTIONS.iter().find(|q| q.0 as u32 == asked)?.1,
    };
    let price = if thing == RECHARGE { Some(RECHARGE_PRICE) } else { cart.price(thing) };
    let view = offer(ram, cart, thing, Kind::Buy, price)?;
    let menu = match list {
        None if thing == RECHARGE => YES_NO_RECHARGE,
        None => YES_NO,
        Some(_) if rom.u32(HERB_ONLY + 16) == ram.u32(SHOP_LIST) => HERB_ONLY,
        Some(&(_, menu, _)) => menu,
    };
    Some(Compare { place: Some(list_place(rom, menu, cursor)), ..view })
}

/// Frames a gain stays up once Adol can move again: eight seconds.
const GAIN_FRAMES: u64 = 480;
/// Further apart than this, two looks are not one stretch of play.
const APART: u64 = 150;

struct Seen {
    frame: u64,
    room: i32,
    level: i32,
    experience: i32,
    gold: i32,
    owned: u32,
}

/// Watches play for a level gained or a piece found, and keeps the comparison up for a moment.
#[derive(Default)]
pub struct Gains {
    last: Option<Seen>,
    level: Option<i32>,
    thing: Option<i32>,
    until: Option<u64>,
}

impl Gains {
    /// The player is done with it.
    pub fn drop_it(&mut self) {
        (self.level, self.thing, self.until) = (None, None, None);
    }

    pub fn look(&mut self, frame: u64, ram: &[u8], cart: &Cartridge) -> Option<Compare> {
        if ram.u16(HP_MAX) == 0 {
            *self = Gains::default();
            return None;
        }
        let now = Seen {
            frame,
            room: ram.u16(ROOM),
            level: ram.u16(LEVEL),
            experience: ram.u16(EXPERIENCE),
            gold: ram.u16(GOLD),
            owned: (0..20).filter(|&i| has(ram, i)).fold(0, |all, i| all | 1 << i),
        };
        let owned = now.owned;
        let [room, level, experience, gold] = [now.room, now.level, now.experience, now.gold];
        let last = self.last.replace(now)?;
        if frame < last.frame || frame - last.frame > APART {
            self.drop_it();
            return None;
        }
        if last.room != room || ram.u32(TALK) == START_MENU {
            self.drop_it();
        }
        let need = cart.needed(level).unwrap_or(i32::MAX);
        if level == last.level + 1 && last.experience < need && experience >= need {
            self.drop_it();
            self.level = Some(level);
        }
        let gained = owned & !last.owned;
        if gained.count_ones() == 1 && level == last.level && gold >= last.gold && room == last.room {
            self.drop_it();
            self.thing = Some(gained.trailing_zeros() as i32);
        }
        if self.level.is_none() && self.thing.is_none() {
            return None;
        }
        if self.level.is_some() || ram.u32(TALK) == FREE {
            if frame > *self.until.get_or_insert(frame + GAIN_FRAMES) {
                self.drop_it();
            }
        }
        if let Some(level) = self.level {
            return Some(level_view(ram, cart, level));
        }
        let thing = self.thing?;
        if ram.u8(THINGS + thing) & 0x40 != 0 {
            self.drop_it();
            return None;
        }
        let mut view = offer(ram, cart, thing, Kind::Found, None)?;
        view.notes.insert(0, "Put it on under EQUIPMENT in the Start menu.".into());
        Some(view)
    }
}

fn level_view(ram: &[u8], cart: &Cartridge, level: i32) -> Compare {
    let on = worn_now(ram);
    let [before, after] = [level - 1, level].map(|level| cart.figures(level, on));
    let sword = gear_change(ram, 0, before, after, &[]);
    let armor = gear_change(ram, 1, before, after, &[]);
    let mut view = Compare::new(Kind::Level, format!("Level {}", level + 1), "Adol".into());
    view.heads = vec!["Before".into(), "Now".into()];
    view.rows = vec![line("Most HP", cart.most_hp(level - 1), cart.most_hp(level), "", false)];
    view.rows.extend(sword.rows);
    view.rows.extend(armor.rows);
    view.verdict = format!("{}, a foe's hit costs up to {} HP less", sword.text, armor.by.abs());
    view.tone = 1;
    view.notes = vec![match cart.needed(level + 1) {
        Some(next) => format!("{} experience to level {}", (next - ram.u16(EXPERIENCE)).max(0), level + 2),
        None => "This is the highest level.".into(),
    }];
    view
}
