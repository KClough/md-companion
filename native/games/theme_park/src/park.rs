// SPDX-License-Identifier: GPL-3.0-only
//! The park as it stands, read from work RAM. The park painter and the gate's payment routine are the sources for these
//! fields.

use shared::Bytes;

/// The plot's side in squares.
pub const SIDE: i32 = 48;
/// The plot's squares: four bytes each, the number of the first object there, the ground, its edges.
pub const PLOT: i32 = 0x371c;
/// The records of the objects follow it, numbered from 1.
const OBJECTS: i32 = 0x5b24;
pub const LAST_OBJECT: i32 = 203;
/// The number of the screen shown: 0 the park, $38 the bank.
pub const SCREEN: i32 = 0x26;

/// What an object is, its byte +4.
pub const VISITOR: i32 = 2;
pub const RIDE: i32 = 4;
pub const ENTRANCE: i32 = 6;
pub const STAFF: i32 = 8;
pub const SHOP: i32 = 10;
pub const BUS: i32 = 14;
pub const GATE: i32 = 20;
pub const FEATURE: i32 = 24;
pub const QUEUE_STEP: i32 = 26;

pub fn cell(x: i32, y: i32) -> i32 {
    PLOT + 4 * (SIDE * y + x)
}

pub fn object(number: i32) -> i32 {
    OBJECTS + 134 * number
}

/// Signed numbers beside those of `Bytes`.
pub fn s8(from: &[u8], at: i32) -> i32 {
    i32::from(from.u8(at) as u8 as i8)
}

pub fn s32(from: &[u8], at: i32) -> i32 {
    from.u32(at) as i32
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Point {
    pub x: i32,
    pub y: i32,
}
say::fields!(Point { x, y });

pub fn camera(ram: &[u8]) -> Point {
    Point { x: ram.s16(0x2204), y: ram.s16(0x220c) }
}

/// A park is there: the pointers of play, and a gate in the plot that points back to its own record. The company's
/// pointer alone also matches the world map.
pub fn has_park(ram: &[u8]) -> bool {
    if ram.u32(0x5b1c) != 0xffff5b24 || ram.u32(0x2058) != 0xffffc672 || ram.u32(0x19a) != 0xffff1d7a {
        return false;
    }
    let gate = ram.u16(cell(24, 42));
    let a = object(gate);
    (1..=LAST_OBJECT).contains(&gate) && ram.u8(a + 4) == GATE && ram.u8(a + 6) == 24 && ram.u8(a + 8) == 42
}

/// The park or its bank is up. Even the screen for the park's name has an entrance and the park's scroll already.
pub fn in_park(ram: &[u8]) -> bool {
    matches!(ram.u16(SCREEN), 0 | 0x38) && has_park(ram)
}

/// The park can be scrolled: no menu, no tool in the hand.
pub fn can_pan(ram: &[u8]) -> bool {
    in_park(ram) && ram.u16(SCREEN) == 0 && ram.u16(0xcda4) == 0 && ram.u16(TOOL) == 0
}

/// The tool in the hand, 0 for none.
pub const TOOL: i32 = 0x2046;

pub struct Ride {
    pub x: i32,
    pub y: i32,
    pub kind: i32,
    pub cost: i64,
    pub entrance: bool,
}
say::fields!(Ride { x, y, kind, cost, entrance });

pub struct Park {
    pub open: bool,
    pub cash: i32,
    pub loan: i32,
    pub value: i32,
    pub research: i32,
    pub pending: i32,
    pub ticket: i32,
    /// A letter a square, row by row: `P`ath, `Q`ueue, `R`ide, `S`hop, `E`ntrance, `G`ate, or a dot.
    pub plan: String,
    pub can_pan: bool,
    pub staff: i32,
    pub admissions: i32,
    pub visitors: i32,
    /// The middle of the visitors' own scores.
    pub mood: Option<i32>,
    pub rides: Vec<Ride>,
    pub cursor: Point,
}
say::fields!(Park { open, cash, loan, value, research, pending, ticket, plan, can_pan, staff, admissions, visitors, mood, rides, cursor });

/// Codes of the ground seen when placing single pieces and bending a line in the first park. Ground not measured stays
/// unmarked; what stands on it goes first.
fn mark(ground: i32, kind: i32) -> char {
    match (kind, ground) {
        (GATE, _) => 'G',
        (ENTRANCE, _) => 'E',
        (RIDE, _) | (_, 0xa1 | 0xa3..=0xa5 | 0xa7..=0xab) => 'R',
        (SHOP, _) | (_, 0x9e) => 'S',
        (_, 0x55..=0x5b | 0x61..=0x64) => 'P',
        (_, 0x79..=0x83) => 'Q',
        _ => '.',
    }
}

pub fn read_park(ram: &[u8]) -> Option<Park> {
    if !in_park(ram) {
        return None;
    }
    let kind_of = |n: i32| if (1..=LAST_OBJECT).contains(&n) { ram.u8(object(n) + 4) } else { 0 };
    let plan = (0..SIDE * SIDE).map(|i| mark(ram.u8(PLOT + i * 4 + 2), kind_of(ram.u16(PLOT + i * 4)))).collect();
    let (mut rides, mut staff, mut count, mut mood) = (Vec::new(), 0, 0, 0);
    for a in (1..=LAST_OBJECT).map(object) {
        match ram.u8(a + 4) {
            // $485C4 leaves out visitors outside the park before testing their mood.
            VISITOR if ram.u8(a + 124) != 255 => {
                count += 1;
                mood += ram.s16(a + 42);
            }
            STAFF => staff += 1,
            RIDE => rides.push(Ride {
                x: ram.u8(a + 6),
                y: ram.u8(a + 8),
                kind: ram.u16(a + 118),
                cost: ram.u32(a + 56).into(),
                entrance: kind_of(ram.u16(a + 72)) == ENTRANCE,
            }),
            _ => {}
        }
    }
    Some(Park {
        open: ram.u8(0x1d96) == 1,
        cash: s32(ram, 0xc67c),
        loan: s32(ram, 0xc684),
        value: s32(ram, 0x1d98),
        research: s32(ram, 0x1c5e),
        pending: s32(ram, 0xc680),
        ticket: ram.u16(0x1d9c),
        plan,
        can_pan: can_pan(ram),
        staff,
        admissions: ram.u16(0x1db2),
        visitors: ram.u16(0x1d9e),
        // To the nearest.
        mood: (count > 0).then(|| (2 * mood + count).div_euclid(2 * count)),
        rides,
        cursor: camera(ram),
    })
}
