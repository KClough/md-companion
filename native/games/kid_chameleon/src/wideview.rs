// SPDX-License-Identifier: GPL-3.0-only
//! Kid Chameleon's widescreen: in play, both planes and everything the game keeps there, drawn past the console's picture.
//! The title, the attract demonstration and the tally at the flag keep the console's size.
//!
//! The level's layout is at $FFA652, one word a block of 16 by 16 pixels, row by row. Its low byte says which block. With
//! bit 15 the four name-table words are in work RAM at $FF503A (8 bytes each); without it they are in the cartridge at the
//! address in $FFF8AE, and bit 8 sets the priority except during a prize's bounce.
//!
//! Everything is read where the game sends its finished frame to the chip, so that it goes with the picture shown.

use crate::far::Far;
use crate::marks::flag;
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::renderer::name_table_b;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{
    before, h_scroll, is_dark, nearest, plane_cell, plane_row, v_scroll, Layer, Machine, Margins, Mark, MarkKind, Place, Round, Scene, Sprite,
    BLACK,
};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
/// Cells that may differ from the layout (the pause's box, a block that breaks), and for how many frames more.
const DIFFERENT: i32 = 200;
const GRACE: i32 = 8;

pub const GAME_MODE: i32 = 0xfbca;
/// The others: $10 the demonstration, $2C the title, $08 a level's card.
pub const PLAY: i32 = 0x0c;
pub const CAMERA_X: i32 = 0xf81c;
pub const CAMERA_Y: i32 = 0xf820;
pub const LEVEL: i32 = 0xfc44;
pub const LAYOUT: i32 = 0xa652;
/// The address of the header of the map the level uses; and, in the cartridge, which map each level uses.
pub const HEADER: i32 = 0xfbd4;
pub const MAP_ORDER: i32 = 0x4043e;
const BLOCKS: i32 = 0x503a;
/// 81 patterns of 8 bytes.
const BLOCK_BYTES: i32 = 0x288;
pub const WIDTH_BLOCKS: i32 = 0xf89e;
pub const HEIGHT_BLOCKS: i32 = 0xf8a4;
const THEME: i32 = 0xf8ae;
/// Set from the flag's tally on: its picture covers the level.
pub const FAR_STILL: i32 = 0xfb4a;

/// Where the game sends the finished frame to the chip, at the start of a blank, and the code that stands there.
const SENT: u32 = 0xa5c;
const SENT_CODE: [i32; 4] = [0x2e38, 0xf832, 0x0c87, 0xffff];
/// The things: a list of records, and what each holds.
const THINGS: i32 = 0xf858;
const SHOWN: i32 = 0x13;
const LEFT_OUT: i32 = 0x19;
/// The table of pictures the things name theirs in.
const PICTURES: i32 = 0xa09fe;
const PLATFORMS: i32 = 0xfa8e;
/// The wall that chases Kid from the left: its place, its picture's number and the four pictures.
const WALL: i32 = 0xfac1;
const WALL_X: i32 = 0xfac4;
const WALL_PICTURE: i32 = 0xfabf;
const WALL_PICTURES: i32 = 0x5dfa;
/// In a storm every other picture shows the hail, on a plane of its own that goes with the camera.
const FAR_PLANE: i32 = 0xe000;

/// The name-table entry of a cell of the level; 0 outside the layout and where a block would lie past its table.
pub fn layout_entry(rom: &[u8], ram: &[u8], x: i32, y: i32) -> i32 {
    let (width, height) = (ram.u16(WIDTH_BLOCKS), ram.u16(HEIGHT_BLOCKS));
    if !(0..width * 2).contains(&x) || !(0..height * 2).contains(&y) {
        return 0;
    }
    let entry = ram.u16(LAYOUT + ((y >> 1) * width + (x >> 1)) * 2);
    let block = (entry & 0xff) * 8;
    let cell = block + (y & 1) * 4 + (x & 1) * 2;
    if entry & 0x8000 != 0 {
        return if block < BLOCK_BYTES { ram.u16(BLOCKS + cell) } else { 0 };
    }
    let pattern = rom.u16(ram.address(THEME) + cell);
    // During a prize's bounce $6Fxx shows the uncovered theme without priority.
    if entry & 0x100 != 0 && entry & 0xff00 != 0x6f00 { pattern | 0x8000 } else { pattern }
}

/// A pattern that is clear, or 0 when there is none. Pattern 0 is not clear in this game, so empty cells must name another.
/// `keep` stays while it is clear; otherwise the search goes down from the top, because the low patterns are the art of the
/// sprites, written anew every few frames. The chip's own tables are left out.
pub fn clear_pattern(vdp: &Vdp, keep: i32) -> i32 {
    let reg = |n: usize| vdp.reg[n] as i32;
    let side = |bits: i32| [32, 64, 32, 128][bits as usize & 3];
    let plane = side(reg(16)) * side(reg(16) >> 4) * 2;
    let tables = [
        ((reg(2) & 0x38) << 10, plane),
        ((reg(4) & 7) << 13, plane),
        ((reg(3) & 0x3e) << 10, 0x1000),
        ((reg(5) & 0x7f) << 9, 640),
        ((reg(13) & 0x3f) << 10, 1024),
    ];
    let clear = |&tile: &i32| {
        let at = tile << 5;
        !tables.iter().any(|&(start, size)| at + 32 > start && at < start + size)
            && vdp.vram[at as usize..][..32].iter().all(|&b| b == 0)
    };
    Some(keep).filter(|&t| t > 0 && clear(&t)).or_else(|| (1..2048).rev().find(clear)).unwrap_or(0)
}

/// Plane A's scroll to the right, when all lines have one.
fn plane_scroll(vdp: &Vdp) -> Option<i32> {
    let scroll = h_scroll(vdp, 0, 0);
    let step = match vdp.reg[11] & 3 {
        3 => 1,
        2 => 8,
        _ => return Some(scroll),
    };
    (0..SCREEN_HEIGHT).step_by(step).all(|line| h_scroll(vdp, 0, line) == scroll).then_some(scroll)
}

/// How many cells of plane A on the picture differ from the layout.
fn differ(m: &Machine, layout: &[u8]) -> i32 {
    let Some(scroll) = plane_scroll(m.vdp) else { return 40 * 28 };
    let v = v_scroll(m.vdp, 0);
    let x = nearest(m.ram.s16(CAMERA_X), -scroll, 512) >> 3;
    let y = nearest(m.ram.s16(CAMERA_Y), v, 256) >> 3;
    let mut plane = [0; 40];
    let row = |row: i32| {
        plane_row(m.vdp, 0, -scroll >> 3, (v >> 3) + row, &mut plane);
        (0..).zip(&plane).filter(|&(n, &shown)| layout_entry(m.rom, layout, x + n, y + row) != shown).count() as i32
    };
    (0..28).map(row).sum()
}

/// A level is in memory, and the chip is in the mode of play.
pub fn level_ready(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    if m.ram.u16(GAME_MODE) != PLAY || reg[12] & 6 != 0 || reg[11] & 4 != 0 || reg[12] & 1 == 0 {
        return false;
    }
    // Without a size or a theme the level is still being built, and an empty plane would match an empty layout.
    let theme = m.ram.address(THEME);
    if m.ram.u16(WIDTH_BLOCKS) == 0 || m.ram.u16(HEIGHT_BLOCKS) == 0 || theme < 0x200 || theme >= m.rom.len() as i32 {
        return false;
    }
    // During the tally the level still matches, but the game slides the counters off the screen.
    let sprites = (reg[5] as i32 & 126) << 9;
    let vram = &m.vdp.vram[..];
    !(vram.u16(sprites + 4) == LIFE && vram.u16(sprites + 6) > 128 + 289)
}

/// The life icon, the first of the counters.
const LIFE: i32 = 0x8231;

pub struct Level {
    wide: bool,
    /// Pictures in a row that differed from the layout.
    misses: i32,
    clear: i32,
    /// The game's memory as it was with the frame sent.
    sent: Vec<u8>,
    far: Far,
    /// The game tells when a frame is sent; otherwise memory is read before each frame.
    told: bool,
    /// This moment was not reached by playing.
    loaded: bool,
    extras: Vec<Sprite>,
}

impl Default for Level {
    fn default() -> Self {
        Level {
            wide: false,
            misses: 0,
            clear: 0,
            sent: vec![0; 0x10000],
            far: Far::default(),
            told: false,
            loaded: true,
            extras: Vec::new(),
        }
    }
}

impl Level {
    fn take(&mut self, rom: &[u8], ram: &[u8]) {
        self.sent.copy_from_slice(ram);
        self.far.take(rom, ram);
        self.extras.clear();
        if ram.u16(GAME_MODE) != PLAY {
            return;
        }
        let camera = (ram.s16(CAMERA_X), ram.s16(CAMERA_Y));
        let out = &mut self.extras;
        if ram.u8(WALL) != 0 {
            wall(rom, ram, camera, out);
        }
        let mut at = ram.u16(PLATFORMS);
        for _ in 0..18 {
            if at == 0 || at > 0xffd0 {
                break;
            }
            platform(ram, at, camera, out);
            at = ram.u16(at);
        }
        let mut at = ram.u32(THINGS);
        for _ in 0..90 {
            let one = at as i32 & 0xffff;
            if at == 0 || one > 0xffb0 {
                break;
            }
            at = ram.u32(one);
            thing(rom, ram, one, camera, out);
        }
    }

    /// The counters at the top: the life icon, numbers, the diamond and the health's pips. Each group is kept together, as
    /// far in from the edge as on the console.
    fn move_counters(&self, m: &Machine, round: &mut Round) {
        let vram = &m.vdp.vram[..];
        let table = (m.vdp.reg[5] as i32 & 126) << 9;
        if vram.u16(table + 4) != LIFE {
            return;
        }
        let (width, height) = (round.asked.width, round.asked.height);
        let part = |of: i32, long: i32, own: i32| (of * long * 2 + own) / (own * 2);
        let mut n = 0;
        for _ in 0..80 {
            let at = table + n * 8;
            let attr = vram.u16(at + 4);
            let (x, y) = ((vram.u16(at + 6) & 511) - 128, (vram.u16(at) & 511) - 128);
            // It ends before the particles in front ($8228) that can follow the last pip.
            let counter = matches!(attr, 0x86ba..=0x86c5 | LIFE | 0x86f2 | 0x822d..=0x822f);
            let right = x >= 272;
            if !(13..=36).contains(&y) || !counter || !right && !(16..=128).contains(&x) {
                break;
            }
            let dx = if right { width - 305 - part(15, width, SCREEN_WIDTH) } else { part(16, width, SCREEN_WIDTH) - 16 };
            let down = if right { 13 } else { 16 };
            let dy = part(down, height, SCREEN_HEIGHT) - down;
            let place = (x + dx - round.margins.left, y + dy - round.margins.top);
            round.sprites[n as usize] =
                Place::Moved(Sprite { x: place.0, y: place.1, size: vram.u8(at + 2), attr, bank: false });
            n = vram.u8(at + 3) & 127;
            if n == 0 {
                break;
            }
        }
    }

    /// Whether the chip shows the far picture as it was worked out, at some of its rows.
    fn far_agrees(&self, m: &Machine) -> bool {
        let mut bad = 0;
        for y in (1..27).step_by(5) {
            let row = (self.far.y >> 3) + y;
            let scroll = h_scroll(m.vdp, 1, y * 8 - (self.far.y & 7));
            let first = (((256 - scroll) & 511) - 256 + 7) >> 3;
            let other = |&x: &i32| self.far.entry(m.rom, &self.sent, x, row) != plane_cell(m.vdp, 1, x, row & 31);
            bad += (first..first + 39).filter(other).count();
        }
        bad <= 24
    }
}

/// What the game keeps but leaves out of its list, because it is too far outside the console's picture.
fn thing(rom: &[u8], ram: &[u8], at: i32, camera: (i32, i32), out: &mut Vec<Sprite>) {
    if ram.u8(at + SHOWN) == 0 || ram.u8(at + LEFT_OUT) == 0 || ram.u8(at + 0x12) != 0 {
        return;
    }
    let which = ram.u16(at + 0x22);
    let picture = if which & 0x8000 != 0 { 0 } else { rom.address(PICTURES + which) };
    let (width, height) = (rom.u16(picture + 4), rom.u16(picture + 6));
    if picture < 0x200 || picture + 8 > rom.len() as i32 || width > 256 || height > 256 {
        return;
    }
    let front = ram.u8(at + 0x10) == 1 || ram.u8(at + 0x10) == 2 && ram.u8(0xf896) != 0;
    let line = (ram.u8(at + 0x11) & 3) << 13 | if front { 0x8000 } else { 0 };
    let flip = ram.u8(at + 0x16) != 0;
    let mut attr = (line + rom.u16(picture) + ram.u16(at + 0x24)) | if flip { 0x800 } else { 0 };
    let (dx, dy) = (rom.u8(picture + 2) as i8 as i32, rom.u8(picture + 3) as i8 as i32);
    let x = ram.s16(at + 0x1a) - camera.0 + if flip { dx } else { -dx };
    let y = ram.s16(at + 0x1e) - camera.1 - height + dy;
    // In sprites of at most 32 by 32, their tiles one after the other.
    for down in (0..height).step_by(32) {
        let h = ((height - down + 7) >> 3).min(4);
        for across in (0..width).step_by(32) {
            let w = ((width - across + 7) >> 3).min(4);
            let x = if flip { x - across - w * 8 } else { x + across };
            out.push(Sprite { x, y: y + down, size: (w - 1) << 2 | (h - 1), attr, bank: false });
            attr += w * h;
        }
    }
}

/// Two columns of 24 pixels. The game lists them only while they reach into the console's picture, and no lower than it.
fn wall(rom: &[u8], ram: &[u8], camera: (i32, i32), out: &mut Vec<Sprite>) {
    let x = ram.s16(WALL_X) - camera.0;
    let art = rom.u16(WALL_PICTURES + (ram.u8(WALL_PICTURE) & 3) * 2);
    let first = -(camera.1 % 48);
    for row in (-2..16).filter(|row| x <= -48 || !(0..12).contains(row)) {
        for column in 0..2 {
            let attr = art + (row & 1) * 9 + column * 18;
            out.push(Sprite { x: x + column * 24, y: first + row * 24, size: 10, attr, bank: false });
        }
    }
}

/// A moving platform. The game lists one only while part of it is in the console's picture.
fn platform(ram: &[u8], at: i32, camera: (i32, i32), out: &mut Vec<Sprite>) {
    let (x, y) = (ram.s16(at + 2) - camera.0, ram.s16(at + 6) - camera.1);
    let (width, height) = (ram.u16(at + 0x1a), ram.u16(at + 0x1c));
    if x < SCREEN_WIDTH && x + width >= 0 && y < SCREEN_HEIGHT && y + height >= 0 {
        return;
    }
    let art = 0x8000 + ram.u16(at + 0x18);
    let (across, down) = (width >> 4, height >> 4);
    let mut add = |x: i32, y: i32, size: i32, attr: i32| out.push(Sprite { x, y, size, attr, bank: false });
    // The ends of a row or a column have pictures of their own.
    let piece = |n: i32, last: i32| art + if n == 0 { 0 } else if n == last { 8 } else { 4 };
    match (ram.u8(at + 0x1f) & 0x7f) >> 1 {
        0 => (0..=across).for_each(|n| add(x + n * 16, y - 2, 7, art)),
        1 => (0..=across).for_each(|n| add(x + n * 16, y, 5, piece(n, across))),
        2 => (0..=down).for_each(|n| add(x, y + n * 16, 5, piece(n, down))),
        3 => (0..=down).for_each(|row| (0..=across).for_each(|n| add(x + n * 16, y + row * 16, 5, art))),
        4 => add(x, y, 4, art),
        _ => {}
    }
}

impl Scene for Level {
    /// The level's flag.
    fn marks(&self, m: &Machine) -> Vec<Mark> {
        let flag = flag(m.ram).filter(|_| level_ready(m) && !is_dark(m.vdp));
        let place = |(x, y): (i32, i32)| Mark { x: x - m.ram.s16(CAMERA_X), y: y - m.ram.s16(CAMERA_Y), kind: MarkKind::Exit };
        flag.map(place).into_iter().collect()
    }

    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let loaded = std::mem::take(&mut self.loaded);
        if loaded || !self.told {
            self.take(m.rom, m.ram);
        }
        let dark = is_dark(m.vdp);
        // A picture that fades away after a fall stays as it was until it is black.
        let fades = m.ram.u16(GAME_MODE) != PLAY && self.sent.u16(GAME_MODE) == PLAY && !dark;
        if self.wide && !loaded && fades {
            self.misses = 0;
        } else if !level_ready(m) || m.ram.u8(FAR_STILL) != 0 {
            self.wide = false;
        } else if !self.wide && (loaded || dark) && differ(m, &self.sent) <= DIFFERENT {
            (self.wide, self.misses) = (true, 0);
        } else if self.misses > GRACE {
            self.wide = false;
        }
        if !self.wide || !round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) {
            return None;
        }
        self.clear = clear_pattern(m.vdp, self.clear);
        let sent = &self.sent[..];
        let (x, y, far) = (sent.s16(CAMERA_X), sent.s16(CAMERA_Y), self.far.y);
        // The ground goes with the camera. The far picture's place across is the chip's, line by line.
        round.layers = [Layer { x, y, scroll_x: -x, scroll_y: y }, Layer { x: 0, y: far, scroll_x: 0, scroll_y: far }];
        let (width, height) = (round.asked.width - SCREEN_WIDTH, round.asked.height - SCREEN_HEIGHT);
        let left = before(SCREEN_WIDTH, width, sent.u16(WIDTH_BLOCKS) * 16, x);
        let top = before(SCREEN_HEIGHT, height, sent.u16(HEIGHT_BLOCKS) * 16, y);
        Some(Margins { left, right: width - left, top, bottom: height - top })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.sprites.fill(Place::Game);
        self.misses = if differ(m, &self.sent) <= DIFFERENT || is_dark(m.vdp) { 0 } else { self.misses + 1 };
        if self.misses > GRACE {
            return false;
        }
        self.far.known &= name_table_b(m.vdp) == FAR_PLANE && self.far_agrees(m);
        round.extras.clone_from(&self.extras);
        if round.asked.displays_at_edges {
            self.move_counters(m, round);
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 1 && !self.far.known {
            return plane_row(m.vdp, 1, x, y & 31, row);
        }
        for (x, cell) in (x..).zip(row) {
            *cell = if layer == 1 {
                self.far.entry(m.rom, &self.sent, x, y)
            } else {
                match layout_entry(m.rom, &self.sent, x, y) {
                    0 => self.clear,
                    entry => entry,
                }
            };
        }
    }

    /// Black past the ends of the level.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let (width, height) = (self.sent.u16(WIDTH_BLOCKS) * 2, self.sent.u16(HEIGHT_BLOCKS) * 2);
        for (x, cell) in (x..).zip(row) {
            if !(0..width).contains(&x) || !(0..height).contains(&y) {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        let rom = mem.rom();
        self.told = (0..).zip(SENT_CODE).all(|(n, word)| rom.u16(SENT as i32 + n * 2) == word);
        if self.told {
            watches.code(SENT);
        }
    }

    fn reached(&mut self, _cpu: &M68k, board: &Board) {
        self.take(board.mem.rom(), &board.mem.ram[..]);
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.loaded = true;
        }
    }
}
