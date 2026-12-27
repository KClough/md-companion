// SPDX-License-Identifier: GPL-3.0-only
//! Interstel's answer to the planet the ship is in orbit round, before it is logged: taken, and what that pays, or refused,
//! and why.
//!
//! The game judges a planet when it is logged ($1BB70): six reasons against it, any one of which refuses it, and its worth in
//! points. It pays or fines at the starport's desk ($18690): so many MU a point; the first refusal is a warning, each later
//! one costs the fine times how many there have been. The limits are read from that code.

use crate::addresses::{header_revision, Addresses};
use crate::numbers::{capital, mu};
use crate::state::{place_of, MARK_A, OBJECT};
use shared::Bytes;

#[derive(Clone, Debug, PartialEq)]
pub struct Colony {
    /// Its record in the system's table.
    pub index: i32,
    /// The reasons against it.
    pub against: Vec<&'static str>,
    /// What it pays, 0 when refused; what it costs when refused; and what the next one would.
    pub pays: i32,
    pub fine: i32,
    pub next_fine: i32,
    pub logged: bool,
    /// Five planets are waiting: the log takes no more before the ship docks.
    pub full: bool,
}
say::fields!(Colony { index, against, pays, fine, next_fine, logged, full });

pub struct ColonyRule {
    /// On the game's scale of 0 to 5: too hot when the cold end of its weather is over the first, too cold when the hot end is
    /// at most the second.
    hottest: i32,
    coldest: i32,
    /// Gravity, 60 to a g: a point over the first, a point under the second, refused over the third.
    light: i32,
    heavy: i32,
    crushing: i32,
    /// Storms: a point under the first, another under the second, refused over the third.
    calm: i32,
    still: i32,
    storms: i32,
    air: [i32; 4],
    water: [i32; 2],
    /// Mineral numbers to a point.
    minerals: i32,
    pay: i32,
    warning: i32,
    fine: i32,
    /// The fine stops growing at this many.
    most: i32,
    room: i32,
}

const AIR: [i32; 4] = [0x1bbf4, 0x1bbfa, 0x1bc00, 0x1bc06];
const WATER: [i32; 2] = [0x1bc12, 0x1bc1a];
/// `moveq #100,d2`.
const WARNING: i32 = 0x18736;

pub fn rule(rom: &[u8], a: &Addresses) -> Option<ColonyRule> {
    header_revision(rom)?;
    // The number an instruction compares with or multiplies by; the word before it and the one after it say that it is that
    // instruction.
    let number = |at: i32, before: i32, after: Option<i32>| {
        let at = Some(a.code(at)).filter(|&at| at >= 0 && rom.u16(at) == before)?;
        after.is_none_or(|w| rom.u16(at + 4) == w).then(|| rom.u16(at + 2))
    };
    let [first, second, third, fourth] = AIR.map(|at| number(at, 0xb07c, None).filter(|_| rom.u8(a.code(at) + 4) == 0x67));
    let warning = a.code(WARNING);
    Some(ColonyRule {
        hottest: number(0x1bb7c, 0x0c28, Some(0x17))?,
        coldest: number(0x1bb90, 0x0c28, Some(0x16))?,
        light: number(0x1bba4, 0x0c68, Some(0x12))?,
        heavy: number(0x1bbb0, 0x0c68, Some(0x12))?,
        crushing: number(0x1bbbc, 0x0c68, Some(0x12))?,
        calm: number(0x1bbca, 0x0c68, Some(0x18))?,
        still: number(0x1bbd6, 0x0c68, Some(0x18))?,
        storms: number(0x1bbe2, 0x0c68, Some(0x18))?,
        air: [first?, second?, third?, fourth?],
        water: [number(WATER[0], 0x0c68, Some(0x1c))?, number(WATER[1], 0x0c68, Some(0x1c))?],
        minerals: number(0x1bc36, 0x80fc, Some(0xd138))?,
        pay: number(0x186f2, 0xc4fc, Some(0x0282))?,
        warning: (rom.u8(warning) == 0x74 && rom.u16(warning + 2) == 0x6100).then(|| rom.u8(warning + 1))?,
        fine: number(0x18720, 0xc4fc, Some(0x3142))?,
        most: number(0x18716, 0xb47c, Some(0x6f04))?,
        room: number(0x1baba, 0x0c38, None)?,
    })
}

// Work RAM in revision 01. `AGAINST`: a byte for each planet that waits, not 0 when it will be refused.
const STAR: i32 = 0xc53c;
const PLANET: i32 = 0xba44;
const WAITING: i32 = 0xbc90;
const AGAINST: i32 = 0xbc7b;
const REFUSED: i32 = 0xbc91;
/// The starport's own planet, which the log command passes over ($1BA90).
const STARPORT: i32 = 0x7cb;

/// The answer for the planet the ship is in orbit round. None out of orbit, at the star and at the starport.
pub fn read(rom: &[u8], ram: &[u8], a: &Addresses, rule: &ColonyRule) -> Option<Colony> {
    let byte = |at: i32| ram.u8(a.work(at));
    if ram.u8(a.ram.in_orbit) != 1 || byte(STAR) != 0 || ram.u16(a.work(PLANET)) == STARPORT {
        return None;
    }
    let record = ram.u32(a.at.planet_record) as i32 & 0xffff;
    let place = place_of(rom, ram, a, record)?;
    let word = |at: i32| ram.u16(record + at);
    let (cold_end, hot_end) = (ram.u8(record + 0x17), ram.u8(record + 0x16));
    let (gravity, storms) = (word(0x12), word(0x18));
    let reasons = [
        ("extreme heat", cold_end > rule.hottest),
        ("extreme cold", hot_end <= rule.coldest),
        ("crushing gravity", gravity > rule.crushing),
        ("violent storms", storms > rule.storms),
        ("no oxygen", !rule.air.contains(&word(0x1a))),
        ("no water", !rule.water.contains(&word(0x1c))),
    ];
    let against: Vec<&str> = reasons.into_iter().filter(|r| r.1).map(|r| r.0).collect();
    // A point each for what is good, one for life of any kind, and the minerals.
    let good = [
        cold_end <= rule.hottest,
        hot_end > rule.coldest,
        gravity > rule.light,
        gravity < rule.heavy,
        storms < rule.calm,
        storms < rule.still,
        word(0x0e) > 0,
    ];
    let points = good.into_iter().filter(|&g| g).count() as i32 + word(0x0c) / rule.minerals.max(1);
    // Those refused at the desk before, and those waiting that will be before this one.
    let waiting = byte(WAITING);
    let before = byte(REFUSED) + (0..waiting).filter(|i| ram.u8(a.work(AGAINST) + i) != 0).count() as i32;
    let fine = |n: i32| if n == 1 { rule.warning } else { rule.fine * n.min(rule.most) };
    let refused = !against.is_empty();
    Some(Colony {
        index: (record - a.at.system_objects) / OBJECT,
        pays: if refused { 0 } else { rule.pay * points },
        fine: if refused { fine(before + 1) } else { 0 },
        next_fine: fine(before + if refused { 2 } else { 1 }),
        against,
        logged: ram.u16(a.at.places + 2 * place) & MARK_A != 0,
        full: waiting >= rule.room,
    })
}

/// The answer in words: whether it is good, a line to read at a glance, and what it rests on.
pub fn say(c: &Colony) -> (Option<bool>, &'static str, Vec<String>) {
    if c.logged {
        return (None, "Logged already", Vec::new());
    }
    let mut lines = if c.against.is_empty() {
        vec![format!("Pays {} MU when you dock.", mu(c.pays))]
    } else {
        let grows = c.next_fine > c.fine && c.fine < 1000;
        let cost = if grows { format!("{} MU as a warning; the next one costs {}.", mu(c.fine), mu(c.next_fine)) } else { format!("{} MU.", mu(c.fine)) };
        vec![format!("{}.", capital(&c.against.join(", "))), cost]
    };
    if c.full {
        lines.push("The log is full: dock before you log more.".into());
    }
    match c.against.is_empty() {
        true => (Some(true), "Interstel would take it", lines),
        false => (Some(false), "Interstel would fine you", lines),
    }
}
