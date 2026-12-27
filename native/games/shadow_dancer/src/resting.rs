// SPDX-License-Identifier: GPL-3.0-only
//! What the stage has still to start. The game goes through a list of the stage's hostages and enemies in work RAM and
//! starts each when it is 64 pixels beside the picture. A wider picture shows more than that, so each is started here
//! first, on a second processor and a copy of work RAM, by the game's own routines and for one turn, to see how it
//! stands. It stands still until the game starts it.

use crate::map;
use shared::{scratch, Bytes};
use std::collections::HashMap;
use std::rc::Rc;

/// The list: 8 bytes each: marks, number, kind, a detail, the place across and down. A word of ones ends it.
pub const LIST: i32 = 0x3080;
const ENTRIES: i32 = 64;
/// Marks: rescued or beaten, and started.
pub const OVER: i32 = 1;
const STARTED: i32 = 2;
/// Not 0: the game starts nothing more (a guardian's coming).
const HELD: i32 = 0x101e;
const CAMERA_X: i32 = 0x1f84;
const CAMERA_Y: i32 = 0x1f86;
/// Starts the thing of list entry A3 in slot A1, at D5; gives the thing A0 its turn.
const START: u32 = 0x12238;
const TURN: u32 = 0xe9be;
const STARTER: u32 = 0xff104e;
/// Enemies that come when the player reaches a line. Their list in work RAM is as the first, with a mark for one that came
/// before and waits where it was left. In the cartridge, by round and stage, 6 bytes each: the way the player goes (0
/// right, 1 left), the depth he walks at and the line; then the kind, the place, and for whom.
const COMERS: i32 = 0x3280;
const LEFT_BEHIND: i32 = 4;
const PLAYER_X: i32 = 0x1360;
const PLAYER_DEPTH: i32 = 0x135c;
/// Kinds from here on are guardians and what goes with them.
const GUARDIANS: i32 = 0x50;
/// Frames pass before the game has gone through its list: the enemy is still ours this far past the line.
const LATE: i32 = 16;
/// Starts the thing of entry A2 in slot A1, D4 as the cartridge has it.
const COME: u32 = 0x12058;
/// Not 0 while the game plays by itself before the title; and the level chosen in its menu, 0 to 2.
const DEMO: i32 = 0xd0c;
const LEVEL: i32 = 0xca2;
const SLOT: i32 = 0x1500;
const SLOT_SIZE: i32 = 0x78;
const STEPS: usize = 6000;
const STACK: u32 = 0xfe00;

/// A thing after its first turn, and where to show it, as the chip counts.
pub type Shown<'a> = (&'a [u8], i32, i32);

#[derive(Default)]
pub struct Resting {
    rom: Option<Rc<[u8]>>,
    /// By number in the list, kind and place: the thing after its first turn; none where it cannot be shown.
    seen: HashMap<(i32, i32, i32), Option<Vec<u8>>>,
}

impl Resting {
    pub fn forget(&mut self) {
        self.seen.clear();
    }

    /// Hands `draw` what rests between `from` and `to`, counted from the console's left edge.
    pub fn draw(&mut self, rom: &[u8], ram: &[u8], from: i32, to: i32, mut draw: impl FnMut(Shown)) {
        if ram.u16(HELD) != 0 {
            return;
        }
        let near = |at: i32| {
            let x = i32::from((ram.u16(at + 4) - ram.u16(CAMERA_X)) as i16);
            let y = i32::from((ram.u16(at + 6) - ram.u16(CAMERA_Y)) as i16);
            (x >= from && x <= to && (-64..=288).contains(&y)).then_some((x, y))
        };
        let waits = |at: i32| ram.u8(at) & (OVER | STARTED) == 0 && ram.u8(at + 2) != 0;
        for i in 0..ENTRIES {
            let at = LIST + i * 8;
            if ram.u16(at) == 0xffff {
                break;
            }
            if let Some((x, y)) = near(at).filter(|_| waits(at)) {
                if let Some(thing) = self.thing(rom, ram, i, at, 0) {
                    draw((thing, x + 128, y + 128));
                }
            }
        }
        // An enemy that is to come from past the edge the player walks to is shown standing there. One that comes from
        // behind him, or in the console's picture, cannot be: he would have walked past it.
        let Some(stage) = map::stage(ram) else { return };
        let lines = map::lines(rom, stage);
        let player = ram.u16(PLAYER_X);
        for i in 0..ENTRIES {
            let (at, line) = (COMERS + i * 8, lines + i * 6);
            if ram.u16(at) == 0xffff || (line + 6) as usize > rom.len() {
                break;
            }
            let Some((x, y)) = near(at).filter(|_| waits(at) && ram.u8(at + 2) < GUARDIANS) else { continue };
            if ram.u8(at) & LEFT_BEHIND == 0 {
                let way = rom.u8(line) >> 6;
                let reach = (rom.u16(line) & 0x7ff) * 8;
                let past = ram.u16(at + 4) - (reach - 128).max(160);
                let gone = match way {
                    0 => past < 320 || player >= reach + LATE,
                    1 => past > 0 || player <= reach - LATE,
                    _ => true,
                };
                let depth = (rom.u8(line) >> 3 & 7) == (ram.u8(PLAYER_DEPTH + 1) & 7);
                if gone || !depth || !for_level(ram, rom.u8(line + 5) & 3) {
                    continue;
                }
            }
            if let Some(thing) = self.thing(rom, ram, ENTRIES + i, at, line) {
                draw((thing, x + 128, y + 128));
            }
        }
    }

    fn thing(&mut self, rom: &[u8], ram: &[u8], number: i32, entry: i32, line: i32) -> Option<&[u8]> {
        let code = self.rom.get_or_insert_with(|| Rc::from(rom));
        let key = (number, ram.u8(entry + 2), ram.u16(entry + 4));
        self.seen.entry(key).or_insert_with(|| start(code, ram, entry, line)).as_deref()
    }
}

fn for_level(ram: &[u8], whom: i32) -> bool {
    let level = if ram.u8(DEMO) != 0 { 0 } else { ram.u8(LEVEL) };
    whom == 0
        || match level {
            0 => whom < 2,
            1 => whom < 3,
            _ => whom != 1,
        }
}

/// `line` is 0 for the first list.
fn start(rom: &Rc<[u8]>, ram: &[u8], entry: i32, line: i32) -> Option<Vec<u8>> {
    let mut bytes = ram.to_vec();
    bytes[SLOT as usize..(SLOT + SLOT_SIZE) as usize].fill(0);
    let (x, y) = (ram.u16(entry + 4), ram.u16(entry + 6));
    // The camera where the thing stands just inside the picture's right edge.
    bytes[CAMERA_X as usize..][..2].copy_from_slice(&((x - 300) as u16).to_be_bytes());
    let mut r = [0; 16];
    r[5] = (x as u32) << 16 | y as u32;
    r[8] = STARTER;
    r[9] = 0xff0000 | SLOT as u32;
    r[10] = 0xff0000 | entry as u32;
    r[11] = r[10];
    if line != 0 {
        r[4] = rom.u32(line + 2);
    }
    let bytes = scratch::call(rom, bytes, if line != 0 { COME } else { START }, STACK, &mut r, STEPS)?;
    r[8] = 0xff0000 | SLOT as u32;
    let bytes = scratch::call(rom, bytes, TURN, STACK, &mut r, STEPS)?;
    let thing = bytes[SLOT as usize..(SLOT + SLOT_SIZE) as usize].to_vec();
    let pictures = (thing.u32(0xc) & 0xff_ffff) as usize;
    // Begun, not hidden, and where the list has it.
    let good = thing[1] & 1 != 0
        && thing[1] & 0x10 == 0
        && (0x200..rom.len()).contains(&pictures)
        && i32::from((thing.u16(8) - x) as i16).abs() <= 8;
    good.then_some(thing)
}
