// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: Bart's figures, as the status display is written ($4A18, $4C54, $4D20), and the camera on the street.
//! What a level asks for, and that each beaten mutant gives a letter of a name, is told in SubSane's guide on GameFAQs.

use crate::wideview::{street, CAMERA_X};
use shared::{Bytes, View};

static GOALS: [&str; 5] =
    ["Cover purple objects", "Collect hats", "Collect balloons", "Collect exit signs", "Return the rods"];
/// Whose name is spelled in each level. The last has none.
static FAMILY: [&str; 5] = ["Maggie", "Marge", "Lisa", "Homer", ""];
static ITEMS: [&str; 14] = [
    "X-ray glasses",
    "Coins",
    "Spray paint",
    "Cherry bombs",
    "Rockets",
    "Wrench",
    "Magnet",
    "Whistle",
    "Donuts",
    "Slingshot",
    "Dart gun",
    "Next level",
    "Previous level",
    "Key",
];
/// The letters of the name so far.
const LETTERS: std::ops::Range<usize> = 0x264..0x26a;

pub struct Status {
    pub level: i32,
    pub goal: &'static str,
    pub remaining: i32,
    pub score: i32,
    pub lives: i32,
    pub hits: i32,
    pub time: i32,
    pub item: &'static str,
    /// None for the glasses, which do not run out.
    pub count: Option<i32>,
    pub meter: String,
    pub family: &'static str,
    /// Letters of the name, or the rods held.
    pub progress: i32,
}
say::fields!(Status { level, goal, remaining, score, lives, hits, time, item, count, meter, family, progress });

/// A number with a decimal digit in each four bits.
fn decimal(value: u32) -> i32 {
    (0..8).rev().fold(0, |n, k| n * 10 + (value >> (4 * k) & 15) as i32)
}

/// The meter beside the item: the paint in the can ($4AEA), or how many are left of a group of four ($4C36).
fn meter(ram: &[u8], level: i32) -> String {
    let four = |amount: i32| format!("{}/4", if amount > 0 { 1 + (amount - 1) % 4 } else { 0 });
    match level {
        1 if ram.u8(0x1a6) != 0 && ram.u16(0x2c8) != 0 => format!("{}/32", 1 + (ram.u16(0x2c8) >> 3 & 31)),
        1 => "0/32".into(),
        3 => four(ram.u8(0x1b4)),
        4 => four(ram.u8(0x1b3)),
        _ => String::new(),
    }
}

/// On the card before a level and in its instructions.
pub fn is_card(ram: &[u8]) -> bool {
    ram.u8(5) != 0
}

fn status(ram: &[u8]) -> Option<Status> {
    let (level, item, lives) = (ram.u16(0x1b8), ram.u16(0x1e2), ram.u8(0x1b6));
    if is_card(ram) || !(1..=5).contains(&level) || street(ram) == 0 || lives == 0 {
        return None;
    }
    let n = level as usize - 1;
    let letters = ram[LETTERS].iter().filter(|c| c.is_ascii_uppercase()).count() as i32;
    Some(Status {
        level,
        goal: GOALS[n],
        remaining: decimal(ram.u8(0x1c6) as u32),
        score: decimal(ram.u32(0x1ba) & 0xff_ffff),
        lives,
        hits: ram.u8(0x1b7),
        time: decimal(ram.u16(0x1c4) as u32),
        item: ITEMS.get(item as usize)?,
        count: (item > 0).then(|| decimal(ram.u8(0x1a4 + item) as u32)),
        meter: meter(ram, level),
        family: FAMILY[n],
        progress: if level == 5 { ram.u8(0x1b2) } else { letters },
    })
}

/// The street's name for its map.
pub fn area(ram: &[u8]) -> String {
    format!("bart-{}", street(ram))
}

/// The street whose map is drawn.
pub struct Place {
    /// The left edge of the console's picture.
    pub x: i32,
}
say::fields!(Place { x });

pub struct Seen {
    pub street: Option<Place>,
    pub current: Option<Status>,
}
say::fields!(Seen { street, current });

#[derive(Default)]
pub struct Reader {
    /// `area` of the last map drawn.
    pub drawn: String,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let current = status(ram);
        let street = (current.is_some() && self.drawn == area(ram)).then(|| Place { x: ram.u16(CAMERA_X) });
        Seen { street, current }
    }
}
