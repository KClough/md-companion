// SPDX-License-Identifier: GPL-3.0-only
//! The Map page's "Full layout" setting (off by default): the whole 16 by 16 area the party is in, from the game's
//! own data, with the walked squares marked. It reads work RAM and the ROM and never writes to either.
//!
//! It is separate from the automap (panels.rs). Routes, Tap to walk, the world map and the notes use the automap's
//! cells, limited by the Automap setting, and never this layout.
//!
//! Measured on the running game, by button input only:
//! - The ROM holds the 60 areas' squares unpacked, 256 bytes each from $9514E in the order of the area numbers. Work
//!   RAM's copy ($FFF422) is replaced on the same frame as the area, x and y.
//! - The game's own Auto-Map record is one table of all 60 areas, 32 bytes each from $FFF642 (the marking routine is
//!   ROM $FB5A). It is saved at an inn and cleared by "Initialize Game".
//! Which squares are marked as walked is decided in walks.rs.

use crate::panels::{area_of, facing_of, on_map, side_of, walls_of, Pose, SIDES, SQUARES, X, Y};
use crate::places::{is_plane, is_sector};
use crate::walks::Walks;
use shared::Bytes;

pub const AREAS: i32 = 60;
pub const ROM_LAYOUTS: i32 = 0x9514e;
/// How many squares of work RAM's copy must match the ROM's for the area before the copy is trusted. An event may
/// change a few; no two areas in the ROM share more than 115.
pub const ENOUGH: i32 = 200;
pub const LAYOUT_UNKNOWN: &str = "The layout of this area is not known.";

/// True when work RAM holds the squares of the area it names, checked against the ROM's own table.
pub fn layout_checked(ram: &[u8], rom: &[u8]) -> bool {
    let area = area_of(ram);
    let at = ROM_LAYOUTS as usize + area as usize * SQUARES;
    let Some(theirs) = rom.get(at..at + SQUARES).filter(|_| area < AREAS && on_map(ram)) else { return false };
    walls_of(ram).iter().zip(theirs).filter(|(a, b)| a == b).count() as i32 >= ENOUGH
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct LayoutView {
    /// The Full layout setting.
    pub on: bool,
    /// Why no layout is drawn, in a few words; "" when one is, or when no game is running.
    pub why: &'static str,
    /// A warning that walked squares may be missing or from other play; "" when there is none.
    pub record: String,
    /// 256 numbers as in `AutomapView::cells`, -1 for a square walled in on every side and never walked; empty when
    /// there is no layout.
    pub cells: Vec<i32>,
    /// 256 characters, "1" where this party has walked.
    pub visited: String,
    pub party: Option<Pose>,
    pub outdoor: bool,
}
say::fields!(LayoutView { on, why, record, cells, visited, party, outdoor });

pub fn layout_view(on: bool, ram: Option<&[u8]>, rom: &[u8], visits: &Walks) -> LayoutView {
    let blank = LayoutView { on, ..Default::default() };
    let Some(ram) = ram.filter(|ram| on && on_map(ram)) else { return blank };
    let area = area_of(ram);
    // On the elemental planes the bytes are pictures of the ground, not walls, and how to read them is not known.
    if is_plane(area) || !layout_checked(ram, rom) {
        return LayoutView { why: LAYOUT_UNKNOWN, ..blank };
    }
    let outdoor = is_sector(area);
    let visited = visits.visited(ram);
    let cell = |(i, &cell): (usize, &u8)| {
        let cell = cell as i32;
        let walled = SIDES.iter().all(|s| side_of(cell, s) & 1 != 0);
        if !outdoor && !visited[i] && walled { -1 } else { cell }
    };
    LayoutView {
        record: visits.notice(ram),
        cells: walls_of(ram).iter().enumerate().map(cell).collect(),
        visited: crate::panels::squares_text(&visited),
        party: facing_of(ram).map(|facing| Pose { x: ram.u8(X), y: ram.u8(Y), facing }),
        outdoor,
        ..blank
    }
}
