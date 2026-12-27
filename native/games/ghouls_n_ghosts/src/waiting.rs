// SPDX-License-Identifier: GPL-3.0-only
//! Things that stand in the stage but that the game has not started yet, for the picture beside the console's.
//!
//! Each time the player gets 384 pixels further, $28EE6 copies the next group of the stage's list to the pools: a thing's
//! place, its boxes and its start routine (+$2C), with only bit 2 of +8 set. $15AE0 starts it when it is in both boxes of
//! its entry at $14F88 ($14F38, $14F4E); the first is the smaller one for all that can be seen. For most it ends 48 or 64
//! pixels past the console's picture, so in a wider one they would appear out of nothing. A started thing that leaves the
//! second box sleeps where it is (bit 4 of +8, $15B72) and is not listed until it is back.
//!
//! What a waiting thing looks like at first is found by letting the game start it on copies.

use crate::sprites::{self, Sprites, ASKS, CAMERA_X, CAMERA_Y};
use mdengine::m68k::M68k;
use shared::twin::Twin;
use shared::Bytes;
use std::collections::{BTreeMap, BTreeSet};
use widescreen::Sprite;

/// The pools, and where the loop over each looks at the thing in A1; D7 counts those that are left.
const POOLS: [(i32, i32, i32); 5] =
    [(0x5b00, 0x7400, 0x159b2), (0x7400, 0x8000, 0x15a14), (0x8000, 0x9400, 0x15a4a), (0x9400, 0x9800, 0x15a80), (0x9800, 0xb000, 0x15964)];
/// The first instruction of each (tst.b $8(a1)), and that of the routine that compares a place with a box, before the
/// table of boxes (move.w (a1),d0): elsewhere in an unknown revision, and then nothing is looked at.
const LOOKS: u32 = 0x4a29_0008;
const COMPARES: i32 = 0x14f64;
const PLACE: u32 = 0x3029_0000;
const THING: i32 = 0x80;
const BOXES: i32 = 0x14f88;
/// The camera the game compares places with, and the player's place.
const EYE_X: i32 = 0xb014;
const EYE_Y: i32 = 0xb01e;
const PLAYER: i32 = 0xb2ce;
const PLAYER_X: i32 = 0xb2d2;
/// Bits of +8.
const WAITS: i32 = 4;
const SLEEPS: i32 = 0x10;
const LIVES: i32 = 1;
/// A thing is started, sets itself up and asks to be listed in turns after one another.
const TURNS: usize = 6;
const STEPS: usize = 20000;
/// Further to a side than this from the camera's place no picture reaches.
const NEAR: std::ops::Range<i32> = -224..608;

struct Pose {
    /// Where it waits and what starts it: another thing may get the same record.
    who: (i32, i32, i32),
    /// Counted from its place.
    sprites: Vec<Sprite>,
    /// Turns since the game started it, until it is listed.
    started: usize,
}

#[derive(Default)]
pub struct Waiting {
    twin: Option<Twin>,
    moved: i32,
    poses: BTreeMap<i32, Pose>,
}

fn put(ram: &mut [u8], at: i32, word: i32) {
    // A state from elsewhere may hold any address.
    if let Some(place) = ram.get_mut(at as usize..at as usize + 2) {
        place.copy_from_slice(&(word as u16).to_be_bytes());
    }
}

impl Waiting {
    pub fn power_on(&mut self, rom: &[u8], moved: i32) {
        let known = POOLS.iter().all(|&(_, _, turn)| rom.u32(turn + moved) == LOOKS) && rom.u32(COMPARES + moved) == PLACE;
        *self = Waiting { twin: known.then(|| Twin::new(rom.to_vec())), moved, poses: BTreeMap::new() };
    }

    pub fn forget(&mut self) {
        self.poses.clear();
    }

    /// Called when a list is begun. `asked`: the things that wanted to be in it.
    pub fn add(&mut self, cpu: &M68k, rom: &[u8], ram: &[u8], asked: &BTreeSet<i32>, list: &mut Sprites) {
        for (from, to, turn) in POOLS {
            for thing in (from..to).step_by(THING as usize) {
                let state = ram.u8(thing + 8);
                if state == 0 || asked.contains(&thing) {
                    self.poses.remove(&thing);
                    continue;
                }
                if state & (SLEEPS | LIVES) == SLEEPS && ram.u8(thing + 0x26) == 0 {
                    sprites::add(list, rom, ram, thing, None);
                    continue;
                }
                let (x, y) = (ram.u16(thing), ram.u16(thing + 4));
                if state == WAITS {
                    let who = (x, y, ram.address(thing + 0x2c));
                    if !NEAR.contains(&i32::from((x - ram.u16(EYE_X)) as i16)) {
                        continue;
                    }
                    if self.poses.get(&thing).is_none_or(|pose| pose.who != who) {
                        let Some(pose) = self.ask(cpu, ram, thing, turn, who) else { continue };
                        self.poses.insert(thing, pose);
                    }
                }
                let Some(pose) = self.poses.get_mut(&thing) else { continue };
                if state != WAITS {
                    pose.started += 1;
                    if pose.started > TURNS {
                        self.poses.remove(&thing);
                        continue;
                    }
                }
                let across = i32::from((pose.who.0 - ram.u16(CAMERA_X)) as i16);
                let down = i32::from((pose.who.1 - ram.u16(CAMERA_Y)) as i16);
                list.extras.extend(pose.sprites.iter().map(|s| Sprite { x: across + s.x, y: s.y - down, ..*s }));
            }
        }
    }

    /// What a waiting thing looks like once started. None while it is too high or too low to be started here.
    fn ask(&mut self, cpu: &M68k, live: &[u8], thing: i32, turn: i32, who: (i32, i32, i32)) -> Option<Pose> {
        let twin = self.twin.as_mut()?;
        let bounds = BOXES + self.moved + live.u8(thing + 0x23) * 16;
        let [left, width, below, height] = std::array::from_fn(|n| twin.rom().u16(bounds + n as i32 * 2));
        let (x, y, _) = who;
        if !(0..=height).contains(&(i32::from((y - live.u16(EYE_Y)) as i16) + below)) {
            return None;
        }
        // The camera and the player as they are when it comes into its box, on the side where it is now.
        let eye = live.u16(EYE_X);
        let ahead = i32::from((x - eye) as i16) + left > width / 2;
        let there = if ahead { x + left - width } else { x + left };
        let ram = &mut twin.ram_mut()[..];
        ram.copy_from_slice(live);
        for at in [PLAYER_X, live.u16(PLAYER)] {
            put(ram, at, live.u16(at) + there - eye);
        }
        put(ram, EYE_X, there);
        put(ram, CAMERA_X, x);
        put(ram, CAMERA_Y, y);
        let mut r = cpu.r;
        r[7] = 1;
        r[9] = 0xffff_0000 | thing as u32;
        r[13] = 0xffff_8000;
        r[15] = r[15].wrapping_sub(4);
        let mut pose = Pose { who, sprites: Vec::new(), started: 0 };
        for _ in 0..TURNS {
            let ram = &mut twin.ram_mut()[..];
            put(ram, (r[15] & 0xffff) as i32, 0);
            put(ram, (r[15] & 0xffff) as i32 + 2, 0);
            twin.start((turn + self.moved) as u32, r);
            let mut asks = false;
            let moved = self.moved as u32;
            let back = twin.run(0, STEPS, |cpu, _| asks |= cpu.r[9] & 0xffff == thing as u32 && ASKS.contains(&cpu.pc.wrapping_sub(moved)));
            if !back || twin.ram()[..].u8(thing + 8) == 0 {
                break;
            }
            if asks {
                let mut found = Sprites::default();
                sprites::add(&mut found, twin.rom(), &twin.ram()[..], thing, None);
                pose.sprites = found.extras;
                break;
            }
        }
        Some(pose)
    }
}
