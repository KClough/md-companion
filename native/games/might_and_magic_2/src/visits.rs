// SPDX-License-Identifier: GPL-3.0-only
//! Work RAM values that tell one moment of play from another, for the record of walked squares (walks.rs): the game's
//! clock, the square, the party, and what an inn's save holds.
//!
//! Measured on the running game, by button input only:
//! - $FFFDCE goes up by one for each step, forward or back, on the frame the square changes.
//! - The main menu sets the area, x and y to $FF. Every game begun or loaded from the cartridge's save memory passes
//!   through it.
//! - Left alone, the title plays a demonstration in Middlegate with a party of eight whose place
//!   bytes (record +$0F) are all 0; a real party's are 0, 1, 2 and so on. After play it leaves the
//!   calendar of that play in work RAM, so the calendar does not tell the two apart.

use crate::panels::{area_of, calendar_of, has_cartographer, is_demo, AreaRecord, MemberView, DAYS, GAME_SEEN, ROW_BYTES, SIZE, SQUARES, X, Y, YEARS};
use shared::{hash_bytes, Bytes};
use std::collections::{BTreeMap, BTreeSet};

pub const MENU_AREA: i32 = 0xff;
pub const TIME: i32 = 0xfdce;
/// The time of day a new game starts at, on day 1.
pub const NEW_GAME: i32 = 1;
pub const ERAS: i32 = 10;
pub const DAYS_A_YEAR: i32 = 180;
/// The parts of work RAM that an inn's save restores unchanged and that play changes: the time, the calendar, the
/// story's flags, the Auto-Map table.
pub static SAVED: &[[i32; 2]] = &[
    [64974, 64976],
    [0xfe22, 0xfe40],
    [65148, 0xfea6],
    [0xfea8, 0xfeb2],
    [0xfec0, 0xfed8],
    [63042, 64962],
];
pub const VISITS_OLDER: &str = "Squares walked earlier, maybe by another party, are not marked.";
pub const MAX_SAVES: i32 = 16;

/// The game's time from its own calendar: goes up by one a step, and back only when another moment is loaded.
pub fn clock_of(ram: &[u8]) -> i64 {
    let days = |era: i32| (ram.u16(YEARS + era * 2) * DAYS_A_YEAR + ram.u16(DAYS + era * 2)) as i64;
    (0..ERAS).map(days).sum::<i64>() * 256 + ram.u16(TIME) as i64
}

/// Identifies an inn's save: the clock and a hash of what the save holds.
pub fn save_key(ram: &[u8]) -> String {
    let saved = SAVED.iter().flat_map(|&[from, to]| &ram[from as usize..to as usize]).copied();
    format!("{} {}", clock_of(ram), hash_bytes(saved))
}

/// Where the party stands, and what tells one playthrough from another.
#[derive(Clone, Debug, PartialEq)]
pub struct Facts {
    /// Area * 256 + y * 16 + x.
    pub square: i64,
    /// The members' keys (name, slash, class number), sorted.
    pub party: Vec<String>,
    /// The first moment of a new game, which is the same for every new game.
    pub fresh: bool,
}

pub fn facts_of(ram: &[u8], party: &[MemberView]) -> Facts {
    let mut party: Vec<_> = party.iter().map(|m| format!("{}/{}", m.name, m.job_number)).collect();
    party.sort();
    Facts {
        square: area_of(ram) as i64 * SQUARES as i64 + (ram.u8(Y) * SIZE + ram.u8(X)) as i64,
        party,
        fresh: calendar_of(ram).is_some_and(|(day, _)| day == 1) && ram.u16(TIME) <= NEW_GAME,
    }
}

/// The squares in the automap's record that were walked before the record of walked squares began.
pub fn older_squares(older: &BTreeMap<i32, AreaRecord>) -> Vec<i64> {
    let areas = older.iter().filter(|(area, _)| (0..crate::layout::AREAS).contains(*area));
    areas.flat_map(|(area, r)| (0..SQUARES).filter(|&i| r.stood[i]).map(|i| *area as i64 * SQUARES as i64 + i as i64)).collect()
}

/// A square and the number of the party that walked it.
pub type Mark = (i64, i64);

/// The squares of the area in the snapshot among `known` that a member of `party` has walked, and, with a
/// Cartographer, those on the game's own map.
pub fn bright_of(ram: &[u8], known: &BTreeSet<Mark>, parties: &[Vec<String>], party: &[String]) -> [bool; SQUARES] {
    let mut out = [false; SQUARES];
    if is_demo(ram) {
        return out;
    }
    let mine: Vec<_> = parties.iter().map(|p| p.iter().any(|m| party.contains(m))).collect();
    let first = area_of(ram) as i64 * SQUARES as i64;
    for &(square, who) in known.range((first, 0)..(first + SQUARES as i64, 0)) {
        out[(square - first) as usize] |= mine[who as usize];
    }
    if has_cartographer(ram) {
        for i in 0..SQUARES as i32 {
            out[i as usize] |= ram.u8(GAME_SEEN + area_of(ram) * ROW_BYTES + (i >> 3)) & 0x80 >> (i & 7) != 0;
        }
    }
    out
}
