// SPDX-License-Identifier: GPL-3.0-only
//! The things beside the console's picture. The game keeps everything alive for a good way past its picture, but lists the
//! sprites only of what is within 96 pixels of it. Its builder ($14CA) is watched here: what it leaves out for being too
//! far is listed too, and a piece whose place does not fit the chip's nine bits gets its whole place. What the scene has
//! still to start, an enemy or a crate more than 64 pixels past the picture, is started first on a second processor and a
//! copy of work RAM, by the game's own routines, to see how it stands. It stands still until the game starts it.

use crate::level::{fixtures, CAMERA_X, CAMERA_Y, SHAKE};
use mdengine::game::Watches;
use mdengine::genesis::Board;
use mdengine::m68k::M68k;
use shared::{scratch, Bytes};
use std::collections::HashMap;
use std::rc::Rc;
use widescreen::Sprite;

/// A list is begun (two places), a thing has been asked about its flags, and the picture's interrupt.
const BEGIN: [u32; 2] = [0x149a, 0x2b2a];
const ASKED: u32 = 0x14e6;
const INTERRUPT: u32 = 0x522;
/// By number of a picture: where its pieces are, from the table's start.
const PICTURES: i32 = 0x43222;
/// Bytes before the pieces of a picture: the box it is hit in.
const HEAD: i32 = 4;
/// In a thing: its flags, look, picture, place.
const LOOK: i32 = 8;
const PICTURE: i32 = 0xa;
const X: i32 = 0x20;
const Y: i32 = 0x24;
const FAR: u32 = 0x80;
const HIDDEN: u32 = 0x800;
const MOST: usize = 160;

/// The scene's enemies: place, flags (the first bit: started) and kind, 8 bytes each.
const ENEMIES: i32 = 0x3810;
const ENEMY_COUNT: i32 = 32;
const STARTED: i32 = 0x8000;
/// An enemy who comes again and again from out of sight.
const AGAIN: i32 = 0x1000;
/// One bit for each of the scene's fixtures: started, or done with.
pub const FIXTURES_OUT: i32 = 0x3808;
/// Empties the lists of things; one turn of the enemies, and one of the fixtures, each starting what is near.
const EMPTY: u32 = 0x13d8;
const ENEMY_TURN: u32 = 0x125d2;
const FIXTURE_TURN: u32 = 0x26f42;
/// The game's lists of things, in the order they are drawn: a pointer each.
const LISTS: [i32; 9] = [0x5ebc, 0x5ec2, 0x5ec8, 0x5ece, 0x5ed4, 0x5eda, 0x5ee0, 0x5ee6, 0x5eec];
const PLAYER: i32 = 0x5ec2;
const NEXT: i32 = 0x50;
const SIZE: i32 = 0x54;
const STEPS: usize = 60000;
/// Where the second processor's stack is in the copy of work RAM.
const STACK: u32 = 0xfe00;

#[derive(Clone)]
struct List {
    /// By sprite number: the place across, in the picture, of the thing it belongs to.
    across: [i32; 80],
    sprites: Vec<Sprite>,
    camera: [i32; 2],
}

impl Default for List {
    fn default() -> Self {
        List { across: [0; 80], sprites: Vec::new(), camera: [0; 2] }
    }
}

#[derive(Default)]
pub struct Pieces {
    making: List,
    shown: List,
    /// Pixels wanted beside the console's picture.
    pub left: i32,
    pub right: i32,
    /// The scene whose resting things are shown.
    pub scene: Option<i32>,
    /// The things of each enemy or fixture not yet started, as the game keeps them.
    rest: HashMap<i32, Vec<Vec<u8>>>,
    rom: Option<Rc<[u8]>>,
}

impl Pieces {
    pub fn watch(watches: &mut Watches) {
        BEGIN.into_iter().chain([ASKED, INTERRUPT]).for_each(|at| watches.code(at));
    }

    /// The sprites that belong to the picture being shown.
    pub fn sprites(&self) -> &[Sprite] {
        &self.shown.sprites
    }

    /// The place across of the thing that sprite `n` belongs to.
    pub fn across(&self, n: usize) -> i32 {
        self.shown.across[n]
    }

    /// After a jump to a saved moment nothing listed before holds.
    pub fn forget(&mut self) {
        (self.making, self.shown) = (List::default(), List::default());
        self.rest.clear();
    }

    pub fn reached(&mut self, cpu: &M68k, board: &Board) {
        let (ram, rom) = (&board.mem.ram[..], board.mem.rom());
        let wide = self.left + self.right > 0;
        match cpu.pc {
            ASKED => {
                let thing = (cpu.r[8] & 0xffff) as i32;
                // D2 has the two flags that keep a thing off the list, D6 the number of the next piece.
                if cpu.r[2] & (FAR | HIDDEN) == 0 {
                    let x = ram.s16(thing + X) - self.making.camera[0];
                    self.making.across.iter_mut().skip((cpu.r[6] & 0xff) as usize).for_each(|a| *a = x);
                } else if cpu.r[2] & HIDDEN == 0 && wide {
                    add(&mut self.making, rom, ram, thing, [self.left, self.right]);
                }
            }
            INTERRUPT => {
                self.shown.clone_from(&self.making);
                if wide && self.scene.is_some() {
                    self.resting(rom, ram);
                }
            }
            _ => {
                self.making = List { camera: [ram.s16(CAMERA_X), ram.s16(CAMERA_Y) + ram.s16(SHAKE)], ..List::default() };
            }
        }
    }

    fn resting(&mut self, rom: &[u8], ram: &[u8]) {
        let Some(scene) = self.scene else { return };
        let [camera_x, camera_y] = self.shown.camera;
        let span = camera_x - self.left - 64..=camera_x + 320 + self.right + 64;
        let near = |x: i32, y: i32| span.contains(&x) && (y - camera_y - 112).abs() <= 200;
        let code = self.rom.get_or_insert_with(|| Rc::from(rom)).clone();
        let mut wanted = Vec::new();
        for n in 0..ENEMY_COUNT {
            let at = ENEMIES + n * 8;
            let (x, y) = (ram.s16(at), ram.s16(at + 2));
            if ram.u16(at + 4) & (STARTED | AGAIN) == 0 && near(x, y) {
                wanted.push((n, ENEMY_TURN, n, x, y));
            }
        }
        let out = ram.u32(FIXTURES_OUT);
        for f in fixtures(rom, scene) {
            if out >> f.number & 1 == 0 && near(f.x, f.y) {
                wanted.push((ENEMY_COUNT + f.number as i32, FIXTURE_TURN, f.number as i32, f.x, f.y));
            }
        }
        for (key, turn, number, x, y) in wanted {
            let things = self.rest.entry(key).or_insert_with(|| start(&code, ram, turn, number, x, y));
            for thing in things {
                add(&mut self.shown, rom, thing, 0, [self.left, self.right]);
            }
        }
    }
}

/// The builder's own sums for a thing.
fn add(list: &mut List, rom: &[u8], ram: &[u8], thing: i32, [left, right]: [i32; 2]) {
    let x = ram.s16(thing + X) - list.camera[0];
    let y = ram.s16(thing + Y) - list.camera[1];
    if !(-64..=288).contains(&y) || x < -left - 96 || x > 416 + right {
        return;
    }
    let picture = ram.u16(thing + PICTURE);
    if picture == 0 || picture > 0x3c0 {
        return;
    }
    let look = ram.u16(thing + LOOK);
    let mut at = PICTURES + HEAD + rom.u16(PICTURES + picture * 2);
    while list.sprites.len() < MOST {
        let size = rom.u8(at + 4) >> 1;
        let mut dx = i32::from(rom.u8(at) as i8);
        let mut dy = i32::from(rom.u8(at + 1) as i8);
        if look & 0x800 != 0 {
            dx = -(dx + 8 * ((size >> 2 & 3) + 1));
        }
        if look & 0x1000 != 0 {
            dy = -(dy + 8 * ((size & 3) + 1));
        }
        let attr = (rom.u16(at + 2) + (look & 0x7ff) ^ (look & 0xf800)) & 0xffff;
        list.sprites.push(Sprite { x: x + dx, y: y + dy, size, attr, bank: false });
        if rom.u8(at + 5) != 0 {
            break;
        }
        at += 6;
    }
}

/// Lets the game's routine start one thing alone, with the camera beside it, and gives it a second turn.
fn start(rom: &Rc<[u8]>, ram: &[u8], turn: u32, number: i32, x: i32, y: i32) -> Vec<Vec<u8>> {
    let put = |ram: &mut [u8], at: i32, value: i32| ram[at as usize..][..2].copy_from_slice(&(value as u16).to_be_bytes());
    // A3 holds the player's record in all three routines.
    let call = |ram: Vec<u8>, routine: u32| {
        let mut registers = [0; 16];
        registers[11] = ram.u32(PLAYER);
        scratch::call(rom, ram, routine, STACK, &mut registers, STEPS)
    };
    let Some(mut bytes) = call(ram.to_vec(), EMPTY) else { return Vec::new() };
    // The scene is under way, and it is a moment when things start.
    for at in [0x20, 0x22, 0x28] {
        put(&mut bytes, at, 0);
    }
    bytes[0x39f7] &= !1;
    put(&mut bytes, CAMERA_X, x - 300);
    put(&mut bytes, CAMERA_Y, y - 150);
    // Everything else has started already.
    for n in 0..ENEMY_COUNT {
        if turn != ENEMY_TURN || n != number {
            put(&mut bytes, ENEMIES + n * 8 + 4, STARTED);
        }
    }
    let mask: u32 = if turn == FIXTURE_TURN { !(1 << number) } else { !0 };
    bytes[FIXTURES_OUT as usize..][..4].copy_from_slice(&mask.to_be_bytes());
    let player = bytes.u16(PLAYER + 2);
    put(&mut bytes, player + X, x - 150);
    put(&mut bytes, player + Y, y);
    let Some(bytes) = call(bytes, turn).and_then(|bytes| call(bytes, turn)) else { return Vec::new() };
    let mut things = Vec::new();
    for list in LISTS.into_iter().filter(|&list| list != PLAYER) {
        let mut p = list;
        for _ in 0..12 {
            if bytes.u16(p) != 0xff {
                break;
            }
            let at = bytes.u16(p + 2);
            if at < 0x412e || at + SIZE > 0x5eb6 {
                break;
            }
            let thing = bytes[at as usize..(at + SIZE) as usize].to_vec();
            // Alive, to be seen, and where the scene has it.
            let seen = thing.u16(0) & (STARTED | HIDDEN as i32) == STARTED;
            if seen && (thing.s16(X) - x).abs() <= 24 && (thing.s16(Y) - y).abs() <= 48 {
                things.push(thing);
            }
            p = at + NEXT;
        }
    }
    things
}
