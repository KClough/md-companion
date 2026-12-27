// SPDX-License-Identifier: GPL-3.0-only
//! Where Alien Soldier keeps what is read here: work RAM, the same in both cartridges.

use shared::Bytes;

/// The game's own copy of the pad after its last read: bits as the pad has them, buttons as the options screen gives
/// them out.
pub const PAD_HELD: i32 = 0xf706;
/// Bit 6: a fight is on and may be paused. Bit 7: paused.
pub const CONTROL: i32 = 0xf705;
/// Which of the pad's bits the options screen gives to weapon select, shot and jump (6, 4 and 5 at first).
pub const SELECT_SOURCE: i32 = 0xff20;
pub const SHOT_SOURCE: i32 = 0xff22;
pub const JUMP_SOURCE: i32 = 0xff24;
/// Frames the game stands still after a hard hit; negative while it runs.
pub const FREEZE: i32 = 0x813c;
/// Not zero while the hero falls in defeat.
pub const DEFEAT: i32 = 0x80e6;
/// Not zero while the game itself moves the hero.
pub const SCRIPTED: i32 = 0xa02a;
pub const HEALTH: i32 = 0xa216;
pub const FULL_HEALTH: i32 = 0xa218;
/// The weapon in use; `CHOOSING` and up while weapons are being chosen.
pub const WEAPON_STATE: i32 = 0xa21c;
pub const CHOOSING: i32 = 0x12;
/// 0: he shoots while moving. 2: he stands still to shoot.
pub const SHOT_MODE: i32 = 0xa22a;
/// The chosen slot, times two.
pub const SLOT: i32 = 0xa24e;
/// Four words: the weapon in each slot, times two.
pub const WEAPONS: i32 = 0xa250;
/// Four words each: ammunition now, and at most.
pub const AMMO: i32 = 0xa260;
pub const FULL_AMMO: i32 = 0xa268;
pub const BOSS_HEALTH: i32 = 0x8200;
pub const FULL_BOSS_HEALTH: i32 = 0x8202;
/// The hero's record: its kind (8) and its attribute word, bit 11 facing right, bit 12 head down.
pub const HERO: i32 = 0xa400;
pub const HERO_LOOK: i32 = 0xa40e;
/// What the main loop runs: `STAGE_PLAY` while a stage is played.
pub const SCENE: i32 = 0xa284;
pub const STAGE_PLAY: i32 = 0x10;
/// The stage, counted from 0, times two.
pub const STAGE: i32 = 0xa204;
/// The camera in the stage's own pixels.
pub const CAMERA_X: i32 = 0xa900;
pub const CAMERA_Y: i32 = 0xa904;
/// The stage as the game unpacks it for its column drawing: a layout of 32 by 32 chunk numbers, chunks of 8 by 8 block
/// numbers, blocks of 4 by 4 entries in the chip's own form.
pub const LAYOUT: i32 = 0x7000;
pub const CHUNKS: i32 = 0x6000;
pub const BLOCKS: i32 = 0x4000;

/// The routine that waits for the second press of shot: `subq.w #1`, `bmi`, `btst #4`.
const COUNTER_ROUTINE: [i32; 6] = [0x5378, 0x826a, 0x6b10, 0x082d, 0x0004, 0x006a];

/// Where the words of `code` stand in `from..to`.
pub fn find<'a>(rom: &'a [u8], code: &'a [i32], from: i32, to: i32) -> impl Iterator<Item = i32> + 'a {
    let there = move |&at: &i32| code.iter().zip((at..).step_by(2)).all(|(&word, at)| rom.u16(at) == word);
    (from..to).step_by(2).filter(there)
}

/// A copy whose code reads the pad and the hero where the two checked cartridges have them.
pub fn known_code(rom: &[u8]) -> bool {
    find(rom, &COUNTER_ROUTINE, 0x16000, 0x18000).next().is_some()
}

/// The player has the hero in hand: a fight is on, not paused, and nothing else moves him.
pub fn in_hand(ram: &[u8]) -> bool {
    ram.u8(CONTROL) & 0xc0 == 0x40 && ram.u16(HERO) == 8 && ram.u16(SCRIPTED) == 0 && ram.u16(DEFEAT) == 0
}
