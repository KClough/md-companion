// SPDX-License-Identifier: GPL-3.0-only
//! The stages part by part, and what stands in them: which stretch of the game's map is the part being played, where the
//! next part begins, the things lying about, the guardians and their strength, the sword and the robots.
//!
//! A stage is one grid of 256-pixel sections, but only the sections of the part being played are in memory: two banks, the
//! lower at $FF0000 and the upper at $FF3000, are filled again as the player goes on, so the same section number shows
//! other land in another part. `PARTS` says for each part which stretches belong to it and what the banks hold then: a
//! sum over the first sections of each. A bank with other land in it is left blank.
//!
//! The stretches come from the limits the game sets its camera ($FFEA2A-$FFEA31) in the stage scripts at $26500, $26CC2,
//! $274CE, $278C6 and $27F90; the way on is where those scripts, or the starting table at $23600, put the next part.

use crate::wideview::{BLOCKS, CAMERA, GRID};
use shared::facts::Table;
use shared::Bytes;

pub struct Part {
    /// Left, top, right and bottom, in pixels of the stage.
    boxes: &'static [[i32; 4]],
    /// What the lower and the upper bank hold in this part (`bank_sum`); 0: the part draws nothing from it.
    low: i32,
    high: i32,
    /// Where the next part begins: its number, x and y.
    pub on: &'static [[i32; 3]],
}

static PARTS: [Table<i32, Part>; 5] = [
    Table(&[
        (1, Part { boxes: &[[0x480, 0x5e0, 0xd80, 0x700]], low: 0x1d4a, high: 0x3f9b, on: &[[2, 0xc20, 0x620]] }),
        (
            2,
            Part {
                boxes: &[[0xc00, 0x3c0, 0x1300, 0x780], [0x1300, 0x500, 0x1400, 0x780]],
                low: 0x5262,
                high: 0x3f9b,
                on: &[[8, 0x1200, 0x720]],
            },
        ),
        (
            3,
            Part {
                boxes: &[[0x1280, 0x240, 0x1980, 0x400], [0x1280, 0x400, 0x1600, 0x600]],
                low: 0x49be,
                high: 0xfe21,
                on: &[[4, 0x1900, 0x3c0]],
            },
        ),
        (4, Part { boxes: &[[0x1600, 0x240, 0x1980, 0x400]], low: 0x49be, high: 0, on: &[[5, 0x1800, 0x3e0]] }),
        (5, Part { boxes: &[[0x1680, 0x400, 0x1940, 0x5f0]], low: 0x5562, high: 0x65d3, on: &[] }),
        (6, Part { boxes: &[[0x1680, 0x400, 0x1940, 0x5f0]], low: 0x5562, high: 0x65d3, on: &[[7, 0x1900, 0x590]] }),
        (7, Part { boxes: &[[0x18e0, 0x400, 0x1c20, 0x5f0]], low: 0x3201, high: 0x27bb, on: &[] }),
        (8, Part { boxes: &[[0x1100, 0x500, 0x1400, 0x780]], low: 0x5262, high: 0xfe21, on: &[[3, 0x12e0, 0x520]] }),
    ]),
    Table(&[
        (1, Part { boxes: &[[0, 0x700, 0x600, 0x7e0]], low: 0xe326, high: 0x409f, on: &[[2, 0x560, 0x790]] }),
        (2, Part { boxes: &[[0x400, 0x400, 0x600, 0x7e0]], low: 0x412c, high: 0x409f, on: &[[3, 0x540, 0x430]] }),
        (3, Part { boxes: &[[0x300, 0x200, 0x600, 0x400]], low: 0x430, high: 0x8220, on: &[[4, 0x510, 0x220]] }),
        (
            4,
            Part {
                boxes: &[[0x4c8, 0x80, 0x600, 0x200], [0x600, 0x80, 0xd00, 0x7f0]],
                low: 0x430,
                high: 0x5080,
                on: &[[5, 0xd00, 0x740]],
            },
        ),
        (5, Part { boxes: &[[0xd44, 0x380, 0x1084, 0x7f0]], low: 0x5ea6, high: 0x5080, on: &[[6, 0xfa0, 0x420]] }),
        (6, Part { boxes: &[[0xd44, 0x200, 0x1084, 0x7f0]], low: 0x5ea6, high: 0x5080, on: &[[7, 0xf00, 0x1f0]] }),
        (7, Part { boxes: &[[0xd00, 0, 0x1240, 0x260]], low: 0x89b9, high: 0, on: &[] }),
    ]),
    Table(&[
        (
            1,
            Part {
                boxes: &[[0, 0x380, 0x900, 0x740], [0x900, 0x400, 0xa00, 0x740]],
                low: 0xc804,
                high: 0x5fa7,
                on: &[[7, 0x4f0, 0x600]],
            },
        ),
        (2, Part { boxes: &[[0x800, 0x100, 0xb40, 0x510]], low: 0x1459, high: 0x7bab, on: &[[8, 0x9e0, 0x1e0]] }),
        (3, Part { boxes: &[[0xd00, 0x300, 0x1640, 0x440]], low: 0x2415, high: 0xfa95, on: &[[4, 0x1565, 0x430]] }),
        (4, Part { boxes: &[[0x13c0, 0x300, 0x17c0, 0x660]], low: 0x16be, high: 0xfa95, on: &[[5, 0x1573, 0x619]] }),
        (5, Part { boxes: &[[0x13c0, 0x5c0, 0x1b40, 0x7a0]], low: 0x16be, high: 0xfa95, on: &[[6, 0x1880, 0x640]] }),
        (6, Part { boxes: &[[0x1800, 0x500, 0x1c80, 0x780]], low: 0x16be, high: 0, on: &[] }),
        (7, Part { boxes: &[[0x200, 0x4c0, 0xa00, 0x740]], low: 0xc804, high: 0x5fa7, on: &[[2, 0x8c0, 0x4c0]] }),
        (8, Part { boxes: &[[0x980, 0x100, 0xe80, 0x480]], low: 0x2415, high: 0x7bab, on: &[[3, 0xd40, 0x3a0]] }),
    ]),
    Table(&[
        (1, Part { boxes: &[[0, 0x200, 0x840, 0x7f0]], low: 0xc908, high: 0x49a6, on: &[[2, 0x5fa, 0x5dc]] }),
        (2, Part { boxes: &[[0x400, 0x200, 0x840, 0x7f0]], low: 0xc0b2, high: 0x49a6, on: &[[6, 0x562, 0x3f0]] }),
        (3, Part { boxes: &[[0x780, 0x200, 0xc00, 0x700]], low: 0xc0b2, high: 0x49a6, on: &[[4, 0xbf0, 0x3e0]] }),
        (4, Part { boxes: &[[0xc00, 0x300, 0x1800, 0x600]], low: 0, high: 0xd000, on: &[[5, 0x1490, 0x520]] }),
        (5, Part { boxes: &[[0x1380, 0x300, 0x1800, 0x600]], low: 0, high: 0xd000, on: &[] }),
        (6, Part { boxes: &[[0x400, 0x200, 0xb80, 0x7f0]], low: 0xc0b2, high: 0x49a6, on: &[[3, 0x830, 0x2a0]] }),
    ]),
    Table(&[
        (1, Part { boxes: &[[0, 0x400, 0x700, 0x7f0]], low: 0x80ab, high: 0xb080, on: &[[8, 0x3f0, 0x5d0]] }),
        (
            2,
            Part {
                boxes: &[[0x700, 0, 0xf00, 0x500], [0x700, 0x500, 0xa00, 0x700]],
                low: 0x4241,
                high: 0xf000,
                on: &[[3, 0x84e, 0x21e], [4, 0xc27, 0x371]],
            },
        ),
        (
            3,
            Part {
                boxes: &[[0x700, 0, 0xf00, 0x500], [0x700, 0x500, 0xa00, 0x700]],
                low: 0x4241,
                high: 0xf000,
                on: &[[2, 0x900, 0x240]],
            },
        ),
        (4, Part { boxes: &[[0xa00, 0x200, 0xf00, 0x500]], low: 0xc7fb, high: 0xf000, on: &[[5, 0xc80, 0x4c4]] }),
        (5, Part { boxes: &[[0xa00, 0x200, 0xf00, 0x700]], low: 0xc7fb, high: 0xf000, on: &[[6, 0xd20, 0x5a0]] }),
        (6, Part { boxes: &[[0xb00, 0x500, 0x1600, 0x7f0]], low: 0xc7fb, high: 0xe660, on: &[[7, 0x1260, 0x680]] }),
        (7, Part { boxes: &[[0x1200, 0x400, 0x1b00, 0x7f0]], low: 0x57eb, high: 0xe660, on: &[] }),
        (8, Part { boxes: &[[0x340, 0x300, 0x940, 0x7f0]], low: 0x4241, high: 0xb080, on: &[[2, 0x720, 0x420]] }),
        (9, Part { boxes: &[[0x1200, 0x400, 0x1b00, 0x7f0]], low: 0x57eb, high: 0xe660, on: &[[10, 0x1944, 0x560]] }),
        (10, Part { boxes: &[[0x1780, 0x320, 0x1b00, 0x7f0]], low: 0x57eb, high: 0, on: &[] }),
    ]),
];

const STAGE: i32 = 0xfc0a;
const PART: i32 = 0xfc26;

/// The part being played, where the game names one: not in a story or on the title.
fn part_of(ram: &[u8]) -> Option<&'static Part> {
    PARTS.get(ram.u8(STAGE) as usize)?.get(ram.u8(PART))
}

/// The ship of 2-7 moves by turns of its sections: three sums for the one bank.
const MOVING: [i32; 2] = [0x0ef9, 0x0199];
const SHIP: i32 = 0x89b9;

/// The sum that tells what a bank holds: its second and third section, or the upper bank's first two.
fn bank_sum(ram: &[u8], upper: bool) -> i32 {
    let from = if upper { 0x3000 } else { 0x200 };
    let sum = (0..0x200).fold(0i32, |sum, n| sum.wrapping_mul(31).wrapping_add(ram.u16(from + n * 2))) & 0xffff;
    if MOVING.contains(&sum) { SHIP } else { sum }
}

/// The part being played as a rectangle of the stage.
#[derive(Clone, Default, PartialEq)]
pub struct Place {
    pub stage: i32,
    pub part: i32,
    pub left: i32,
    pub top: i32,
    pub width: i32,
    pub height: i32,
    /// The same for as long as the same part of the same stage is played.
    pub key: String,
    pub on: &'static [[i32; 3]],
}

pub fn place(ram: &[u8]) -> Option<Place> {
    let Part { boxes, on, .. } = part_of(ram)?;
    let (stage, part) = (ram.u8(STAGE) + 1, ram.u8(PART));
    let least = |side: usize| boxes.iter().map(|b| b[side]).min().unwrap_or(0);
    let most = |side: usize| boxes.iter().map(|b| b[side]).max().unwrap_or(0);
    // Whole cells, so that no tile is cut.
    let (left, top) = (least(0) & !7, least(1) & !7);
    let (width, height) = ((most(2) - left + 7) & !7, (most(3) - top + 7) & !7);
    Some(Place { stage, part, left, top, width, height, key: format!("{stage}:{part}:{}", ram.u32(BLOCKS)), on })
}

/// Which banks hold this part's land: 1 the lower, 2 the upper, 3 both.
pub fn banks_ready(ram: &[u8]) -> i32 {
    let holds = |sum: i32, upper: bool| sum == 0 || sum == bank_sum(ram, upper);
    part_of(ram).map_or(0, |p| holds(p.low, false) as i32 | (holds(p.high, true) as i32) << 1)
}

/// Whether the land at a pixel of the stage belongs to the part, given the banks that hold it.
pub fn belongs(ram: &[u8], x: i32, y: i32, banks: i32) -> bool {
    let Some(p) = part_of(ram).filter(|_| x >= 0 && y >= 0) else { return false };
    if !p.boxes.iter().any(|&[left, top, right, bottom]| (left..right).contains(&x) && (top..bottom).contains(&y)) {
        return false;
    }
    let section = ram.u8(GRID[0] + (y >> 8) * 32 + (x >> 8));
    let (sum, bank) = if section & 0x80 != 0 { (p.high, 2) } else { (p.low, 1) };
    section & 0x7f != 0 && sum != 0 && banks & bank != 0
}

/// Art still on its way to the video chip: the list the game works through frame by frame.
pub fn art_waits(ram: &[u8]) -> bool {
    ram.u32(0xe200) != 0
}

/// What a thing is, by the game's own number (the routine at $12F6E).
pub mod thing {
    pub const SWORD: i32 = 0;
    pub const HEALTH: i32 = 1;
    pub const BAR: i32 = 2;
    pub const FULL: i32 = 3;
    pub const ROBOT: i32 = 4;
    pub const LIFE: i32 = 5;
    pub const POINTS_400: i32 = 6;
    pub const POINTS_200: i32 = 7;
    pub const SAFE: i32 = 8;
    pub const PANTHER: i32 = 12;
    pub const HAWK: i32 = 13;
}

pub fn thing_name(kind: i32) -> &'static str {
    match kind {
        thing::SWORD => "Long sword",
        thing::HEALTH => "Health",
        thing::BAR => "Longer bar",
        thing::FULL => "Full health",
        thing::ROBOT => "Robot",
        thing::LIFE => "Extra life",
        thing::POINTS_400 => "400 points",
        thing::POINTS_200 => "200 points",
        thing::SAFE => "Safe",
        thing::PANTHER => "Panther",
        thing::HAWK => "Hawk",
        _ => "Points",
    }
}

pub struct Thing {
    pub kind: i32,
    pub x: i32,
    pub y: i32,
    /// Nothing is seen there until the sword strikes the place.
    pub hidden: bool,
}
say::fields!(Thing { kind, x, y, hidden });

/// The frame of a closed capsule nobody sees; the seen one has $6DC.
const UNSEEN: i32 = 0x6e8;
/// Two of the game's lists of objects, and the size of a record.
const THINGS: std::ops::Range<i32> = 0xb9a0..0xbfe0;
const GUARDS: std::ops::Range<i32> = 0xa6e0..0xb040;
const RECORD: usize = 0x50;

/// The capsules and pick-ups that are still there, in pixels of the stage: records of type $1A.
pub fn things(ram: &[u8]) -> impl Iterator<Item = Thing> + '_ {
    let there = |at: &i32| ram.u8(*at) == 1 && ram.u8(at + 0x17) == 0x1a && ram.u8(at + 2) < 4;
    THINGS.step_by(RECORD).filter(there).map(|at| {
        let awake = ram.u8(at + 2) == 2;
        let kind = ram.u8(at + if awake || ram.u8(at + 6) != 0 { 0x3c } else { 0x16 });
        let closed = !awake && kind >= 14;
        Thing {
            kind: if closed { kind - 14 } else { kind },
            x: ram.u16(at + 8),
            y: ram.u16(at + 12),
            hidden: if awake { ram.u16(at + 0x12) == UNSEEN } else { closed },
        }
    })
}

pub struct Guardian {
    pub id: &'static str,
    /// Blows left and blows in all.
    pub left: i32,
    pub all: i32,
    pub x: i32,
    pub y: i32,
}
say::fields!(Guardian { id, left, all, x, y });

/// Name and how it is beaten.
pub fn about(guardian: &str) -> (&'static str, &'static str) {
    match guardian {
        "strongman" => ("Strongman", "After each blow wait until it moves again: a blow while it reels does not count."),
        "ouroboros" => ("Ouroboros", "Climb its back and cut the red front that stands up at the head. Nothing else counts."),
        "gorilla" => ("Mecha Pon", "Its head and chest count, and every blow does: stay close and keep cutting."),
        "kuniang" => ("Kuniang", "Each fighter has its own strength: finish one before you turn to the next."),
        "core" => ("Gravity core", "Only the big machine counts, not the balls that fly round it."),
        "lago" => ("Lago", "Only the top of its neck counts: cut there from a jump or from its back."),
        _ => ("Grandmaster", "Only the figure itself counts, not what it sends at you."),
    }
}

/// Blows a fighter of the Kuniang team stands, less one, by the difficulty the game is at ($FFFC09).
const KUNIANG_TABLE: i32 = 0x29efe;

/// The guardians awake on the screen, and what is left of them: the game counts the blows each has taken.
pub fn guardians(rom: &[u8], ram: &[u8]) -> Vec<Guardian> {
    let camera = CAMERA[0].map(|at| ram.u16(at));
    let guardian = |id, at: i32, taken: i32, all: i32| {
        let (x, y) = (ram.u16(at + 8), ram.u16(at + 12));
        // Some are drawn from a middle that lies off the picture: a little room round it.
        let near = (-64..=384).contains(&(x - camera[0])) && (-64..=288).contains(&(y - camera[1]));
        (near && taken < all).then_some(Guardian { id, left: all - taken, all, x, y })
    };
    let awake = |at: &i32| ram.u8(*at) == 1 && ram.u8(at + 2) == 2;
    let fighters = GUARDS.step_by(RECORD).filter(awake).filter_map(|at| {
        let taken = ram.u8(at + 0x1e);
        match (ram.u8(at + 0x17), ram.u8(at + 6)) {
            (0x02, 5) => guardian("strongman", at, ram.u8(at + 0x3d), 5),
            (0x06, _) => guardian("gorilla", at, taken, 24),
            (0x20, 4) => guardian("ouroboros", at, ram.u8(at + 0x40), ram.u8(0xf22e)),
            (0x23, _) => guardian("kuniang", at, taken, rom.u8(KUNIANG_TABLE + (ram.u8(0xfc09) & 15)) + 1),
            (0x17, 0) => guardian("lago", at, ram.u8(at + 0x39), ram.u8(0xf25e)),
            (0x24, 2) => guardian("master", at, taken, 24),
            _ => None,
        }
    });
    let is_core = |at: &i32| awake(at) && ram.u8(at + 0x17) == 0x2a && ram.u8(at + 6) == 0;
    let cores = THINGS.step_by(RECORD).filter(is_core).filter_map(|at| guardian("core", at, ram.u8(at + 0x1e), 25));
    fighters.chain(cores).collect()
}

/// How far the sword reaches from the middle of Hiryu, in dots: the box of a blow at $3D50 and where it is put ($3D2C).
pub const REACH: i32 = 96;
pub const LONG_REACH: i32 = 176;
/// Blows the long sword lasts ($12F98).
const LONG_BLOWS: i32 = 100;

#[derive(Default)]
pub struct Gear {
    /// Bars, full or not, and full ones.
    pub max: i32,
    pub health: i32,
    /// Blows left of the long sword.
    pub blows: i32,
    /// Seconds.
    pub safe: i32,
    pub panther: i32,
    pub robots: i32,
    /// An extra life was picked up in this stage: the next capsule of the kind gives points.
    pub life_taken: bool,
    /// The score that brings the next extra life.
    pub next_life: i32,
}

pub fn gear(ram: &[u8]) -> Gear {
    let max = ram.u8(0xfc27);
    let seconds = |at| (ram.u16(at) + 59) / 60;
    let panther = seconds(0xfc50);
    Gear {
        max,
        // An empty slot is $80; a full one that a robot shares is $83, or $84 with the panther.
        health: (0..max).filter(|n| ram.u8(0xfc3e + n) > 0x80).count() as i32,
        blows: ram.u16(0xfc3a),
        safe: seconds(0xfc4c),
        panther,
        robots: if panther != 0 { 0 } else { ram.u8(0xfc3c).min(2) },
        life_taken: ram.u8(0xfc58) != 0,
        next_life: ram.u16(0xfd0a) * 10,
    }
}

/// A pick-up with what it changes as things stand now.
pub struct PowerUp {
    pub kind: i32,
    pub name: &'static str,
    pub gives: String,
    pub more: String,
    /// False when it gives only points, or nothing.
    pub good: bool,
}

/// Every pick-up, by the game's own rules at $12E10 and $12F6E.
pub fn power_ups(g: &Gear, spare: i32) -> [PowerUp; 10] {
    let up = |kind, name, gives: String, more: &str, good| PowerUp { kind, name, gives, more: more.into(), good };
    let points = |kind, name, n: i32| up(kind, name, "Now only".into(), &format!("{n} points"), false);
    let &Gear { max, health, robots, .. } = g;
    let full = health >= max;
    use thing::*;
    [
        match g.blows {
            0 => up(SWORD, "Long sword", format!("Reach {REACH} to {LONG_REACH}"), &format!("for {LONG_BLOWS} blows"), true),
            _ => points(SWORD, "Long sword", 400),
        },
        if robots == 2 || g.panther > 0 {
            points(ROBOT, "Robot", 400)
        } else if robots == 1 && health <= 1 {
            // The second comes only while more than one bar is left.
            up(ROBOT, "Robot", "Now nothing:".into(), "health too low", false)
        } else {
            up(ROBOT, "Robot", format!("Robots {robots} to {}", robots + 1), "guards one bar", true)
        },
        match full {
            true => points(HEALTH, "Health", 200),
            false => up(HEALTH, "Health", format!("Health {health} to {}", health + 1), "one bar", true),
        },
        if g.panther > 0 {
            points(PANTHER, "Panther", 400)
        } else if robots == 2 {
            up(PANTHER, "Panther", "For 30 seconds".into(), "then 2 robots", true)
        } else {
            up(PANTHER, "Panther", "Needs 2 robots,".into(), "else 400 points", false)
        },
        match full {
            true => points(FULL, "Full health", 400),
            false => up(FULL, "Full health", format!("Health {health} to {max}"), "every bar", true),
        },
        up(HAWK, "Hawk", "Flies with you".into(), "and 400 points", true),
        match max {
            5.. => points(BAR, "Longer bar", 200),
            _ => up(BAR, "Longer bar", format!("Bars {max} to {}", max + 1), "5 at most", true),
        },
        up(SAFE, "Safe", "No harm at all".into(), "for 15 seconds", true),
        match g.life_taken {
            true => points(LIFE, "Extra life", 400),
            false => up(LIFE, "Extra life", format!("Spare {spare} to {}", spare + 1), "one a stage", true),
        },
        up(POINTS_400, "Points", "400 or 200".into(), "as they come", true),
    ]
}

/// The pick-ups' frames and the list of them by number.
const FRAMES: i32 = 0xa3666;
const FRAME_LIST: i32 = 0xa3d26;
/// The capsule's own frame.
const CLOSED: i32 = 0xec6;

/// A pick-up as the game draws it once its capsule is open. Colours 0 (nothing) to 63.
pub struct Figure {
    pub kind: i32,
    pub width: usize,
    pub height: usize,
    pub dots: Vec<u8>,
}

/// From the tiles in video memory.
pub fn figure(rom: &[u8], ram: &[u8], vram: &[u8], kind: i32) -> Option<Figure> {
    let first = FRAMES + rom.u16(FRAME_LIST + 2 * kind);
    // Ten bytes a step, the frame last; the capsule comes first.
    let frames = (0..4).map(|n| rom.u16(first + n * 10 + 8));
    let frame = FRAMES + frames.into_iter().find(|&at| at != CLOSED && rom.u8(FRAMES + at) < 4)?;
    let base = rom.u16(FRAMES + 2 + 4 * ram.u8(STAGE));
    // Left, top, cells across and down, and the first tile's entry.
    let piece = |n: i32| {
        let at = frame + 2 + 5 * n;
        let size = rom.u8(at + 1);
        (rom.u8(at + 4) as i8 as i32, rom.u8(at) as i8 as i32, (size >> 2 & 3) + 1, (size & 3) + 1, rom.u16(at + 2) + base)
    };
    let pieces: Vec<_> = (0..=rom.u8(frame)).map(piece).collect();
    let (left, top) = (pieces.iter().map(|p| p.0).min()?, pieces.iter().map(|p| p.1).min()?);
    let width = pieces.iter().map(|p| p.0 + p.2 * 8).max()? - left;
    let height = pieces.iter().map(|p| p.1 + p.3 * 8).max()? - top;
    if width > 64 || height > 64 {
        return None;
    }
    let mut dots = vec![0; (width * height) as usize];
    // The first piece stands in front.
    for &(px, py, wide, high, entry) in pieces.iter().rev() {
        for (x, y) in (0..high * 8).flat_map(|y| (0..wide * 8).map(move |x| (x, y))) {
            let tile = (entry & 0x7ff) + (x >> 3) * high + (y >> 3);
            let two = vram.u8((tile * 32 + (y & 7) * 4 + (x & 7) / 2) & 0xffff);
            let dot = if x & 1 != 0 { two & 15 } else { two >> 4 };
            if dot != 0 {
                dots[((py - top + y) * width + px - left + x) as usize] = (entry >> 9 & 0x30 | dot) as u8;
            }
        }
    }
    Some(Figure { kind, width: width as usize, height: height as usize, dots })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_pick_up_says_what_it_changes_now() {
        let mut gear = Gear { max: 3, health: 1, robots: 1, ..Gear::default() };
        let says = |g: &Gear, kind| {
            let up = power_ups(g, 2).into_iter().find(|p| p.kind == kind).unwrap();
            format!("{} {}", up.gives, up.more)
        };
        assert_eq!(says(&gear, thing::ROBOT), "Now nothing: health too low");
        assert_eq!(says(&gear, thing::FULL), "Health 1 to 3 every bar");
        assert_eq!(says(&gear, thing::LIFE), "Spare 2 to 3 one a stage");
        gear = Gear { health: 3, robots: 2, blows: 7, ..gear };
        assert_eq!(says(&gear, thing::PANTHER), "For 30 seconds then 2 robots");
        assert_eq!([says(&gear, thing::SWORD), says(&gear, thing::HEALTH)], ["Now only 400 points", "Now only 200 points"]);
    }

    #[test]
    fn a_part_ends_where_its_stretches_do() {
        let mut ram = vec![0; 0x10000];
        ram[PART as usize] = 2;
        let at = place(&ram).unwrap();
        assert_eq!((at.left, at.top, at.width, at.height, &at.key[..]), (0xc00, 0x3c0, 0x800, 0x3c0, "1:2:0"));
        ram[GRID[0] as usize + 5 * 32 + 0x13] = 1;
        assert!(belongs(&ram, 0x1300, 0x500, 1) && !belongs(&ram, 0x1300, 0x500, 2) && !belongs(&ram, 0x1300, 0x4ff, 1));
    }
}
