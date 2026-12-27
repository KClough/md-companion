// SPDX-License-Identifier: GPL-3.0-only
//! QuackShot's widescreen: in play, both planes drawn past the console's picture from the area's map, which the game keeps
//! unpacked in work RAM. The title, the plane's map, the flight, menus and loading keep the console's size.
//!
//! Each plane has a record of 64 bytes: +$00 the camera's furthest x and +$08 its furthest y (the area is 320 and 224 pixels
//! more), +$10 the layout (a byte for each chunk of 256 pixels, 32 a row), +$14 the chunks (16 by 16 block numbers each),
//! +$18 the blocks (four name-table words each), +$20 the camera's y and +$24 its x, without a shake.
//!
//! The status bar is the window from line 192 on. What an area has in its last 32 lines lies behind it even with the camera
//! at its lowest, and the maps fill them with blocks never meant to be seen: they are black, as is all past the area's ends.
//!
//! The game keeps objects from about 113 pixels left of the picture to 64 right of it. Its sprite builder ($9AE0) writes
//! each sprite to the list and drops it again when it lies outside the console's picture. There it is caught, and shown in
//! the frame after, with the list it was left out of. What the game has not made yet is in `objects`.

use crate::objects::{Size, Waiting, BUILD, SPAWN};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::{Keep, Stream};
use shared::Bytes;
use widescreen::{
    h_scroll, is_dark, mirrored, nearest, plane_row, v_scroll, Caps, Corners, Ends, Grow, Layer, Machine, Margins, Panel, Place, Round, Scene,
    Sprite, To, BLACK,
};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
/// Lines above the status bar.
const FIELD_LINES: i32 = 192;
/// Rows of cells at an area's foot that always lie behind it.
pub const HIDDEN_ROWS: i32 = (SCREEN_HEIGHT - FIELD_LINES) >> 3;
/// Cells above the bar that may differ from the map.
const DIFFERENT: usize = 24;

const STATE: i32 = 0xff18;
/// The state's highest bit says that it has begun.
pub const FLIES: i32 = 2;
const LOADS: i32 = 4;
pub const PLAYS: i32 = 5;
/// Which routine serves the vertical interrupt; 1 in play.
const INTERRUPT: i32 = 0xff1a;
const RECORDS: [i32; 2] = [0x8500, 0x8540];
pub const CAMERA_Y: i32 = 0x8520;
pub const CAMERA_X: i32 = 0x8524;
pub const SHAKE_X: i32 = 0x8f86;
pub const SHAKE_Y: i32 = 0x8f88;
/// The place and the room.
const HERE: i32 = 0x8f34;
/// The message opened last: the command that writes its first cell to plane A, and its columns and rows less one.
const MESSAGE: i32 = 0xa360;
/// Donald's animation, odd while he faces right.
const FACING: i32 = 0xa2c5;

/// Sprites placed left of this (the chip counts from 128) hide others, and are not to be seen themselves.
const HIDDEN_LEFT_OF: i32 = 0x60;
const NOWHERE: Place = Place::Round(Sprite { x: 0, y: 0x4000, size: 0, attr: 0, bank: false });

/// Where the builder drops a sprite left or right of the picture. D0 has its x; its y, size and attribute are in the six
/// bytes just written, before A2.
const DROP: u32 = 0x9bde;
const DROP_CODE: [u8; 8] = [0x53, 0x38, 0xee, 0x40, 0x5d, 0x4a, 0x7a, 0x01];
/// Where it drops one above or below. D0 has its y, A1 points behind that in the sprite's data, D4 is the object's x. A
/// mirrored sprite is known by the way back.
const DROP_Y: u32 = 0x9bc8;
const DROP_Y_CODE: [u8; 6] = [0x58, 0x49, 0x7a, 0x01, 0x4e, 0x75];
const MIRRORED: u32 = 0x9b66;
/// Where it takes away an object (A0) for its distance: 128 pixels left of the picture or above it, 512 from its corner.
const TOO_FAR: u32 = 0xb6c2;
/// At most so many extra sprites.
const MOST: usize = 240;

/// Columns 128 to 159 of the bar hold the lives, column 160 parts them from the item. Each half gets a closed end: the
/// bar's own outer edge, mirrored. The right half's first column, the side of the box of lives below its bevel, becomes
/// plate there, which is the column after it.
static BAR: Corners = Corners {
    split: 160,
    below: 0,
    blank: 0,
    ends: Ends::Caps(&Caps {
        left: &[&[7], &[6], &[5], &[4], &[3], &[2], &[1], &[0]],
        right: &[
            &[319],
            &[318],
            &[317],
            &[316],
            &[315],
            &[314],
            &[313],
            &[
                160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 161, 161, 161, 161, 161, 161, 161,
                161, 160,
            ],
        ],
        cover: 1,
    }),
};

/// What the game does (`PLAYS` and the like).
pub fn state(ram: &[u8]) -> i32 {
    ram.u16(STATE) & 0x7fff
}

/// Width and height of a plane's area in pixels.
pub fn area_size(ram: &[u8], layer: usize) -> (i32, i32) {
    (ram.u16(RECORDS[layer]) + SCREEN_WIDTH, ram.u16(RECORDS[layer] + 8) + SCREEN_HEIGHT)
}

/// Whether a plane's record describes a map in work RAM.
pub fn has_map(ram: &[u8], layer: usize) -> bool {
    let (width, height) = area_size(ram, layer);
    [0x10, 0x14, 0x18].iter().all(|at| ram.u8(RECORDS[layer] + at + 1) == 0xff) && width <= 32 * 256 && height <= 8 * 256
}

/// The name-table word of a cell of a plane's area, 0 outside it. The far plane repeats across.
pub fn map_entry(ram: &[u8], layer: usize, x: i32, y: i32) -> i32 {
    let at = RECORDS[layer];
    let (width, height) = area_size(ram, layer);
    let columns = width >> 3;
    let x = if layer == 1 { x.rem_euclid(columns) } else { x };
    if !(0..columns).contains(&x) || !(0..height >> 3).contains(&y) {
        return 0;
    }
    let part = |record: i32, n: i32| ram.address(at + record).wrapping_add(n) & 0xffff;
    let chunk = ram.u8(part(0x10, (y >> 5) * 32 + (x >> 5)));
    let block = ram.u8(part(0x14, chunk * 256 + ((y >> 1) & 15) * 16 + ((x >> 1) & 15)));
    ram.u16(part(0x18, block * 8 + (y & 1) * 4 + (x & 1) * 2))
}

/// The screen is laid out as play has it.
fn laid_out(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    m.ram.u16(INTERRUPT) == 1
        && reg[12] & 0x81 == 0x81
        && reg[16] & 0x33 == 1
        && reg[11] & 4 == 0
        && has_map(m.ram, 0)
        && has_map(m.ram, 1)
}

pub fn in_play(m: &Machine) -> bool {
    state(m.ram) == PLAYS && laid_out(m)
}

/// An area was loaded and its picture comes up from black: the display is on again, play has yet to begin.
fn coming_up(m: &Machine) -> bool {
    state(m.ram) == LOADS && m.vdp.reg[1] & 0x40 != 0 && laid_out(m)
}

/// The message opened last, as cells of plane A: its column and row, then its width and height. The game keeps the cells it
/// covers, and the area goes on round it.
fn message(ram: &[u8]) -> Option<[i32; 4]> {
    let at = ram.u16(MESSAGE);
    let (columns, rows) = (ram.u16(MESSAGE + 2) + 1, ram.u16(MESSAGE + 4) + 1);
    let known = at & 0xf000 == 0x4000 && (3..=40).contains(&columns) && (3..=28).contains(&rows);
    known.then_some([(at >> 1) & 63, (at >> 7) & 31, columns, rows])
}

/// Whether plane A shows the area above the status bar. Rows that scroll in a wave are left out.
pub fn shows_area(m: &Machine) -> bool {
    let camera_y = nearest(m.ram.u16(CAMERA_Y), v_scroll(m.vdp, 0), 256);
    let message = message(m.ram);
    let covered = |x: i32, y: i32| message.is_some_and(|[x0, y0, columns, rows]| (x - x0) & 63 < columns && (y - y0) & 31 < rows);
    let (mut bad, mut drawn) = (0, false);
    let mut plane = [0; 40];
    for y in (camera_y + 7) >> 3..(camera_y + FIELD_LINES) >> 3 {
        let line = y * 8 - camera_y;
        let scroll = h_scroll(m.vdp, 0, line);
        if h_scroll(m.vdp, 0, line + 7) != scroll {
            continue;
        }
        let camera_x = nearest(m.ram.u16(CAMERA_X), -scroll, 512);
        let (first, end) = ((camera_x + 7) >> 3, (camera_x + SCREEN_WIDTH) >> 3);
        let row = &mut plane[..(end - first) as usize];
        plane_row(m.vdp, 0, first, y, row);
        drawn |= row.iter().any(|&entry| entry != 0);
        bad += (first..).zip(row).filter(|(x, entry)| **entry != map_entry(m.ram, 0, *x, y) && !covered(*x, y)).count();
        if bad > DIFFERENT {
            return false;
        }
    }
    drawn
}

#[derive(Default)]
pub struct Area {
    wide: Grow,
    /// The cells of the area that the console can show.
    columns: i32,
    rows: i32,
    waiting: Waiting,
    /// The cartridge has the routines that `waiting` runs.
    known: bool,
    /// The size of the picture asked for, counted evenly round the 224 lines on which the game places sprites.
    size: Size,
    /// The sprites left out of the picture the game is building, shown once it is finished.
    caught: Vec<Sprite>,
    finished: bool,
    /// Those of the finished one, and the room they belong to.
    far: Vec<Sprite>,
    far_room: u32,
    /// Another moment was loaded, and with it what was hidden there, if that was known.
    loaded: Option<Option<Vec<i32>>>,
}

impl Area {
    fn wider(&self) -> bool {
        self.size.0 > SCREEN_WIDTH || self.size.1 > SCREEN_HEIGHT
    }

    fn catch(&mut self, s: Sprite) {
        if self.caught.len() < MOST {
            self.caught.push(s);
        }
    }

    /// The far sprites of the picture that work RAM holds, for a frame whose own were never caught.
    fn from_memory(&mut self, ram: &[u8]) {
        self.far.clear();
        self.far_room = ram.u32(HERE);
        self.waiting.dropped(ram, &mut self.far, MOST);
        self.waiting.add(ram, self.size, &mut self.far, MOST, false);
    }

    fn jumped(&mut self, ram: &[u8], hidden: Option<Vec<i32>>) {
        self.waiting.clear();
        match hidden {
            Some(hidden) => self.waiting.hidden = hidden,
            None => self.waiting.hide_behind(ram, self.size, ram.u8(FACING) & 1 != 0),
        }
        self.far.clear();
        self.finished = false;
        if self.wide.on && self.known {
            self.from_memory(ram);
        }
    }
}

/// Whether the map may go round the picture.
fn shows(m: &Machine) -> bool {
    (in_play(m) || coming_up(m)) && shows_area(m)
}

impl Scene for Area {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let lines = m.vdp.picture_lines;
        self.size = (round.asked.width, round.asked.height + lines - SCREEN_HEIGHT);
        let good = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) && shows(m);
        let was = self.wide.on;
        let on = self.wide.step(good, is_dark(m.vdp), || true);
        if let Some(hidden) = self.loaded.take() {
            self.jumped(m.ram, hidden);
        } else if std::mem::take(&mut self.finished) {
            self.far.clone_from(&self.caught);
        }
        // The first picture of an area that comes up is built, but the pass has not run yet.
        if on && !was && coming_up(m) {
            self.waiting.forget();
            self.from_memory(m.ram);
        }
        if !on {
            // The game may stand still over a picture finished before the view grew; a new room begins with none.
            if self.far_room != m.ram.u32(HERE) {
                self.far.clear();
            }
            return None;
        }
        round.extras.clone_from(&self.far);
        let table = (m.vdp.reg[5] as i32 & 0x7e) << 9;
        for (n, place) in (0..).zip(&mut round.sprites) {
            let hidden = m.vdp.vram[..].u16(table + n * 8 + 6) & 0x1ff < HIDDEN_LEFT_OF;
            *place = if hidden { NOWHERE } else { Place::Game };
        }
        let (width, height) = area_size(m.ram, 0);
        (self.columns, self.rows) = (width >> 3, (height >> 3) - HIDDEN_ROWS);
        round.layers = RECORDS.map(|at| Layer::at(m.ram.u16(at + 0x24), m.ram.u16(at + 0x20)));
        Some(round.asked.centred(SCREEN_WIDTH, lines))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        let bar = round.asked.displays_at_edges && m.vdp.reg[18] == 0x98;
        round.panel = bar.then_some(Panel { lines: m.vdp.picture_lines - FIELD_LINES, bottom: true, to: To::Corners(BAR) });
        !is_dark(m.vdp) && shows(m)
    }

    /// The far plane scrolls half as far as the area, so above its top the area still has up to 16 lines, which the console
    /// shows with the sky behind them: the plane's top row goes on there.
    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let y = if layer == 1 { y.max(0) } else { y };
        for (x, cell) in (x..).zip(row) {
            let (x, turn) = if layer == 0 { mirrored(x, 0) } else { (x, 0) };
            *cell = map_entry(m.ram, layer, x, y) ^ turn;
        }
    }

    /// Black past the ends of the area.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if x >= self.columns || !(0..self.rows).contains(&y) {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        let rom = mem.rom();
        let is = |at: u32, code: &[u8]| rom.get(at as usize..).is_some_and(|rom| rom.starts_with(code));
        *self = Area::default();
        self.known = is(DROP, &DROP_CODE) && self.waiting.power_on(rom);
        if is(DROP, &DROP_CODE) {
            for at in [BUILD, SPAWN, TOO_FAR, DROP] {
                watches.code(at);
            }
            if is(DROP_Y, &DROP_Y_CODE) {
                watches.code(DROP_Y);
            }
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        let ram = &board.mem.ram[..];
        let word = |r: u32| r as i16 as i32;
        let r = &cpu.r;
        match cpu.pc {
            BUILD => self.caught.clear(),
            SPAWN => {
                self.finished = true;
                self.far_room = ram.u32(HERE);
                if self.known && self.wider() {
                    self.waiting.add(ram, self.size, &mut self.caught, MOST, true);
                }
            }
            // Its placement waits again, where it was first.
            TOO_FAR => {
                let placement = ram.u16((r[8] as i32 & 0xffff) + 0x2e) - 3;
                self.waiting.hidden.retain(|&p| p != placement);
            }
            DROP => {
                let at = (r[10] as i32 - 6) & 0xffff;
                let (x, y) = (word(r[0]) - 128, (ram.u16(at) & 0x3ff) - 128);
                self.catch(Sprite { x, y, size: ram.u8(at + 2) & 15, attr: ram.u16(at + 4), bank: false });
            }
            DROP_Y if self.size.1 > SCREEN_HEIGHT => {
                let y = word(r[0]) - 128;
                let margin = (self.size.1 - SCREEN_HEIGHT) >> 1;
                if y <= -margin - 32 || y >= SCREEN_HEIGHT + margin {
                    return;
                }
                let rom = board.mem.rom();
                let at = r[9] as i32 & 0xff_ffff;
                let object = r[8] as i32 & 0xffff;
                let mirrored = ram.u32(r[15] as i32 & 0xffff) & 0xff_ffff == MIRRORED;
                let mut s = Sprite { y, size: rom.u8(at) & 15, ..Sprite::default() };
                let dx = rom.u8(at + 3) as i8 as i32;
                let dx = if mirrored { -dx - s.width() } else { dx } as i8 as i32;
                s.x = word(r[4]) + dx + ram.u8(object + 0x2c) as i8 as i32 + ram.s16(SHAKE_X) - 128;
                s.attr = ((rom.u16(at + 1) ^ if mirrored { 0x800 } else { 0 }) + ram.u16(object + 0x0a)) & 0xffff;
                self.catch(s);
            }
            _ => {}
        }
    }

    /// What was beaten in the picture belongs to the moment: 0 where it is not known, otherwise how many and which.
    fn keep(&mut self, s: &mut Stream) {
        let mut list = [0u16; 65];
        if !s.reading() && self.wider() && self.known {
            let hidden = &self.waiting.hidden[..self.waiting.hidden.len().min(64)];
            list[0] = hidden.len() as u16 + 1;
            list.iter_mut().skip(1).zip(hidden).for_each(|(to, &p)| *to = p as u16);
        }
        let read = s.spare_field("hidden", |s| list.keep(s));
        if s.reading() {
            let count = if read { list[0] as usize } else { 0 };
            self.loaded = Some((1..=65).contains(&count).then(|| list[1..count].iter().map(|&p| p as i32).collect()));
        }
    }
}
