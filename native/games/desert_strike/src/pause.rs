// SPDX-License-Identifier: GPL-3.0-only
//! What the games' own pause screen shows, read live from the same places. Found by logging what the processor reads while
//! that screen opens; the routines named are Desert Strike's.

use crate::facts::*;
use crate::level::{in_ram, in_rom};
use crate::objects::{text, MapEntry, Structure, Thing};
use shared::Bytes;

/// The object in work RAM of what the player flies; None before a flight.
pub fn vehicle(ram: &[u8], strike: &Strike) -> Option<i32> {
    in_ram(ram.u32(strike.helicopter.pointer)).filter(|at| at + 0x60 <= 0x10000)
}

/// Rounds left of guns, hydras and hellfires.
pub fn rounds(ram: &[u8], strike: &Strike) -> Option<[i32; 3]> {
    let object = vehicle(ram, strike)?;
    let left = |at: i32| in_ram(ram.u32(object + at)).filter(|r| r + 0x14 <= 0x10000).map(|record| ram.u16(record + 0x12));
    let [guns, hydras, hellfires] = strike.pause.weapons.map(left);
    Some([guns?, hydras?, hellfires?])
}

/// The armour left. The pause screen copies it as it opens, so its own word is stale in flight.
pub fn armour(ram: &[u8], strike: &Strike) -> Option<i32> {
    vehicle(ram, strike).map(|object| ram.u16(object + strike.pause.armour))
}

/// The score the pause screen would show. The game keeps none while it runs: opening that screen adds it up ($4AA2). To what
/// earlier campaigns brought come a bonus for the campaign once it is won and for each mission done, and for every structure
/// and thing that is over the value in its type record times a number from a table: a row for each way to end, a column for
/// each class.
pub fn score(ram: &[u8], rom: &[u8], strike: &Strike) -> Option<i32> {
    let (s, r, objects) = (&strike.pause.score, &strike.objects.records, &strike.objects);
    let header = Some(ram.address(s.header)).filter(|&at| in_rom(rom, at, 0x66))?;
    let there = |at: i32, long: i32| Some(at).filter(|&at| in_rom(rom, at, long));
    let mut score = ram.u32(s.base) as i32;
    if ram.u16(s.won) == 2 {
        score += match s.bonus {
            Bonus::Word(at) => rom.u16(header + at),
            Bonus::Longs { campaign, .. } => campaign,
        };
    }
    let thresholds = there(if s.thresholds_far { rom.address(header + s.thresholds) } else { header + s.thresholds }, 16)?;
    let missions = match s.bonus {
        Bonus::Longs { missions, .. } => Some(there(rom.address(header + missions), 32)?),
        Bonus::Word(_) => None,
    };
    for i in 0..8 {
        let done = i32::from((ram.s16(objects.progress + i * 2) + ram.u16(strike.pause.totals + i * 2)) as i16);
        if done >= rom.s16(thresholds + i * 2) {
            score += match (missions, &s.bonus) {
                (Some(longs), _) => rom.u32(longs + i * 4) as i32,
                (None, Bonus::Word(at)) => rom.u16(header + at),
                _ => 0,
            };
        }
    }
    // What ended an item, and its type record with the places of its class and its value.
    let worth = |code: i32, kind: i32, class_at: i32, value_at: i32| {
        if code == 0 || !in_rom(rom, kind, value_at + 2) {
            return 0;
        }
        signed(rom, s.table + (code - 1) * s.row + rom.u16(kind + class_at)) * rom.s16(kind + value_at)
    };
    for i in 0..ram.u16(s.structures).min(1024) {
        let at = objects.structures + i * r.structure;
        let first = ram.address(at + r.first);
        if in_rom(rom, first, r.type_at + 4) {
            score += worth(ram.u8(at + s.structure_code) & s.mask, rom.address(first + r.type_at), 0xc, 0xe);
        }
    }
    let mut at = s.things_top;
    for _ in 0..ram.u16(s.things).min(2048) {
        if at < 0x1000 {
            break;
        }
        let placement = ram.address(at);
        if in_rom(rom, placement, 4) {
            score += worth(ram.u8(at + s.thing_code) & s.mask, rom.address(placement), 6, 8);
        }
        at -= s.other_thing.filter(|(flag, _)| ram.u8(at + flag) & 0x80 != 0).map_or(s.thing, |(_, bytes)| bytes);
    }
    Some(score)
}

pub fn signed(bytes: &[u8], at: i32) -> i32 {
    i32::from(bytes.u8(at) as u8 as i8)
}

/// A mission on the Status page.
pub struct MissionState {
    /// The game's word for it now, empty for a mission the page counts instead.
    pub state: String,
    pub done: bool,
    /// How many so far and of how many, for one it counts.
    pub count: Option<[i32; 2]>,
}

/// A text that ends with a 0, `most` letters of it, and the place after it.
fn line(rom: &[u8], at: i32, most: usize) -> (String, i32) {
    let bytes = rom.get(at.max(0) as usize..).unwrap_or(&[]).iter().take(most).take_while(|&&b| b != 0);
    let words: String = bytes.map(|&b| if (0x20..0x7f).contains(&b) { b as char } else { ' ' }).collect();
    let next = at + words.len() as i32 + 1;
    (words, next)
}

/// The missions of the campaign in play as the Status page would print them. Its list is a count less one, then for each
/// mission a byte, a column, a row and its name, a type byte, and its states up to $FF: for type 0 the words before and after
/// it is done, each with three bytes before it, else bytes only.
pub fn mission_states(ram: &[u8], rom: &[u8], strike: &Strike) -> Vec<MissionState> {
    let p = &strike.pause;
    let index = ram.u16(p.status_index);
    let list = rom.address(p.status_list + index * 4);
    let count = rom.u16(list) + 1;
    if index > 15 || !in_rom(rom, list, 2) || count > 8 {
        return Vec::new();
    }
    let mut at = list + 2;
    let mut read = |i: i32| {
        let (_, next) = line(rom, at + 3, 64);
        let words = rom.u8(next) == 0;
        at = next + 1;
        let progress = ram.s16(strike.objects.progress + i * 2);
        let total = ram.u16(p.totals + i * 2);
        let done = progress >= 0;
        let mut state = String::new();
        for n in 0..8 {
            if at >= rom.len() as i32 || rom.u8(at) == 0xff {
                break;
            }
            if !words {
                at += 1;
                continue;
            }
            let (said, next) = line(rom, at + 3, 64);
            if n == done as i32 {
                state = said.trim().into();
            }
            at = next;
        }
        at += 1;
        MissionState { state, done, count: (!words).then(|| [(progress + total).max(0), total]) }
    };
    (0..count).map(&mut read).collect()
}

/// The order to go back once the missions are done, from the fixed lines above the Status page's list.
pub fn order(rom: &[u8], strike: &Strike) -> Option<String> {
    let mut lines = Vec::new();
    let mut at = strike.pause.status_header;
    while lines.len() < 8 && rom.u8(at) < 0x80 && at + 3 < rom.len() as i32 {
        let (words, next) = line(rom, at + 3, 64);
        lines.push(words.trim().to_string());
        at = next;
    }
    if !lines.iter().any(|l| l.contains("RETURN")) {
        return None;
    }
    lines.retain(|l| l.contains("RETURN") || l.contains("COMPLETED"));
    Some(lines.join(" "))
}

/// What the Mission page shows of an entry of the map list.
#[derive(Clone, Default)]
pub struct EntryPage {
    pub title: Option<String>,
    pub armour: Option<i32>,
    pub notes: Option<Vec<String>>,
    pub brief: Option<String>,
}

/// The page is ten bytes, then lines up to a byte of $80 or more: a colour, a column, a row and the words. Those of colour 3
/// are the briefing, the others the target's name, "ARMOR: n" and notes.
pub fn entry_page(rom: &[u8], page: i32) -> EntryPage {
    let (mut title, mut notes, mut brief) = (Vec::new(), Vec::new(), Vec::new());
    let (mut armour, mut below) = (None, false);
    let mut at = page + 10;
    for _ in 0..40 {
        let colour = rom.u8(at);
        if at + 3 >= rom.len() as i32 || colour >= 0x80 {
            break;
        }
        let (words, next) = line(rom, at + 3, 48);
        at = next;
        let words = words.trim().to_string();
        if words.is_empty() {
            continue;
        }
        if colour == 3 {
            brief.push(words);
            continue;
        }
        let upper = words.to_ascii_uppercase();
        let after = upper.strip_prefix("ARMOR:").or(upper.strip_prefix("ARMOUR:")).map(str::trim_start);
        let digits: String = after.unwrap_or("").chars().take_while(char::is_ascii_digit).collect();
        if let Ok(number) = digits.parse() {
            (armour, below) = (Some(number), true);
        } else if below || words.split_once(": ").is_some_and(|(label, _)| !label.is_empty() && label.bytes().all(|b| b.is_ascii_uppercase())) {
            below = true;
            notes.push(words);
        } else {
            title.push(words);
        }
    }
    let some = |words: String| (!words.is_empty()).then_some(words);
    let brief = brief.join(" ").split_whitespace().collect::<Vec<_>>().join(" ");
    EntryPage { title: some(title.join(" ")), armour, notes: (!notes.is_empty()).then_some(notes), brief: some(brief) }
}

/// The mission's entry in the map list that a placement's tag names, by the test the Map page makes ($42E6 for structures,
/// $4364 for things).
fn tagged(rom: &[u8], tags: &Tags, placement: i32, at: i32, list: &[MapEntry]) -> Option<usize> {
    let tag = signed(rom, placement + at).abs();
    let shown = tags.shown.is_none_or(|at| signed(rom, placement + at) > 0);
    if !in_rom(rom, placement, at + 2) || tag == 0 || tag % tags.per != 0 || !shown {
        return None;
    }
    let entry = (tag / tags.per - 1) as usize;
    list.get(entry).filter(|e| e.mission > 0).map(|_| entry)
}

pub fn structure_entry(ram: &[u8], rom: &[u8], strike: &Strike, list: &[MapEntry], s: &Structure) -> Option<usize> {
    let tags = &strike.pause.tags;
    tagged(rom, tags, ram.address(s.at + strike.objects.records.first), tags.structure, list)
}

pub fn thing_entry(ram: &[u8], rom: &[u8], strike: &Strike, list: &[MapEntry], t: &Thing) -> Option<usize> {
    let tags = &strike.pause.tags;
    tagged(rom, tags, ram.address(t.at), tags.thing, list)
}

/// The name the game gives a campaign, from 1, as the ROM has it. Each entry of the list is $00 $1A $06, the campaign's digit,
/// $00 $02 $07 $08, the name, then $00 $FF.
pub fn campaign_name(rom: &[u8], list: i32, campaign: i32) -> Option<String> {
    let mut at = list;
    for _ in 0..8 {
        if [0, 1, 2].map(|n| rom.u8(at + n)) != [0, 0x1a, 6] {
            return None;
        }
        let name = text(rom, at + 8, usize::MAX);
        if rom.u8(at + 3) == 0x30 + campaign {
            return Some(name.trim().to_string()).filter(|n| !n.is_empty());
        }
        at += 10 + name.len() as i32;
    }
    None
}
