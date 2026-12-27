// SPDX-License-Identifier: GPL-3.0-only
//! Widescreen in the levels. The game keeps a level's whole map in work RAM, a word for every 16-pixel block, so the
//! sides are its own ground; the far layer is drawn once, 512 pixels that go round, and goes on from its plane. The
//! things in the sides are `sprites`.

use crate::memory::*;
use crate::sprites::Sprites;
use mdengine::game::Watches;
use mdengine::genesis::Mem;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::twin::Twin;
use shared::Bytes;
use widescreen::{before, is_dark, Layer, Machine, Margins, Panel, Round, Scene, To, BLACK};

const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
/// The picture starts this far into the camera's place, across and down.
const INTO: i32 = 16;
/// Where the map's memory ends.
const LAYOUT_END: i32 = 0xb544;
/// Rows of the black strip over the picture's top, where the status display stands: only the levels have it.
const STRIP_ROWS: u8 = 3;
/// Cells that may differ from the map: ground the game draws over. For so many pictures in a row more may.
const DIFFERENT: i32 = 60;
const GRACE: i32 = 40;

/// The entry of the level's cell, or 0 outside the map.
fn cell(rom: &[u8], ram: &[u8], x: i32, y: i32) -> i32 {
    let (row, column) = (y >> 1, x >> 1);
    if row < 0 || column < 0 || row >= ram.u16(ROWS) || column >= ram.u16(ROW_BLOCKS) {
        return 0;
    }
    let block = ram.u16(LAYOUT + row * ram.u16(ROW_BYTES) + column * 2);
    let at = ram.u32(BLOCKS) as i32 + block + (y & 1) * 4 + (x & 1) * 2;
    rom.u16(at)
}

/// The level's own figures agree with each other.
fn has_map(rom: &[u8], ram: &[u8]) -> bool {
    let (across, down) = (ram.u16(ROW_BLOCKS), ram.u16(ROWS));
    let table = ram.u32(BLOCKS) as usize;
    across >= 20
        && down >= 14
        && ram.u16(ROW_BYTES) == across * 2
        && ram.u16(LEVEL_WIDTH) == across * 16
        && ram.u16(LEVEL_HEIGHT) == down * 16
        && LAYOUT + across * down * 2 <= LAYOUT_END
        && table >= 0x200
        && table < rom.len()
}

/// The first and the last pixel of the level that its camera ever shows.
fn ends(ram: &[u8]) -> [i32; 2] {
    [INTO, ram.u16(LEVEL_WIDTH) - INTO]
}

/// Where each layer stands: the near one where the chip shows it, the place nearest the camera; the far one in its own
/// plane's pixels.
fn place(ram: &[u8], vdp: &Vdp) -> [Layer; 2] {
    let table = i32::from(vdp.reg[13] & 0x3f) << 10;
    let near = |camera: i32, scroll: i32, page: i32| camera + (((scroll - camera + page / 2) & (page - 1)) - page / 2);
    let [h, far_h] = [0, 2].map(|layer| vdp.vram[..].u16(table + layer) & 0x3ff);
    let [v, far_v] = [0, 1].map(|layer| i32::from(vdp.vsram[layer]) & 0x3ff);
    [
        Layer { x: near(ram.u16(CAMERA_X) + INTO, -h, 512), y: near(ram.u16(CAMERA_Y) + INTO, v, 256), scroll_x: h, scroll_y: v },
        Layer { x: -far_h, y: far_v, scroll_x: far_h, scroll_y: far_v },
    ]
}

/// The chip shows a level as expected, and its near layer holds what the map says.
fn matches(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    let set = reg[1] & 0x40 != 0 && reg[11] & 7 == 0 && reg[12] & 0x81 == 0x81 && reg[16] == 1 && reg[18] == STRIP_ROWS;
    if !set || !has_map(m.rom, m.ram) {
        return false;
    }
    let base = i32::from(reg[2] & 0x38) << 10;
    let Layer { x: left, y: top, .. } = place(m.ram, m.vdp)[0];
    let (mut drawn, mut differed) = (false, 0);
    for y in (top + 7) >> 3..(top + HEIGHT) >> 3 {
        for x in (left + 7) >> 3..(left + WIDTH) >> 3 {
            let entry = m.vdp.vram[..].u16(base + (y & 31) * 128 + (x & 63) * 2);
            drawn |= entry != 0;
            differed += i32::from(entry != cell(m.rom, m.ram, x, y));
        }
    }
    drawn && differed <= DIFFERENT
}

#[derive(Default)]
pub struct Level {
    /// The copies the game's routines run on, for a cartridge that is known.
    twin: Option<Box<Twin>>,
    sprites: Sprites,
    wide: bool,
    /// A moment was loaded: the choice of size is made again.
    stale: bool,
    misses: i32,
}

impl Scene for Level {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let twin = self.twin.as_mut()?;
        // The size changes only while nothing is shown. A loaded state may begin in the middle of a level.
        let loaded = std::mem::take(&mut self.stale);
        if loaded || is_dark(m.vdp) {
            self.misses = 0;
            self.wide = matches(m);
        }
        let spare = round.asked.width - WIDTH;
        let on = self.wide && spare > 0;
        round.extras.clear();
        // The status display's strip goes on to both sides.
        let strip = Panel { lines: i32::from(STRIP_ROWS) * 8, bottom: false, to: To::Across };
        round.panel = on.then_some(strip);
        if !on {
            return None;
        }
        round.layers = place(m.ram, m.vdp);
        let [start, end] = ends(m.ram);
        let left = before(WIDTH, spare, end - start, m.ram.u16(CAMERA_X) + INTO - start);
        self.sprites.gather(twin, m.ram, [left, spare - left], &mut round.bank, &mut round.extras);
        Some(Margins { left, right: spare - left, top: 0, bottom: 0 })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.layers = place(m.ram, m.vdp);
        self.misses = if matches(m) { 0 } else { self.misses + 1 };
        self.misses <= GRACE
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let far = i32::from(m.vdp.reg[4] & 7) << 13;
        for (x, out) in (x..).zip(row) {
            *out = match layer {
                0 => cell(m.rom, m.ram, x, y),
                _ => m.vdp.vram[..].u16(far + (y & 31) * 128 + (x & 63) * 2),
            };
        }
    }

    fn cover(&mut self, m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let [start, end] = ends(m.ram);
        let below = y >= m.ram.u16(ROWS) * 2;
        for (x, out) in (x..).zip(row) {
            if x * 8 < start || x * 8 >= end || y < 0 || below {
                *out = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, _watches: &mut Watches) {
        let rom = mem.rom();
        *self = Level { twin: known_code(rom).then(|| Box::new(Twin::new(rom.to_vec()))), ..Level::default() };
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.stale = true;
        }
    }
}
