// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen picture of a stage: the ground on both sides from the plan the game draws its columns from, the far
//! layer from its plane, which goes round, and everything the game keeps up to 96 pixels past the console's picture.
//! Scenes the game draws without a plan (the flights, some guardians, the story) keep the console's picture.

use crate::facts::{release_of, Release, AREA};
use crate::map::Ground;
use mdengine::game::Watches;
use mdengine::genesis::Mem;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{before, Layer, Line, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

const CAMERA_X: i32 = 0xb1d2;
const CAMERA_Y: i32 = 0xb1d6;
/// The camera's range in the room being played, across. The left end follows the camera where the way back is shut.
const ROOM_LEFT: i32 = 0xb39c;
const ROOM_RIGHT: i32 = 0xb39e;
/// The lift's guardian is drawn over the ground's own plane, so the plan says nothing about that room.
const REDRAWN: i32 = 22;
/// The reactor's room: the ground left of its wall belongs to a room with other tiles.
const REACTOR: i32 = 32;
const REACTOR_WALL: i32 = 380;
/// The status bar: four rows of the window plane.
const BAR_ROWS: u8 = 4;
const BAR_LINES: i32 = BAR_ROWS as i32 * 8;
/// Cells of the picture that may differ from the plan, and frames in a row that may differ by more.
const DIFFERENT: i32 = 60;
const GRACE: i32 = 4;
/// The bar's columns: lives and score end at SPLIT; the pillar there is wanted once more before health and rocket.
const SPLIT: usize = 160;
const PILLAR: usize = 16;
/// An empty stretch of the bar, taken from the rim of the score's box.
const RIM: usize = 80;
const RIM_LONG: usize = 32;

/// The things and the sprite list the game builds from them ($1FE6 in the European cartridge). The list's first ten
/// entries are two masks and the player.
const THINGS: i32 = 0xc100;
const THINGS_END: i32 = 0xe000;
const THING: usize = 0x80;
const LIST: i32 = 0xf780;
const FIRST: usize = 10;

fn towards(from: i32, to: i32, step: i32) -> i32 {
    from + (to - from).clamp(-step, step)
}

/// The true places of the things in a stage. The game keeps everything up to 96 pixels past the console's picture and
/// writes all of it into its sprite list, but with nine bits for the place across: what stands more than 64 pixels past
/// the right edge comes out at the far left. This goes through the things in the order of the game's own builder and
/// reads each piece's whole place.
struct Places {
    /// The place across of each list entry, from the picture's left edge, where it is known.
    x: [Option<i32>; 80],
    /// The list these places were read for.
    list: [u8; 640],
}

impl Default for Places {
    fn default() -> Places {
        Places { x: [None; 80], list: [0; 640] }
    }
}

impl Places {
    /// Between frames, when the list in work RAM is the one the chip gets next. `shapes`: a table of offsets, then for
    /// each shape a count less one and four words a piece.
    fn read(&mut self, ram: &[u8], rom: &[u8], shapes: i32) {
        self.x = [None; 80];
        for (to, from) in (LIST..).zip(&mut self.list) {
            *from = ram.u8(to) as u8;
        }
        let mut n = FIRST;
        for thing in (THINGS..THINGS_END).step_by(THING) {
            if n >= 80 {
                break;
            }
            if ram.u16(thing) == 0 || ram.u8(thing + 0x1c) != 0 {
                continue;
            }
            let (left, top) = (ram.s16(thing + 0x28), ram.s16(thing + 0x2c));
            if !(0x20..=0x220).contains(&left) || !(0x20..=0x1c0).contains(&top) {
                continue;
            }
            if ram.u8(thing + 0x27) & 0x80 == 0 && ram.u8(thing + 0x43) & 1 != 0 {
                continue;
            }
            let mut shape = shapes + rom.s16(shapes + (ram.u16(thing + 0x16) << 1));
            let pieces = rom.u16(shape) + 1;
            if pieces > 80 {
                continue;
            }
            let flip = ram.u8(thing + 0x1a) != 0;
            shape += 2;
            for _ in 0..pieces {
                if n >= 80 {
                    break;
                }
                let size = rom.u16(shape + 4) & 15;
                let across = rom.s16(shape);
                let x = left + if flip { -across - (((size >> 2) + 1) << 3) } else { across };
                // A thing that changed after it was listed: its entry says so, and the ones after it still find their
                // place.
                let entry = LIST + n as i32 * 8;
                if (if x & 511 == 0 { 1 } else { x & 511 }) == ram.u16(entry + 6) && size == ram.u8(entry + 2) {
                    self.x[n] = Some(x - 128);
                }
                shape += 8;
                n += 1;
            }
        }
    }

    /// The place across of entry `n`, while the chip's list still is the one the places were read for.
    fn of(&self, vram: &[u8], table: usize, n: usize) -> Option<i32> {
        let same = [0, 1, 6, 7].iter().all(|&at| self.list[n * 8 + at] == vram[(table + n * 8 + at) & 0xffff]);
        self.x[n].filter(|_| same)
    }
}

fn shown(vdp: &Vdp) -> bool {
    vdp.reg[1] & 0x40 != 0 && vdp.reg[12] & 0x81 == 0x81 && vdp.reg[16] == 0x11
}

/// Nothing on the screen but black.
fn black(vdp: &Vdp) -> bool {
    vdp.reg[1] & 0x40 == 0 || vdp.cram.iter().all(|&colour| colour == 0)
}

/// Both layers show one plane (the lava's waves are ground from further down).
fn one_plane(vdp: &Vdp) -> bool {
    i32::from(vdp.reg[4] & 7) << 13 == i32::from(vdp.reg[2] & 0x38) << 10
}

/// What a plane holds.
fn plane(vdp: &Vdp, layer: usize, x: i32, y: i32) -> i32 {
    let table = if layer != 0 { i32::from(vdp.reg[4] & 7) << 13 } else { i32::from(vdp.reg[2] & 0x38) << 10 };
    vdp.vram[..].u16((table + (y & 63) * 128 + (x & 63) * 2) & 0xffff)
}

pub struct Stage {
    release: Option<&'static Release>,
    places: Places,
    ground: Ground,
    wide: bool,
    /// A moment was loaded: the choice of size is made again.
    stale: bool,
    misses: i32,
    area: i32,
    left: i32,
    camera: [i32; 2],
    /// The widest range the room has had: a fight narrows it for a while, and the stage beside it is still there.
    room: [i32; 2],
    /// The bar's lines as the console drew them.
    bar: [[u8; 320]; BAR_LINES as usize],
}

impl Default for Stage {
    fn default() -> Stage {
        Stage {
            release: None,
            places: Places::default(),
            ground: Ground::default(),
            wide: false,
            stale: false,
            misses: 0,
            area: 0,
            left: 0,
            camera: [0; 2],
            room: [0; 2],
            bar: [[0; 320]; BAR_LINES as usize],
        }
    }
}

impl Stage {
    /// Compares the ground in the console's picture with the plan, on one line in eight.
    fn matches(&self, m: &Machine) -> bool {
        let vdp = m.vdp;
        let table = i32::from(vdp.reg[13] & 0x3f) << 10;
        let [camera_x, camera_y] = self.camera;
        let mode = vdp.reg[11];
        let mut bad = 0;
        for y in (36..224).step_by(8) {
            let line = match mode & 3 {
                0 => 0,
                how => if how & 1 != 0 { y } else { y & !7 },
            };
            let h = vdp.vram[..].u16((table + line * 4) & 0xffff);
            let x0 = camera_x + (((-h - camera_x + 256) & 511) - 256);
            for x in (0..320).step_by(8) {
                let v = i32::from(vdp.vsram[if mode & 4 != 0 { (x >> 4) as usize * 2 } else { 0 }]);
                let cx = (x0 + x) >> 3;
                let cy = (camera_y + (((v - camera_y + 256) & 511) - 256) + y) >> 3;
                if cx >= 0 && self.ground.entry(m.rom, m.ram, cx, cy) != plane(vdp, 0, cx, cy) {
                    bad += 1;
                    if bad > DIFFERENT {
                        return false;
                    }
                }
            }
        }
        true
    }

    /// Where the console's picture stands in the wider one: in the middle, and at a room's end nearer that end.
    fn place(&mut self, ram: &[u8], [x, y]: [i32; 2], spare: i32, start: bool) {
        let area = ram.u16(AREA);
        let (from, to) = (ram.s16(ROOM_LEFT), ram.s16(ROOM_RIGHT));
        let moved = (x - self.camera[0]).abs();
        let fresh = start || area != self.area || moved > 64 || (y - self.camera[1]).abs() > 64;
        if fresh {
            // The left end where the camera is: the way back is shut, not the room's end.
            self.room = [if from == x && to > from { 0 } else { from }, to];
        }
        self.room = [self.room[0].min(from).min(x), self.room[1].max(to).max(x)];
        let world = self.ground.width * 8;
        let mut left = before(320, spare, self.room[1] + 320 - self.room[0], x - self.room[0]);
        // Beside a small room the ground goes on, but not past the plan's own ends.
        if world >= 320 + spare {
            left = x.min((x + 320 + spare - world).max(left)).min(spare).max(0);
        }
        self.left = if fresh { left } else { towards(self.left, left, moved + 2) };
        self.area = area;
        self.camera = [x, y];
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let release = self.release?;
        let camera = [m.ram.s16(CAMERA_X), m.ram.s16(CAMERA_Y)];
        // The size changes only while nothing is shown. A loaded state may begin in the middle of a stage.
        let loaded = std::mem::take(&mut self.stale);
        let black = black(m.vdp);
        if loaded || black {
            let ground = Ground::read(m.ram);
            self.ground = ground.unwrap_or_default();
            self.camera = camera;
            self.wide = ground.is_some() && m.ram.u16(AREA) != REDRAWN && (black || (shown(m.vdp) && self.matches(m)));
            self.misses = 0;
        }
        self.places.read(m.ram, m.rom, release.shapes);
        let spare = (round.asked.width - 320).max(0);
        let lone = i32::from(one_plane(m.vdp));
        round.layers = [Layer::at(camera[0], camera[1]), Layer::at(lone * camera[0], lone * camera[1])];
        (round.column_scroll, round.each_line) = (true, true);
        // The lava and the water lines change the scroll half-way down the picture.
        round.parked = Some(0);
        self.place(m.ram, camera, spare, loaded || black);
        (self.wide && spare > 0).then_some(Margins { left: self.left, right: spare - self.left, top: 0, bottom: 0 })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.sprites = [Place::Game; 80];
        let Some(ground) = Ground::read(m.ram).filter(|_| self.wide && shown(m.vdp)) else { return false };
        self.ground = ground;
        // A slow frame can begin with the scroll of the last one's lower half still set.
        self.misses = if self.matches(m) { 0 } else { self.misses + 1 };
        if self.misses > GRACE {
            return false;
        }
        let vram = &m.vdp.vram[..];
        let table = usize::from(m.vdp.reg[5] & 0x7e) << 9;
        for (n, place) in round.sprites.iter_mut().enumerate().skip(FIRST) {
            let Some(x) = self.places.of(vram, table, n) else { continue };
            let at = ((table + n * 8) & 0xffff) as i32;
            let y = (vram.u16(at) & 511) - 128;
            *place = Place::Round(Sprite { x, y, size: vram.u8(at + 2), attr: vram.u16(at + 4), bank: false });
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let shared = one_plane(m.vdp);
        // One plane for both layers holds 64 rows from the camera's down.
        let first = (self.camera[1] >> 3) & !3;
        let y = if shared { first + ((y - first) & 63) } else { y };
        for (x, cell) in (x..).zip(row) {
            *cell = if shared || layer == 0 { self.ground.entry(m.rom, m.ram, x, y) } else { plane(m.vdp, 1, x, y) };
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, _y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if x < 0 || x >= self.ground.width || (self.area == REACTOR && x < REACTOR_WALL) {
                *cell = BLACK;
            }
        }
    }

    /// Changes with the window's four rows: a line shows what another one drew when the screen cuts off rows.
    fn lines(&self, m: &Machine) -> Option<u64> {
        let from = usize::from(m.vdp.reg[3] & 0x3c) << 10;
        let rows = m.vdp.vram[from..from + usize::from(BAR_ROWS) * 128].iter();
        (m.vdp.reg[18] == BAR_ROWS).then(|| rows.fold(0, |all: u64, &byte| all.wrapping_mul(31) + u64::from(byte)))
    }

    /// The status bar goes across the whole picture: the game keeps no ground behind it, only odd tiles. Its two halves
    /// stand at the edges of what the screen shows, or stay together in the middle, and empty stretches fill the rest.
    /// Rows the screen cuts off move it down.
    fn line(&mut self, _m: &Machine, round: &Round, y: i32, line: &mut Line) {
        let wide = line.dots.len();
        let down = round.cut.1;
        if !(0..BAR_LINES + down).contains(&y) || wide <= 320 {
            return;
        }
        let left = round.margins.left.max(0) as usize;
        if y < BAR_LINES {
            self.bar[y as usize].copy_from_slice(&line.dots[left..left + 320]);
        }
        if y < down {
            return line.dots.fill(self.bar[0][0]);
        }
        let bar = &self.bar[(y - down) as usize];
        let side = (round.cut.0.max(0) as usize).min((wide - 320) / 2);
        let room = wide - 2 * side - 320;
        // Where each half begins. The second brings its own pillar when the two are apart.
        let apart = round.asked.displays_at_edges && room >= PILLAR;
        let first = if apart { side } else { left.clamp(side, side + room) };
        let second = if apart { wide - side - (320 - SPLIT) } else { first + SPLIT };
        let rim = !(8..24).contains(&(y - down));
        for (x, dot) in line.dots.iter_mut().enumerate() {
            *dot = bar[if rim { RIM + x % RIM_LONG } else { RIM - 4 }];
        }
        line.dots[first..first + SPLIT].copy_from_slice(&bar[..SPLIT]);
        line.dots[second..second + 320 - SPLIT].copy_from_slice(&bar[SPLIT..]);
        if apart {
            line.dots[second - PILLAR..second].copy_from_slice(&bar[SPLIT - PILLAR..SPLIT]);
        }
    }

    fn power_on(&mut self, mem: &Mem, _watches: &mut Watches) {
        *self = Stage { release: release_of(mem.rom()), ..Stage::default() };
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.stale = true;
        }
    }
}
