// SPDX-License-Identifier: GPL-3.0-only
//! What the second screen reads from work RAM.

use crate::memory::*;
use shared::{Bytes, View};

/// By the game's number for a weapon, halved. Each was chosen on the weapon screen and its number read.
const NAMES: [&str; 6] = ["Buster", "Ranger", "Flame", "Homing", "Sword", "Lancer"];

#[derive(Clone)]
pub struct Weapon {
    pub name: &'static str,
    /// Ammunition left, in hundredths.
    pub left: i32,
    pub chosen: bool,
}
say::fields!(Weapon { name, left, chosen });

#[derive(Clone)]
pub struct Status {
    pub stage: i32,
    pub health: i32,
    pub full: i32,
    /// At full health the dash burns whatever it passes through, and costs health.
    pub burns: bool,
    /// Shoots while moving, or stands still to shoot.
    pub moving: bool,
    pub weapons: Vec<Weapon>,
    /// The guardian's health in hundredths, while there is one.
    pub boss: Option<i32>,
}
say::fields!(Status { stage, health, full, burns, moving, weapons, boss });

#[derive(Clone, Default)]
pub struct Seen {
    /// None outside a stage.
    pub game: Option<Status>,
}
say::fields!(Seen { game });

fn share(now: i32, full: i32) -> i32 {
    if full > 0 {
        ((now * 100 + full - 1) / full).min(100)
    } else {
        0
    }
}

pub fn status(ram: &[u8]) -> Option<Status> {
    if ram.u16(SCENE) != STAGE_PLAY || ram.u16(HERO) != 8 {
        return None;
    }
    let (health, full, boss) = (ram.u16(HEALTH), ram.u16(FULL_HEALTH), ram.u16(BOSS_HEALTH));
    let weapon = |slot: i32| Weapon {
        name: NAMES.get((ram.u16(WEAPONS + slot) >> 1) as usize).copied().unwrap_or("Weapon"),
        left: share(ram.u16(AMMO + slot), ram.u16(FULL_AMMO + slot)),
        chosen: ram.u16(SLOT) == slot,
    };
    Some(Status {
        stage: (ram.u16(STAGE) >> 1) + 1,
        health,
        full,
        burns: health > 0 && health >= full,
        moving: ram.u16(SHOT_MODE) == 0,
        weapons: [0, 2, 4, 6].map(weapon).into(),
        boss: (boss > 0).then(|| share(boss, ram.u16(FULL_BOSS_HEALTH))),
    })
}

#[derive(Default)]
pub struct Reader {
    /// Whether the cartridge is one that is read, once looked at.
    known: Option<bool>,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let known = *self.known.get_or_insert_with(|| known_code(rom));
        Seen { game: known.then(|| status(ram)).flatten() }
    }
}
