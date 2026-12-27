// SPDX-License-Identifier: GPL-3.0-only
//! The things beside the console's picture. The game keeps a thing alive for a while past the edge but gives it no sprite
//! there: its two drawing passes are watched, and what they leave out is listed here. What a round's lists place further
//! ahead (enemies that come alone, prizes in the open, floating ground) stands at rest where it will come in, and what
//! the game has let go of on the left goes on out of the picture as it was.

use crate::map::{hop, CAMERA_X, CAMERA_Y, FLIGHT, ROUND};
use mdengine::m68k::M68k;
use shared::Bytes;
use widescreen::Sprite;

/// A thing is $90 bytes; A6 points at it in all the routines watched here.
const SIZE: i32 = 0x90;
const FIRST: i32 = 0x9648;
const THINGS: usize = 88;
/// The two passes at the point where a thing past the edge is left out.
const LEFT_OUT: u32 = 0x103ac;
const LEFT_OUT_PLAIN: u32 = 0x106ee;
/// A thing far past the edge is dropped.
const DROPPED: u32 = 0x1059e;
/// All things are drawn; the list goes to the chip.
const DRAWN: u32 = 0x10410;
const SENT: u32 = 0x102e4;
pub const WATCHED: [u32; 5] = [LEFT_OUT, LEFT_OUT_PLAIN, DROPPED, DRAWN, SENT];
/// Colours and tiles of a frame's pieces, by kind, round and frame.
const LOOKS: i32 = 0x1e5aa;
/// Bit 0: two players are in the game.
pub const PLAYERS: i32 = 0xc889;
const MOST: usize = 160;

/// A round's list of things ahead: ten bytes each, sorted by the camera's place at which it comes in.
struct Plan {
    lists: i32,
    /// The byte that says which group of looks is used.
    group: i32,
    /// Things of this list only two players meet are marked.
    marked: bool,
    /// The kind and the pointer to its steps and frames for a list's first word, or nothing for one that may not come.
    record: fn(&[u8], i32) -> Option<(i32, i32)>,
}

const PLANS: [Plan; 3] = [
    // Fruit and other prizes that stand in the open. Most stay hidden until the player is near them: those are not told.
    Plan {
        lists: 0x22ba0,
        group: 3,
        marked: true,
        record: |rom, t| {
            let steps = rom.u32(0x22590 + ((t & 0xf0) >> 2)) as i32 + (t & 15) * 4;
            (t & 0x30 == 0x10).then(|| ((t & 15) + 14, rom.u32(steps) as i32))
        },
    },
    // Enemies.
    Plan { lists: 0x227b8, group: 0, marked: true, record: |rom, t| Some(((t >> 4) & 0xff, rom.u32(0x2202e + ((t & 0xff0) >> 2)) as i32 + 8)) },
    // Floating ground.
    Plan { lists: 0x22aca, group: 2, marked: false, record: |rom, t| Some(((t >> 12) & 7, rom.u32(0x224f4 + ((t >> 12) & 7) * 4) as i32)) },
];
/// Where, by round, the game stops bringing enemies in.
const NO_MORE: i32 = 0xf488;

/// What the game let go of on the left: its pieces, and its own movement over the ground.
struct Leaving {
    x: i32,
    y: i32,
    own: i32,
    pieces: Vec<Sprite>,
}

fn place(ram: &[u8], thing: i32) -> (i32, i32) {
    (ram.s16(thing + 0x50) >> 4, ram.s16(thing + 0x4e) >> 4)
}

fn alive(ram: &[u8], thing: i32) -> bool {
    ram.u8(thing) & 0x80 != 0 && ram.u8(thing + 11) & 0x10 != 0 && !(ram.u8(thing + 0x14) & 0x80 != 0 && ram.u8(thing + 0x64) != 0)
}

/// The pieces of a frame, placed from the thing's own point, as the game's passes work them out. `looks` 0: a frame that
/// names its tiles itself.
fn frame(rom: &[u8], at: i32, mut looks: i32, flips: i32, colours: i32) -> Vec<Sprite> {
    let mut out = Vec::new();
    let end = rom.len() as i32;
    if at + 2 > end || looks + 2 > end {
        return out;
    }
    let plain = looks == 0;
    let count = rom.u16(at);
    if count >= 80 {
        return out;
    }
    let mut from = at + 2;
    for _ in 0..count {
        if from + 6 > end {
            break;
        }
        let size = rom.u8(from + 1);
        let (mut y, mut x) = (i32::from(rom.u8(from + 2) as i8), i32::from(rom.u8(from + 3) as i8));
        let mut attr = rom.u16(if plain { from + 4 } else { looks }) ^ (flips << 11);
        if plain {
            attr |= (colours & 3) << 13;
        } else if colours != 0 {
            attr = (attr & 0x9fff) | ((colours & 3) << 13);
        }
        from += if plain { 6 } else { 4 };
        looks += 2;
        if flips & 2 != 0 {
            y = -y - ((size & 3) + 1) * 8;
        }
        if flips & 1 != 0 {
            x = -x - ((size >> 2) + 1) * 8;
        }
        out.push(Sprite { x, y, size, attr, bank: false });
    }
    out
}

/// Where the colours and tiles of a frame of a kind stand.
fn looks(rom: &[u8], ram: &[u8], group: i32, kind: i32, variant: i32, frame: i32) -> i32 {
    let place = (ram.u16(ROUND) - 1) * 6 + (ram.u16(FLIGHT) & 15) * 2 + variant;
    hop(rom, hop(rom, hop(rom, hop(rom, LOOKS, group), kind), place), frame)
}

/// The pieces of a thing as it is now.
fn pieces(rom: &[u8], ram: &[u8], thing: i32, plain: bool) -> Vec<Sprite> {
    let variant = ram.u16(thing + 0x5a) & 15;
    let looks = if plain { 0 } else { looks(rom, ram, ram.u8(thing + 0x5a), ram.u8(thing + 3), variant, ram.u16(thing + 0x58)) };
    frame(rom, ram.u32(thing + 0x54) as i32, looks, ram.u8(thing + 0x4c) & 3, ram.u8(thing + 0x68))
}

#[derive(Default)]
pub struct Things {
    making: Vec<Sprite>,
    made: Vec<Sprite>,
    /// What belongs to the picture being shown.
    pub shown: Vec<Sprite>,
    /// How far left and right of the console's picture is shown; nothing is made beyond.
    pub left: i32,
    pub right: i32,
    leaving: Vec<Leaving>,
    was_at: Vec<i32>,
    camera: [i32; 2],
}

impl Things {
    pub fn reached(&mut self, cpu: &M68k, rom: &[u8], ram: &[u8]) {
        let thing = (cpu.r[14] & 0xffff) as i32;
        match cpu.pc {
            LEFT_OUT | LEFT_OUT_PLAIN if self.right > 0 && alive(ram, thing) => {
                let (x, y) = place(ram, thing);
                self.draw(&pieces(rom, ram, thing, cpu.pc == LEFT_OUT_PLAIN), x, y);
            }
            DROPPED => self.dropped(rom, ram, thing),
            DRAWN => self.finish(rom, ram),
            SENT => self.shown.clone_from(&self.made),
            _ => {}
        }
    }

    fn dropped(&mut self, rom: &[u8], ram: &[u8], thing: i32) {
        let n = (thing - FIRST) / SIZE;
        let (x, y) = place(ram, thing);
        let was = self.was_at.get(n as usize).copied().unwrap_or(0);
        if self.right == 0 || x >= 0 || thing < FIRST || ram.u8(thing) & 0x80 == 0 || was == 0 || self.leaving.len() >= 16 {
            return;
        }
        let own = x - was + ram.u16(CAMERA_X[0]) - self.camera[0];
        let pieces = pieces(rom, ram, thing, n < 25);
        self.leaving.push(Leaving { x: was, y, own, pieces });
    }

    fn draw(&mut self, pieces: &[Sprite], x: i32, y: i32) {
        for &piece in pieces {
            let at = x + piece.x;
            if self.making.len() < MOST && at < 320 + self.right && at >= -self.left - 32 {
                self.making.push(Sprite { x: at, y: y + piece.y, ..piece });
            }
        }
    }

    /// What stands ahead by the round's lists. A thing comes in once the camera has reached its place, and moves with the
    /// ground till then.
    fn ahead(&mut self, rom: &[u8], ram: &[u8]) {
        let round = ram.u16(ROUND);
        if ram.u8(FLIGHT) & 0x80 != 0 || !(1..=9).contains(&round) {
            return;
        }
        let camera = ram.u16(CAMERA_X[0]);
        let single = ram.u8(PLAYERS) & 1 == 0;
        for plan in &PLANS {
            let first = rom.u32(plan.lists + (round - 1) * 8) as i32;
            for at in (0..200).map(|n| first + n * 10) {
                let kind_word = rom.u16(at);
                let wait = rom.s16(at + 8) - camera;
                if kind_word == 0xffff || wait > self.right {
                    break;
                }
                let x = rom.s16(at + 6);
                // A word here means a troop that comes in one by one.
                if wait <= 0 || x < 320 || rom.u16(at + 2) != 0 || (plan.marked && single && kind_word & 0x1000 != 0) {
                    continue;
                }
                if plan.group == 0 && rom.u16(at + 8) >= rom.u16(NO_MORE + (round - 1) * 4) {
                    continue;
                }
                let Some((kind, record)) = (plan.record)(rom, kind_word) else { continue };
                let step = rom.u8(rom.u32(record) as i32);
                let flips = (step >> 6) ^ i32::from(plan.marked && kind_word & 0x2000 != 0);
                let number = step & 63;
                let at_frame = hop(rom, rom.u32(record + 4) as i32, number);
                let pieces = frame(rom, at_frame, looks(rom, ram, plan.group, kind, 0, number), flips, 0);
                self.draw(&pieces, x + wait, rom.s16(at + 4));
            }
        }
    }

    fn finish(&mut self, rom: &[u8], ram: &[u8]) {
        let moved = ram.u16(CAMERA_X[0]) - self.camera[0];
        let down = ram.s16(CAMERA_Y[0]) - self.camera[1];
        self.camera = [self.camera[0] + moved, self.camera[1] + down];
        let mut leaving = std::mem::take(&mut self.leaving);
        if self.right > 0 {
            leaving.retain_mut(|l| {
                l.x += l.own - moved;
                l.y -= down;
                self.draw(&l.pieces, l.x, l.y);
                moved.abs() < 32 && l.x > -self.left - 64 && l.x < 0
            });
            self.leaving = leaving;
            self.ahead(rom, ram);
        }
        self.was_at.clear();
        let things = (0..THINGS as i32).map(|n| FIRST + n * SIZE);
        self.was_at.extend(things.map(|a| if ram.u8(a) & 0x80 != 0 { place(ram, a).0 } else { 0 }));
        std::mem::swap(&mut self.making, &mut self.made);
        self.making.clear();
    }

    /// After a jump to a saved moment the lists are another moment's.
    pub fn forget(&mut self) {
        *self = Things { left: self.left, right: self.right, camera: self.camera, ..Things::default() };
    }
}
