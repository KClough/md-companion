// SPDX-License-Identifier: GPL-3.0-only
//! Things of a room that the game has not made yet, for the margins of a wider picture.
//!
//! Read from the cartridge:
//!   - $20B48 unpacks a room's list to $FF8000: a word (where the groups start), the width and height of a grid of squares of
//!     128 pixels, a group's number for each square, then the groups. A group is the number of its things less one and nine
//!     bytes for each: flags, kind, variant, whether it was made, how many are left (counted down when flag bit 5 is set), y
//!     and x.
//!   - $209F0 makes the things of a square when the camera crosses a square's edge: in the column 384 to 511 pixels right of the
//!     camera, or in the one that ends at the camera's left edge, and the same for rows. So to the right most things are
//!     there before a wide picture shows them, and to the left none.
//!   - $F600 takes away a thing more than 128 pixels behind the picture and marks it as not made; $F60E marks one that was
//!     beaten the same way, and it comes back when its square is asked for again.
//!
//! What a thing looks like first is the work of its own first turn. That routine ($B480) and the one that makes its sprites
//! ($BA34) run on a second processor with a copy of the work RAM, so that nothing changes in the game.

use crate::things::{self, Reach, CAMERA, SHAKE};
use mdengine::m68k::{Bus, M68k};
use shared::Bytes;
use std::collections::HashMap;
use widescreen::{Machine, Sprite};

const LIST: i32 = 0x8000;
const LIST_END: i32 = 0x8500;
const GRID: i32 = 0x8002;
/// Bytes of a thing in the list, and the place of one of them.
const THING: i32 = 9;
const MADE: i32 = 3;
/// Records of 64 bytes: 48 for what the list makes, then the players', then 22 for what those things make.
const RECORD: usize = 64;
const FIRST: i32 = 0x9000;
const LISTED_END: i32 = 0x9c00;
const MORE: i32 = 0xa100;
const MORE_END: i32 = 0xa680;
const PLAYER_X: i32 = 0xa010;
/// Where the game's stack begins, less a long word for the way back.
const STACK: u32 = 0xffff_ffbc;
/// The lists of records to draw, each with the word that holds its end.
const QUEUES: [[i32; 2]; 2] = [[0xf200, 0xfc9e], [0xf284, 0xfca0]];
const STAGE: i32 = 0xffda;
/// 3 and $800C while a stage is played, $C on the way into a room.
const GAME_MODE: i32 = 0xffd0;
/// Some things stand a little left of the square that holds them: so much is still past the console's right edge when the game
/// asks for the square.
const SHORT: i32 = 32;
/// No picture reaches further than this from its thing's place.
const REACH: i32 = 64;
/// Instructions after which a call is given up.
const MOST_STEPS: u32 = 20000;

/// The first bytes of the two routines; the second begins in another way in the Japanese cartridge.
const TURN: &[u8] = &[
    0xd0, 0x40, 0xd0, 0x40, 0x22, 0x78, 0xfd, 0x74, 0x22, 0x71, 0x00, 0xfc, 0x4e, 0x91, 0x08, 0x28, 0x00, 0x00, 0x00, 0x0c,
];
const BUILD: &[u8] = &[0x22, 0x68, 0x00, 0x20, 0x70, 0x00, 0x30, 0x28, 0x00, 0x04, 0xd0, 0x40];
const BUILD_JAPAN: &[u8] =
    &[0x20, 0x28, 0x00, 0x20, 0x67, 0x00, 0x01, 0x90, 0x22, 0x40, 0x70, 0x00, 0x30, 0x28, 0x00, 0x04, 0xd0, 0x40];

/// The one place in the game's code with these bytes.
fn find(rom: &[u8], bytes: &[u8]) -> Option<u32> {
    let mut places = (0xb000..0xc000).step_by(2).filter(|&at| rom.get(at..at + bytes.len()) == Some(bytes));
    places.next().filter(|_| places.next().is_none()).map(|at| at as u32)
}

/// The cartridge and a copy of the work RAM; nothing else answers.
struct Memory {
    rom: Vec<u8>,
    ram: Vec<u8>,
}

impl Bus for Memory {
    fn read8(&mut self, _cpu: &mut M68k, at: u32) -> u32 {
        let byte = if at >= 0xe0_0000 { Some(&self.ram[at as usize & 0xffff]) } else { self.rom.get(at as usize) };
        byte.map_or(0, |&b| b.into())
    }

    fn read16(&mut self, cpu: &mut M68k, at: u32) -> u32 {
        self.read8(cpu, at) << 8 | self.read8(cpu, at + 1)
    }

    fn write8(&mut self, _cpu: &mut M68k, at: u32, value: u32) {
        if at >= 0xe0_0000 {
            self.ram[at as usize & 0xffff] = value as u8;
        }
    }

    fn write16(&mut self, cpu: &mut M68k, at: u32, value: u32) {
        self.write8(cpu, at, value >> 8);
        self.write8(cpu, at + 1, value);
    }
}

impl Memory {
    fn put(&mut self, at: i32, value: i32) {
        self.ram[at as usize..][..2].copy_from_slice(&(value as u16).to_be_bytes());
    }

    /// Runs a routine for the thing with this record. False when it does not come back.
    fn call(&mut self, routine: u32, record: i32) -> bool {
        let mut cpu = M68k::new();
        self.ram[STACK as usize & 0xffff..][..4].fill(0);
        cpu.r[15] = STACK;
        cpu.r[8] = 0xffff_0000 | record as u32;
        cpu.r[0] = self.ram.u16(record) as u32;
        cpu.set_sr(0x2700);
        cpu.pc = routine;
        for _ in 0..MOST_STEPS {
            if cpu.pc == 0 || cpu.halted {
                break;
            }
            cpu.step(self);
        }
        cpu.pc == 0
    }
}

#[derive(Default)]
pub struct Waiting {
    /// `TURN` and `BUILD` in this cartridge.
    routines: Option<[u32; 2]>,
    memory: Option<Memory>,
    /// By the place of a thing in the list: whether the game made it, or passed it over, until its place is out of view again;
    /// and whether it is in our picture, where it stays for the one picture between the asking and the making.
    held: HashMap<i32, bool>,
    shown: HashMap<i32, bool>,
    /// The sprites of a thing counted from its place, and for each side the player may be on.
    poses: HashMap<(i32, bool), Vec<Sprite>>,
    room: Option<[i32; 3]>,
    /// The square the camera was in; none when what was made before is not known.
    square: Option<[i32; 2]>,
}

impl Waiting {
    pub fn new(rom: &[u8]) -> Waiting {
        let routines = find(rom, TURN).zip(find(rom, BUILD).or_else(|| find(rom, BUILD_JAPAN)));
        Waiting { routines: routines.map(|(turn, build)| [turn, build]), ..Waiting::default() }
    }

    pub fn forget(&mut self) {
        *self = Waiting { routines: self.routines, memory: self.memory.take(), ..Waiting::default() };
    }

    /// Called before every frame, with `view` while the picture is wider. Adds the sprites of what waits there.
    pub fn add(&mut self, m: &Machine, view: Option<&Reach>, out: &mut Vec<Sprite>) {
        let ram = m.ram;
        if !matches!(ram.u16(GAME_MODE), 3 | 0x800c | 0x000c) {
            // Paused, with the picture as it was.
            self.room = None;
            return;
        }
        let room = [0, 2, 4].map(|at| ram.u16(STAGE + at));
        if self.room != Some(room) {
            self.held.clear();
            self.shown.clear();
            self.poses.clear();
            self.square = None;
            self.room = Some(room);
        }
        let (width, height) = (ram.u8(GRID), ram.u8(GRID + 1));
        let groups = LIST + ram.u16(LIST);
        if width == 0 || height == 0 || groups < GRID + 2 + width * height || groups >= LIST_END {
            return;
        }
        let camera = CAMERA.map(|at| ram.s16(at));
        let square = camera.map(|at| at >> 7);
        let before = self.square.replace(square);
        for n in 0..width * height {
            let group = ram.u8(GRID + 2 + n);
            if group == 0 {
                continue;
            }
            let from = groups + ram.u16(groups + group * 2 - 2);
            let at = [n % width, n / width];
            let asked = is_asked(at, square, before);
            let things = (0..=ram.u8(from)).map(|k| from + 1 + k * THING).take_while(|p| p + THING <= LIST_END);
            for p in things.filter(|_| from < LIST_END) {
                self.look(m, p, at, square, asked, view, out);
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn look(&mut self, m: &Machine, p: i32, at: [i32; 2], square: [i32; 2], asked: bool, view: Option<&Reach>, out: &mut Vec<Sprite>) {
        let ram = m.ram;
        let place = [ram.s16(p + 7), ram.s16(p + 5)];
        let [x, y] = [place[0] - ram.s16(CAMERA[0]), place[1] - ram.s16(CAMERA[1])];
        let see = view.unwrap_or(&Reach { left: 0, right: 320, top: 0, bottom: 224 });
        let in_view = x > see.left - REACH && x < see.right + REACH && y > see.top - REACH && y < see.bottom + REACH;
        let made = ram.u8(p + MADE) & 1 != 0;
        let stays = self.shown.insert(p, false) == Some(true) && asked;
        if made || asked {
            self.held.insert(p, true);
        } else if !in_view {
            self.held.insert(p, false);
        }
        let held = self.held.get(&p) == Some(&true);
        let used_up = ram.u8(p) & 0x20 != 0 && ram.u8(p + 4) == 0;
        if view.is_none() || !in_view || made || held && !stays || used_up {
            return;
        }
        // Whether it will be near its square when the game asks for that on the way there.
        let inside = [place[0] - at[0] * 128, place[1] - at[1] * 128];
        let comes = if at[0] > square[0] + 3 {
            (-SHORT..128).contains(&inside[0])
        } else if at[0] < square[0] {
            (0..128).contains(&inside[0])
        } else {
            at[1] < square[1] && (0..128).contains(&inside[1])
        };
        if comes || stays {
            self.shown.insert(p, true);
            let [x, y] = [x + ram.s16(SHAKE[0]), y + ram.s16(SHAKE[1])];
            out.extend(self.pose(m, p).iter().map(|s| Sprite { x: x + s.x, y: y + s.y, ..*s }));
        }
    }

    fn pose(&mut self, m: &Machine, p: i32) -> &[Sprite] {
        // Some things look towards the player.
        let is_right = m.ram.s16(PLAYER_X) >= m.ram.u16(p + 7);
        let (routines, memory) = (self.routines, &mut self.memory);
        self.poses.entry((p, is_right)).or_insert_with(|| {
            let memory = memory.get_or_insert_with(|| Memory { rom: m.rom.to_vec(), ram: Vec::new() });
            memory.ram.clear();
            memory.ram.extend_from_slice(m.ram);
            routines.and_then(|routines| first_picture(memory, routines, p)).unwrap_or_default()
        })
    }
}

/// The camera has just entered another square, and the game has asked for everything in this one. Without a square from before,
/// all those round the camera count as asked for.
fn is_asked(at: [i32; 2], square: [i32; 2], before: Option<[i32; 2]>) -> bool {
    let near = |n: usize| (square[n] - 1..=square[n] + 3).contains(&at[n]);
    let Some(before) = before else { return near(0) && near(1) };
    let entered = |n: usize| square[n] != before[n] && at[n] == if square[n] > before[n] { square[n] + 3 } else { square[n] };
    entered(0) && near(1) || entered(1) && near(0)
}

/// Makes the thing at `p` of the list in a free record, gives it and whatever it makes a turn, and returns their sprites
/// counted from its place.
fn first_picture(memory: &mut Memory, [turn, build]: [u32; 2], p: i32) -> Option<Vec<Sprite>> {
    let is_used = |ram: &[u8], record: i32| ram.u16(record) != 0;
    let records = || (FIRST..MORE_END).step_by(RECORD);
    // With all in use for the moment any will do here, as some are free again before the camera gets there.
    let own = records().take_while(|&at| at < LISTED_END).find(|&at| !is_used(&memory.ram, at)).unwrap_or(LISTED_END - RECORD as i32);
    let others: Vec<i32> = records().filter(|&at| is_used(&memory.ram, at) && at != own).collect();
    let (from, to) = (p as usize, own as usize);
    let ram = &mut memory.ram;
    ram[to..to + RECORD].fill(0);
    ram[from + MADE as usize] |= 1;
    ram[to + 1] = ram[from + 1];
    ram[to + 0x30] = ram[from + 2];
    ram.copy_within(from + 5..from + 7, to + 0x14);
    ram.copy_within(from + 7..from + 9, to + 0x10);
    memory.put(own + 0x2e, p + MADE);
    for [from, end] in QUEUES {
        memory.put(end, from);
    }
    let place = [memory.ram.s16(p + 7), memory.ram.s16(p + 5)];
    // What it makes stands in a later record, in the game's order.
    for record in records().filter(|&at| at >= own && !(LISTED_END..MORE).contains(&at)) {
        if is_used(&memory.ram, record) && !others.contains(&record) && !memory.call(turn, record) {
            return None;
        }
    }
    let ram = &memory.ram;
    let queue: Vec<i32> = QUEUES.iter().flat_map(|&[from, end]| (from..ram.u16(end)).step_by(2)).map(|at| ram.u16(at)).collect();
    let corner = [160, 96];
    for n in 0..2 {
        memory.put(CAMERA[n], place[n] - corner[n]);
        memory.put(SHAKE[n], 0);
    }
    let mut out = Vec::new();
    for record in queue {
        // One at a fixed place on the picture is not part of the room.
        if memory.ram.u8(record + 12) & 8 != 0 {
            return None;
        }
        // As the game has them when it begins a picture.
        memory.ram[0xfc65] = 10;
        memory.ram[0xfc9c] = 0x45;
        memory.put(0xfd60, 0xffff);
        memory.put(0xfd62, 0xf300);
        // The routine moves the animation on, and its record then says what is shown.
        if !memory.call(build, record) {
            return None;
        }
        out.extend(things::sprites(&memory.rom, &memory.ram, record).map(|s| Sprite { x: s.x - corner[0], y: s.y - corner[1], ..s }));
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_square_is_asked_for_as_the_camera_enters_the_next() {
        let asked = |at, before| is_asked(at, [5, 2], before);
        // To the right the fourth column on; to the left the camera's own.
        assert_eq!([asked([8, 2], Some([4, 2])), asked([8, 2], Some([5, 2])), asked([5, 2], Some([6, 2]))], [true, false, true]);
        assert_eq!([asked([8, 6], Some([4, 2])), asked([7, 5], None), asked([9, 2], None)], [false, true, false]);
    }
}
