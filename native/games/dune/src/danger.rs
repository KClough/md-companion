// SPDX-License-Identifier: GPL-3.0-only
//! Dune's "Slow down on danger": while the player runs the game fast, back to normal speed when a
//! danger appears. Reads work RAM only.
//!
//! Looks at the units on the game's drawing list ($F3AC; a harvester whose record reads not in use is
//! still on it), and only at those on uncovered squares. A danger is either of these:
//!   - worm sign: a sandworm, a unit whose type is 25 ("Sandworm" in the ROM's unit
//!     table at $6C5BC, the PC's own number);
//!   - an enemy near: a unit of another house within NEAR_SQUARES of one of the player's units or
//!     buildings, counted in the battlefield's own squares (32 pixels, the grid at $7D9C), the
//!     larger of the two distances across and down. Projectiles, carryalls and the frigate do not
//!     count as enemies.
//! Only a danger that was not there at the last look slows the game, so the player can speed up again
//! with an enemy in sight.
//!
//! Units are records of $8C bytes from $1000: +2 type, +8 house, +$A y and +$C x (256 to a square, from
//! the grid's first square). In a grid square's third byte $08 is uncovered and $20 a building, with its
//! house in the low 3 bits. The player's house is the word at $C274.

use crate::panels::*;
use crate::sprites::drawn_unit_objects;
use crate::wideview::pictures_known;
use shared::{Bytes, LookOut, SlowDown};
use std::collections::HashSet;

/// How near an enemy may come to the player's units or buildings, in squares, before it counts.
pub const NEAR_SQUARES: i32 = 8;
/// The sandworm's unit type (the ROM's unit table, entry 25).
pub const SANDWORM: i32 = 25;
/// Unit types that never count as an enemy: carryall (0), the projectiles (19-24), the worm (25, its own danger), the frigate (26).
pub static NOT_ENEMY: &[i32] = &[0, 19, 20, 21, 22, 23, 24, 25, 26];
pub const UNIT_TYPE: i32 = 2;
pub const UNIT_Y: i32 = 0xa;
pub const UNIT_X: i32 = 0xc;

pub struct Unit {
    pub n: i32,
    pub r#type: i32,
    pub house: i32,
    /// Its square.
    pub x: i32,
    pub y: i32,
    pub seen: bool,
}

/// The units on the game's drawing list that stand on the grid, each once.
pub fn units_in_play(ram: &[u8]) -> Vec<Unit> {
    let mut out: Vec<Unit> = Vec::new();
    for n in drawn_unit_objects(ram).into_iter().map(|d| d.unit) {
        let at = UNITS + n * UNIT_BYTES;
        let (x, y) = (ram.u16(at + UNIT_X) >> 8, ram.u16(at + UNIT_Y) >> 8);
        // A unit with a turret has two objects on the list: count it once.
        if x < GRID_SIDE && y < GRID_SIDE && !out.iter().any(|u| u.n == n) {
            let (r#type, house) = (ram.u8(at + UNIT_TYPE), ram.u8(at + UNIT_HOUSE));
            out.push(Unit { n, r#type, house, x, y, seen: uncovered(ram, x, y) });
        }
    }
    out
}

/// Squares between two, the larger of the distances across and down.
pub fn apart(a: (i32, i32), b: (i32, i32)) -> i32 {
    (a.0 - b.0).abs().max((a.1 - b.1).abs())
}

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum Danger {
    Worm(i32),
    Enemy(i32),
}

/// The dangers in sight now, by the units' record numbers; empty off the battlefield (no player's house, an empty grid).
fn dangers(ram: &[u8]) -> HashSet<Danger> {
    let mine = ram.u16(PLAYER_HOUSE);
    if mine > 7 {
        return HashSet::new();
    }
    let units = units_in_play(ram);
    let own = units.iter().filter(|u| u.house == mine && !NOT_ENEMY.contains(&u.r#type));
    let mut friendly: Vec<_> = own.map(|u| (u.x, u.y)).collect();
    let squares = (0..GRID_SIDE).flat_map(|y| (0..GRID_SIDE).map(move |x| (x, y)));
    friendly.extend(squares.filter(|&(x, y)| ram.u8(square_at(x, y) + 2) & (HAS_BUILDING | 7) == HAS_BUILDING | mine));
    let danger = |u: &Unit| {
        let near = || friendly.iter().any(|&at| apart(at, (u.x, u.y)) <= NEAR_SQUARES);
        if u.r#type == SANDWORM {
            Some(Danger::Worm(u.n))
        } else {
            (u.house != mine && !NOT_ENEMY.contains(&u.r#type) && near()).then_some(Danger::Enemy(u.n))
        }
    };
    units.iter().filter(|u| u.seen).filter_map(danger).collect()
}

/// The dangers of the last look.
#[derive(Default)]
struct DangerWatch(HashSet<Danger>);

impl LookOut for DangerWatch {
    fn look(&mut self, ram: &[u8]) -> Option<&'static str> {
        let now = dangers(ram);
        let new: Vec<_> = now.difference(&self.0).copied().collect();
        self.0 = now;
        let worm = new.iter().any(|d| matches!(d, Danger::Worm(_)));
        if worm { Some("Worm sign") } else { (!new.is_empty()).then_some("Enemy near") }
    }

    fn forget(&mut self) {
        self.0.clear();
    }
}

pub static SLOW_DOWN: SlowDown = SlowDown {
    label: "Slow down on danger",
    hint: "On: while the game runs fast, it goes back to normal speed when a sandworm comes into sight or an enemy comes within 8 squares of one of your units or buildings. Only what you can see counts. Off: fast forward runs on.",
    open: |rom| pictures_known(rom).then(|| Box::<DangerWatch>::default() as Box<dyn LookOut>),
};
