// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show of a fight, from work RAM.

use shared::axepages::{AxeFoe, AxeHero, AxeView};
use shared::Bytes;

pub struct Heroes {
    pub most: i32,
    pub harm: &'static [i32],
}

/// By the hero's number in the player's record: the most magic books, and the damage of a cast by the books used.
pub static HEROES: &[Heroes] = &[
    Heroes { most: 8, harm: &[0, 4, 6, 8, 12, 20, 28, 36, 48] },
    Heroes { most: 5, harm: &[0, 4, 6, 8, 16, 24] },
    Heroes { most: 4, harm: &[0, 4, 8, 12, 20] },
];
pub static PLAYERS: &[[i32; 2]] = &[[1, 0x7f4], [2, 0x898]];
/// The five fighters that are not players, $A4 bytes each like the players.
pub const FOES: i32 = 0x93c;

/// None while no fight is on.
pub fn view(ram: &[u8]) -> Option<AxeView> {
    if ram.u16(0x1fec) < 4 {
        return None;
    }
    let spot = |at: i32| (ram.u16(at + 0x2e) - 0x80, ram.u16(at + 0x30));
    let hero = |&[number, at]: &[i32; 2]| {
        let hero = HEROES.get(ram.u8(at + 0x83) as usize);
        let (x, z) = spot(at);
        // The game counts the life in play too, but its own counter shows those left after it.
        let lives = ram.u8(at + 0x8c) - 1;
        (lives >= 0).then(|| AxeHero {
            number,
            name: format!("Player {number}"),
            x,
            z,
            lives,
            health: ram.u8(at + 0x4a),
            magic: ram.u8(at + 0x8e),
            most: hero.map(|h| h.most),
            harm: hero.map(|h| h.harm),
            spends: None,
        })
    };
    let players: Vec<_> = PLAYERS.iter().filter_map(hero).collect();
    if players.is_empty() {
        return None;
    }
    let foe = |n: i32| {
        let at = FOES + n * 0xa4;
        let (kind, bars) = (ram.u8(at), ram.u8(at + 0x4a));
        // Health is the full bars still to come, 8 or 16 points each, and the points left in the current one.
        let left = (bars - 1) * if ram.u8(at + 3) & 128 != 0 { 16 } else { 8 } + ram.u8(at + 0x4b);
        let (x, z) = spot(at);
        (kind != 0 && kind < 0x50 && bars != 0).then(|| AxeFoe { x, z, left, full: None, id: Some(format!("{n}:{kind}")) })
    };
    Some(AxeView {
        players,
        foes: (0..5).filter_map(foe).collect(),
        stage: ram.u8(0x76b) + 1,
        stages: 7,
        stage_name: None,
        continues: Some(ram.u8(0x7e8)),
        health_word: Some("life bars"),
    })
}
