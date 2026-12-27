// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: Rolo's figures, and the blocks round him that hold something up.

use crate::wideview::{block, routines, CAMERA_X, CAMERA_Y, PLAYS};
use shared::{Bytes, View};

/// The pause screen.
const PAUSE: u32 = 0x1e20;
/// The friends that go with him, an address each; 0 for none.
const FRIENDS: [i32; 3] = [0x6402, 0x6406, 0x640a];
/// The bit of a block that the game tests before its shape ($86DA). Slopes and branches have it too.
const HOLDS: i32 = 0x4000;
/// The console's picture in blocks, with those it shows a part of.
pub const COLUMNS: i32 = 21;
pub const ROWS: i32 = 15;

pub struct Info {
    pub lives: i32,
    pub score: u32,
    pub next: u32,
    pub remaining: u32,
    pub friends: i32,
}
say::fields!(Info { lives, score, next, remaining, friends });

/// None outside a level.
fn info(ram: &[u8]) -> Option<Info> {
    let [now, back] = routines(ram);
    let (lives, score, next) = (ram.u8(0xc51d), ram.u32(0xc52e), ram.u32(0xc528));
    if ![PLAYS, PAUSE].contains(&now) || now != back || lives > 99 || next == 0 {
        return None;
    }
    let friends = FRIENDS.iter().filter(|&&at| ram.u32(at) != 0).count() as i32;
    Some(Info { lives, score, next, remaining: next.saturating_sub(score), friends })
}

/// The blocks on the screen.
pub struct Ground {
    /// Rolo's.
    pub x: i32,
    pub y: i32,
    /// A bit for each column, the first the lowest.
    pub rows: Vec<i32>,
}
say::fields!(Ground { x, y, rows });

/// None while he is not on the screen.
fn ground(ram: &[u8]) -> Option<Ground> {
    let rolo = ram.u16(0xc4e2);
    if ram.u16(0xc4e0) != 0xffff || rolo > 0xffec {
        return None;
    }
    let (left, top) = (ram.u16(CAMERA_X) >> 4, ram.u16(CAMERA_Y) >> 4);
    // He has the line below his feet.
    let (x, y) = ((ram.u16(rolo + 12) >> 4) - left, ((ram.u16(rolo + 16) - 1) >> 4) - top);
    if !(0..COLUMNS).contains(&x) || !(0..ROWS).contains(&y) {
        return None;
    }
    let holds = |x: i32, y: i32| (block(ram, left + x, top + y) & HOLDS != 0) as i32;
    let rows = (0..ROWS).map(|y| (0..COLUMNS).map(|x| holds(x, y) << x).sum()).collect();
    Some(Ground { x, y, rows })
}

pub struct Seen {
    pub info: Option<Info>,
    pub map: Option<Ground>,
}
say::fields!(Seen { info, map });

#[derive(Default)]
pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let info = info(ram);
        let map = info.as_ref().and_then(|_| ground(ram));
        Seen { info, map }
    }
}
