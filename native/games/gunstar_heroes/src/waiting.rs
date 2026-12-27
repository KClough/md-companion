// SPDX-License-Identifier: GPL-3.0-only
//! Things ahead that the game has not started yet, for the picture to the right of the console's.
//!
//! A stage has a list of them ($1ADC6), in the order of their places: twelve bytes each, with x, y, kind, variant, and the
//! first and last place in work RAM it may take. $1ACF0 starts the next one once the console's right edge has come to its
//! x, never earlier, and moves the pointer at $FFA20E on. What a thing looks like at first is found by letting the game
//! start it on copies of the cartridge and work RAM, and build its sprites there.

use crate::wideview::{CAMERA_X, CAMERA_Y, SCREEN_HEIGHT, SCREEN_WIDTH};
use shared::twin::Twin;
use shared::Bytes;
use std::collections::HashMap;
use widescreen::Sprite;

/// Where the game is in the stage's list: a list of pointers, closed by one to a thing at x $7FFF.
const NEXT: i32 = 0xa20e;
const LAST: i32 = 0x7fff;
/// Kinds that stand in the stage from the start. The others are fights, or only set something off.
const STANDING: [i32; 13] = [0xbc, 0xc4, 0x144, 0x168, 0x2a0, 0x2b0, 0x2b4, 0x2b8, 0x37c, 0x3dc, 0x3e0, 0x3e4, 0x418];
/// One that hovers: its wings beat while it waits, for at most so many frames before they begin again.
const FLYING: i32 = 0x144;
const BEATS: usize = 64;
/// Starts the thing at A4 of the list.
const START: u32 = 0x1ad32;
/// Begins a list of sprites.
const FRESH: u32 = 0x1e6e;
/// Puts the sprites of the players, of the object at $A800 and of all objects in the queue on it.
const BUILD: u32 = 0x1c40;
/// By kind: an object's own routine.
const ROUTINES: i32 = 0x54c;
const OBJECTS: i32 = 0xc800;
const OBJECTS_END: i32 = 0xe000;
const OBJECT: usize = 0x60;
const QUEUE: i32 = 0xed00;
const QUEUE_COUNT: i32 = 0xf75a;
const FIRST_SPRITE: i32 = 0xf756;
const SPRITES: i32 = 0xe000;
/// Added to the height of every sprite while the ground shakes.
const SHAKE: i32 = 0xa012;
/// For the copies.
const STACK: i32 = 0xfe00;
const STEPS: usize = 20000;
/// No sprite reaches further than this from its thing's place.
const REACH: i32 = 64;

fn put(ram: &mut [u8], at: i32, word: i32) {
    ram[at as usize..][..2].copy_from_slice(&(word as u16).to_be_bytes());
}

#[derive(Default)]
pub struct Waiting {
    twin: Option<Twin>,
    /// The sprites of each thing, counted from its place, frame by frame, by its address in the cartridge.
    poses: HashMap<i32, Vec<Vec<Sprite>>>,
    next: i32,
    frame: usize,
}

impl Waiting {
    pub fn power_on(&mut self, rom: &[u8]) {
        let holds = |at: u32, long: i32| rom.u32(at as i32) as i32 == long;
        let known = holds(START, 0x3a6c_0008) && holds(FRESH, 0x743f_41f8) && holds(BUILD, 0x1838_be00);
        *self = Waiting { twin: known.then(|| Twin::new(rom.to_vec())), ..Waiting::default() };
    }

    /// Another moment was loaded.
    pub fn forget(&mut self) {
        self.poses.clear();
    }

    /// Adds the sprites of what waits up to `right` pixels from the left of the console's picture, whose corner is at
    /// `corner` in the stage, and before the stage's `end`.
    pub fn add(&mut self, rom: &[u8], ram: &[u8], corner: (i32, i32), right: i32, end: i32, out: &mut Vec<Sprite>) {
        let Some(twin) = &mut self.twin else { return };
        self.frame = self.frame.wrapping_add(1);
        let next = ram.address(NEXT);
        if next != std::mem::replace(&mut self.next, next) {
            self.poses.clear();
        }
        for at in (next..rom.len() as i32 - 4).step_by(4) {
            let thing = rom.address(at);
            if next <= 0 || thing <= 0 || thing + 12 > rom.len() as i32 {
                return;
            }
            let (place, y, kind) = (rom.u16(thing), rom.u16(thing + 2), rom.u16(thing + 4));
            let (x, y) = (place - corner.0, y - corner.1);
            if place == LAST || place >= end || x >= right + REACH {
                return;
            }
            if x < SCREEN_WIDTH || !(-REACH..SCREEN_HEIGHT + REACH).contains(&y) || !STANDING.contains(&kind) {
                continue;
            }
            let poses = self.poses.entry(thing).or_insert_with(|| ask(twin, rom, ram, thing));
            if poses.is_empty() {
                continue;
            }
            out.extend(poses[self.frame % poses.len()].iter().map(|s| Sprite { x: x + s.x, y: y + s.y, ..*s }));
        }
    }
}

/// Runs a routine on the copies. The return address is 0.
fn call(twin: &mut Twin, pc: u32, r: [u32; 16]) -> bool {
    twin.ram_mut()[STACK as usize..][..4].fill(0);
    twin.start(pc, r);
    twin.run(0, STEPS, |_, _| {}) && !twin.strayed()
}

/// The sprites of a thing that has just started, counted from its place, and those of the next frames if it is one that hovers.
/// Nothing when they cannot be known.
fn ask(twin: &mut Twin, rom: &[u8], live: &[u8], thing: i32) -> Vec<Vec<Sprite>> {
    let ram = &mut twin.ram_mut()[..];
    ram.copy_from_slice(live);
    // Alone, with the camera where the game starts it.
    ram[OBJECTS as usize..OBJECTS_END as usize].fill(0);
    put(ram, CAMERA_X, rom.u16(thing) - SCREEN_WIDTH);
    let y = rom.u16(thing + 2) - ram.u16(CAMERA_Y);
    let mut r = [0; 16];
    r[12] = thing as u32;
    r[15] = 0xffff_0000 | STACK as u32;
    if !call(twin, START, r) {
        return Vec::new();
    }
    // The thing, then what it makes in a later place, in the game's order. Twice: a soldier on a lift only comes to stand
    // on it in the second frame.
    for object in (OBJECTS..OBJECTS_END).step_by(OBJECT).chain((OBJECTS..OBJECTS_END).step_by(OBJECT)) {
        let kind = twin.ram()[..].u16(object);
        r[13] = 0xffff_0000 | object as u32;
        if kind != 0 && !call(twin, rom.u32(ROUTINES + kind), r) {
            return Vec::new();
        }
    }
    let ram = &mut twin.ram_mut()[..];
    let mut count = 0;
    for object in (OBJECTS..OBJECTS_END).step_by(OBJECT) {
        if ram.u16(object) != 0 {
            put(ram, QUEUE + count * 2, object);
            count += 1;
        }
    }
    put(ram, QUEUE_COUNT, count);
    put(ram, FIRST_SPRITE, 1);
    put(ram, SHAKE, 0);
    // The players and the object at $A800 are not drawn.
    for other in [0xa402, 0xa602, 0xa802] {
        put(ram, other, 0);
    }
    let mut poses = Vec::new();
    let mut first = Vec::new();
    while call(twin, FRESH, r) && call(twin, BUILD, r) {
        // The builder also moves the pictures of each object on.
        let objects = &twin.ram()[OBJECTS as usize..OBJECTS_END as usize];
        if poses.is_empty() {
            first = objects.to_vec();
        } else if objects == first || poses.len() == BEATS {
            break;
        }
        poses.push(built(&twin.ram()[..], y));
        if rom.u16(thing + 4) != FLYING {
            break;
        }
    }
    poses
}

/// The list of sprites on the copies, counted from a thing at the console's right edge and `y` pixels down.
fn built(ram: &[u8], y: i32) -> Vec<Sprite> {
    let mut sprites = Vec::new();
    let mut at = SPRITES;
    for _ in 0..80 {
        // Each entry names the one drawn behind it.
        at = SPRITES + ram.u8(at + 3) * 8;
        if at == SPRITES {
            break;
        }
        // The builder clears the Y of what is out of its reach.
        if ram.u16(at) != 0 {
            let (x, y) = (ram.u16(at + 6) - 128 - SCREEN_WIDTH, ram.u16(at) - 128 - y);
            sprites.push(Sprite { x, y, size: ram.u8(at + 2), attr: ram.u16(at + 4), bank: false });
        }
    }
    sprites
}
