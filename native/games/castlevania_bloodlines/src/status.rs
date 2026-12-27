// SPDX-License-Identifier: GPL-3.0-only
//! What the strip at the top shows. The addresses were read in the code that draws it ($BCCC to $BF30). Both strength
//! meters have twenty segments; only the player has a fixed health per segment.

use shared::Bytes;

/// The icon offsets at $BE9E index the four pictures at $BEAE.
static SPECIALS: [&str; 9] =
    ["None", "Sacred water", "Axe", "Boomerang", "Sacred water", "Axe", "Boomerang", "Special", "Special"];

/// The lit segments of the enemy's meter, which only the window has.
pub fn enemy_meter(vram: &[u8]) -> i32 {
    let mut lit = 0;
    for at in (0xb190..0xb1a4).step_by(2) {
        let tile = vram.u16(at);
        if !(0x851a..=0x851c).contains(&tile) {
            return 0;
        }
        lit += 0x851c - tile;
    }
    lit
}

/// A byte with a decimal digit in each half.
pub fn decimal(value: i32) -> i32 {
    (value >> 4) * 10 + (value & 15)
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Status {
    /// A stage is being played.
    pub on: bool,
    pub stage: i32,
    pub area: i32,
    pub character: &'static str,
    /// 80 when full.
    pub health: i32,
    pub enemy: i32,
    pub lives: i32,
    pub jewels: i32,
    pub special: &'static str,
    pub score: i64,
}
say::fields!(Status { on, stage, area, character, health, enemy, lives, jewels, special, score });

pub fn status(ram: &[u8], enemy: i32) -> Status {
    let stage = ram.u16(0x90ec) + 1;
    let area = if ram.u16(0xfa52) == 0x8502 { 10 } else { 0 } + ram.u16(0xfa54) - 0x8501;
    let on = ram.u16(0x90d0) == 4
        && (1..=6).contains(&stage)
        && ram.u16(0xfa4e) == 0x8501 + stage
        && ram.u16(0xfa50) == 0x851e
        && (1..=18).contains(&area);
    Status {
        on,
        stage,
        area,
        character: if ram.u16(0xfb08) == 1 { "Eric Lecarde" } else { "John Morris" },
        health: ram.u16(0x9c10).min(80),
        enemy,
        lives: decimal(ram.u8(0xfb2f)),
        jewels: decimal(ram.u8(0xfb0e)),
        special: SPECIALS.get(ram.u8(0x9c1f) as usize).unwrap_or(&"Unknown"),
        // $BCBC counts tens. The window's last zero is fixed.
        score: i64::from(ram.u32(0xfb04)) * 10,
    }
}
