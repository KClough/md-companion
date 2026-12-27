// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show of a fight, from work RAM.

use shared::axepages::{AxeFoe, AxeHero, AxeView};
use shared::Bytes;

/// By the game's stage number: the stage on the route, with the branch's letter.
pub static STAGES: &[&str] = &["1", "2A", "2B", "3A", "3B", "4A", "4B", "5A", "5B", "6B", "6A", "7", "8"];
/// Whoever casts: by the pots held, what each foe loses and how many pots are used up.
pub static HARM: &[i32] = &[0, 6, 6, 16, 16, 16, 32];
pub static SPENDS: &[i32] = &[0, 1, 1, 3, 3, 3, 6];
/// Number and record.
pub static PLAYERS: &[[i32; 2]] = &[[1, 0xc7a4], [2, 0xc904]];
/// The four fighters that are not players, $160 bytes each like the players.
pub const FOES: i32 = 0xca64;

/// None while no fight is on.
pub fn view(ram: &[u8]) -> Option<AxeView> {
    let stage = *STAGES.get(ram.u16(0xc776) as usize)?;
    if ram.u16(0xdcac) < 4 {
        return None;
    }
    // Across from the camera's left edge; the record at $DC9A keeps that edge plus 256.
    let spot = |at: i32| (ram.u16(at + 0x2e) - ram.u16(0xdca4), ram.u16(at + 0x26));
    let player = |&[number, at]: &[i32; 2]| {
        let extra = ram.u8(at + 0x13c);
        let (x, z) = spot(at);
        (ram.u8(at) != 0).then(|| AxeHero {
            number,
            name: format!("Player {number}"),
            x,
            z,
            lives: if extra == 255 { 0 } else { extra },
            health: ram.u8(at + 0x142),
            magic: ram.u8(at + 0x140),
            most: Some(6),
            harm: Some(HARM),
            spends: Some(SPENDS),
        })
    };
    let players: Vec<_> = PLAYERS.iter().filter_map(player).collect();
    if players.is_empty() {
        return None;
    }
    let foe = |n: i32| {
        let at = FOES + n * 0x160;
        let (kind, left) = (ram.u8(at), ram.u8(at + 0x142));
        let (x, z) = spot(at);
        (kind != 0 && left != 0).then(|| AxeFoe { x, z, left, full: None, id: Some(format!("{n}:{kind}")) })
    };
    Some(AxeView {
        players,
        foes: (0..4).filter_map(foe).collect(),
        // The first figure of the name.
        stage: i32::from(stage.as_bytes()[0] - b'0'),
        stages: 8,
        stage_name: Some(stage),
        continues: Some(ram.u8(0xc77c)),
        health_word: None,
    })
}
