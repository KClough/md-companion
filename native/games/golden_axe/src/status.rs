// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show of a fight, from work RAM.

use shared::axepages::{AxeFoe, AxeHero, AxeView};
use shared::facts::Table;
use shared::Bytes;

pub struct Heroes {
    pub name: &'static str,
    pub most: i32,
    pub harm: &'static [i32],
}

/// By the hero's number in the player's record: name, most pots, and what a cast takes by the pots held.
pub static HEROES: &[Heroes] = &[
    Heroes { name: "Ax Battler", most: 6, harm: &[0, 4, 4, 8, 8, 16, 24] },
    Heroes { name: "Tyris Flare", most: 9, harm: &[0, 4, 4, 4, 4, 8, 16, 24, 32, 40] },
    Heroes { name: "Gilius", most: 4, harm: &[0, 4, 8, 8, 16] },
];
/// The kinds of foe by the number in their record, and the strength the cartridge gives each when it appears.
pub static FULL: Table<i32, i32> = Table(&[
    (46, 16),
    (47, 24),
    (48, 40),
    (49, 16),
    (50, 16),
    (51, 24),
    (52, 24),
    (53, 24),
    (54, 32),
    (55, 24),
    (56, 16),
    (57, 16),
    (58, 24),
    (59, 24),
    (60, 24),
    (61, 32),
    (62, 24),
    (63, 32),
    (64, 48),
    (65, 64),
    (66, 16),
    (67, 24),
    (68, 24),
    (69, 32),
    (70, 24),
    (71, 64),
    (72, 64),
    (73, 64),
    (76, 128),
]);
pub static PLAYERS: &[[i32; 4]] = &[
    // number, its bit in the active flags, its counters, its fighter's record
    [1, 2, 0xfe7c, 0xd000],
    [2, 1, 0xfe8c, 0xd080],
];
/// The eight fighters that are not players.
pub const FOES: i32 = 0xd100;

/// None while no fight is on.
pub fn view(ram: &[u8]) -> Option<AxeView> {
    let stage = ram.u16(0xfe2c) + 1;
    let active = ram.u8(0xc105) & 3;
    if active == 0 || stage > 8 || ram.u16(0xc202) < 20 {
        return None;
    }
    // With either of these set the game gives foes and spells other figures, which have not been looked at.
    let plain = ram.u8(0xc104) & 6 == 0;
    let spot = |at: i32| (ram.u16(at + 0x1c) - 0x80, ram.u16(at + 0x20));
    let player = |&[number, bit, base, body]: &[i32; 4]| {
        let hero = HEROES.get(ram.u8(base + 7) as usize);
        let (x, z) = spot(body);
        (active & bit != 0).then(|| AxeHero {
            number,
            name: hero.map_or(format!("Player {number}"), |h| h.name.into()),
            x,
            z,
            lives: ram.u8(base),
            health: ram.u8(base + 2),
            magic: ram.u8(base + 4),
            most: hero.map(|h| h.most),
            harm: hero.filter(|_| plain).map(|h| h.harm),
            spends: None,
        })
    };
    let foe = |n: i32| {
        let at = FOES + n * 0x80;
        let full = *FULL.get(ram.u8(at) & 127)?;
        let left = ram.u8(at + 0x64);
        let (x, z) = spot(at);
        // Bit 7 says the game has set the fighter up; a spell reaches only those from -64 to 368 across.
        let there = ram.u8(at) & 128 != 0 && left != 0 && (-64..368).contains(&x);
        there.then(|| AxeFoe { x, z, left, full: Some(full).filter(|_| plain && left <= full), id: None })
    };
    Some(AxeView {
        players: PLAYERS.iter().filter_map(player).collect(),
        foes: (0..8).filter_map(foe).collect(),
        stage,
        stages: 8,
        stage_name: None,
        continues: Some(ram.u8(0xfe34)),
        health_word: None,
    })
}
