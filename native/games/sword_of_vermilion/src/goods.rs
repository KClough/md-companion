// SPDX-License-Identifier: GPL-3.0-only
//! The goods of the bag: what each does ($1A996 on), and what it would do now and here.

use crate::automap::{FIRST_PERSON, IN_CAVE, LIGHT};
use crate::compare::lifted;
use crate::kit::*;
use crate::offer::{cell, figure, row, Answer, NOW};
use shared::Bytes;

const CANDLE: i32 = 1;
const LANTERN: i32 = 2;
const BALM: i32 = 3;
const DIGOT: i32 = 0x0c;
const WING: i32 = 0x1d;
const MIRROR: i32 = 0x1e;
const GNOME: i32 = 0x1f;
const POWDER: i32 = 0x21;
const STICK: i32 = 0x22;
const BROOCH: i32 = 0x24;
const DANEGELD: i32 = 0x29;

/// A figure raised for good.
struct Raise {
    id: i32,
    at: i32,
    most: i32,
    label: &'static str,
    by: i32,
}

const RAISES: [Raise; 6] = [
    Raise { id: 0x26, at: AC, most: 1500, label: "AC", by: 10 },
    Raise { id: 0x27, at: DEX, most: 2000, label: "DEX", by: 10 },
    Raise { id: 0x28, at: INT, most: 500, label: "INT", by: 10 },
    Raise { id: DANEGELD, at: MAX_MP, most: 600, label: "Max MP", by: 8 },
    Raise { id: 0x2a, at: STR, most: 1500, label: "STR", by: 10 },
    Raise { id: 0x2b, at: LUK, most: 700, label: "LUK", by: 10 },
];

/// HP or MP that it gives back, at least and at most.
fn refills(id: i32) -> Option<(&'static str, i32, i32)> {
    match id {
        0x00 => Some(("HP", 40, 40)),
        0x1b => Some(("HP", 100, 100)),
        0x1c => Some(("MP", 10, 17)),
        0x20 => Some(("MP", 30, 45)),
        _ => None,
    }
}

pub fn words(id: i32) -> String {
    match refills(id) {
        Some((label, least, most)) if least == most => return format!("Gives back {least} {label} when used"),
        Some((label, least, most)) => return format!("Gives back {least} to {most} {label} when used"),
        None => {}
    }
    if let Some(raise) = RAISES.iter().find(|raise| raise.id == id) {
        return format!("{} more {} for good when used", raise.by, raise.label);
    }
    match id {
        CANDLE => "Lights a dark cave until it burns out",
        LANTERN => "Lights a dark cave until you leave it",
        BALM => "Cures poison",
        0x04 => "Wakes a sleeper in Keltwick",
        0x05 => "It only breaks when used: sell it",
        0x06 => "Of no use but to sell",
        0x07 => "Only a firework",
        0x08 => "An old man in Keltwick wants it",
        0x09 => "An old woman in Helwig wants it",
        DIGOT => "Cures even the strongest poison",
        WING => "Takes you from the road back to the last town",
        MIRROR => "Shows the map of the land around you, as often as you like",
        GNOME => "Takes you out of a cave",
        POWDER => "You fall at once and wake in the church, all your kims kept",
        STICK => "Lifts the curse of what you wear, as often as you like",
        0x23 => "Shows the whole world on the map",
        BROOCH => "Fewer fights on the road until the next town or cave",
        0x11..=0x13 | 0x16..=0x1a | 0x25 => "Opens a locked door",
        _ => "Part of your quest",
    }
    .into()
}

fn note(id: i32) -> Option<&'static str> {
    match id {
        CANDLE => Some("A Lantern lasts until you leave the cave"),
        POWDER => Some("A lost fight takes half your kims"),
        DANEGELD => Some("One time in four it takes 8 max HP as well"),
        _ => None,
    }
}

/// Goods not yet his; `cure` is the church's price for a cure here.
pub fn new_answer(ram: &[u8], id: i32, cure: Option<i64>) -> Answer {
    let held = bag(ram, GOODS).iter().filter(|word| *word & 0xff == id).count() as i32;
    let mut answer = Answer::new(words(id), 0).rows(vec![row("In the bag", "", vec![cell(n(held), n(held + 1), 0)])], NOW);
    answer.notes.extend(note(id).map(String::from));
    if let Some(price) = cure.filter(|_| id == BALM) {
        answer.notes.push(format!("The church's price for the cure here: {} kims", n(price)));
    }
    answer
}

pub fn is_outdoors(ram: &[u8]) -> bool {
    ram.u8(FIRST_PERSON) != 0 && ram.u8(IN_CAVE) == 0
}

pub fn in_cave(ram: &[u8]) -> bool {
    ram.u8(IN_CAVE) != 0
}

pub fn is_dark(ram: &[u8]) -> bool {
    in_cave(ram) && ram.u8(LIGHT) == 0
}

const WASTED: &str = "it would be wasted";

/// HP or MP given back, or the warning that nothing is. `wasted` says what is lost then.
pub fn refill(ram: &[u8], label: &'static str, least: i32, most: i32, wasted: &str) -> Answer {
    let [now, max] = if label == "HP" { [HP, MAX_HP] } else { [MP, MAX_MP] }.map(|at| ram.u16(at));
    if now >= max {
        return Answer::new(format!("You are at full {label}: {wasted}"), -1);
    }
    let [low, high] = [least, most].map(|by| max.min(now + by));
    let span = |a: i32, b: i32| if a == b { n(a) } else { format!("{} to {}", n(a), n(b)) };
    Answer::new(format!("Gives back {} {label}", span(low - now, high - now)), 1)
        .rows(vec![row(label, "", vec![cell(n(now), span(low, high), 1)])], NOW)
}

/// `strong`: it cures any poison.
pub fn cure(ram: &[u8], strong: bool, wasted: &str) -> Answer {
    match () {
        _ if ram.u16(POISONED) == 0 => Answer::new(format!("You are not poisoned: {wasted}"), -1),
        _ if ram.u8(STRONG_POISON) != 0 && !strong => Answer::new(format!("This poison is too strong for it: {wasted}"), -1),
        _ => Answer::new("Cures your poison", 1),
    }
}

/// Goods in the bag, used now and here.
pub fn use_answer(ram: &[u8], t: &Tables, id: i32) -> Answer {
    if let Some((label, least, most)) = refills(id) {
        return refill(ram, label, least, most, WASTED);
    }
    if let Some(raise) = RAISES.iter().find(|raise| raise.id == id) {
        let now = ram.u16(raise.at);
        let after = raise.most.min(now + raise.by);
        let answer = Answer::new(format!("{} more {} for good", n(after - now), raise.label), if after > now { 1 } else { -1 });
        return answer.rows(vec![row(raise.label, "", vec![figure(now, after)])], NOW).notes(note(id).map(String::from).into_iter().collect());
    }
    let here = match id {
        CANDLE | LANTERN if is_dark(ram) => return Answer::new(words(id), 1),
        CANDLE | LANTERN => return Answer::new(format!("No dark cave to light: {WASTED}"), -1),
        BALM | DIGOT => return cure(ram, id == DIGOT, WASTED),
        STICK if t.cursed(ram).is_empty() => return Answer::new("Nothing you wear is cursed", 0),
        STICK => return lifted(ram, t),
        GNOME => in_cave(ram),
        POWDER => ram.u8(FIRST_PERSON) != 0,
        WING | MIRROR | BROOCH => is_outdoors(ram),
        _ => true,
    };
    if here { Answer::new(words(id), 0).notes(note(id).map(String::from).into_iter().collect()) } else { Answer::new("Does nothing here", 0) }
}
