// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen of X-Men 2: a stage drawn past the console's picture from the maps the game keeps in work RAM. Cerebro's
//! screens, the choice, the title and a stage no wider than the screen keep the console's size.
//!
//! For each plane there is a layout (a word for each block of 32 pixels: bits 0 to 8 the block, $200 mirrored left to right,
//! $400 top to bottom, $8000 priority), its width and height in blocks, the blocks (4 by 4 name-table words each) and a base
//! that is added to every word. The low 15 bits of the sum are kept; the priority is that of the layout, turned round by
//! the base. A map as large as the plane, 64 by 32 cells, is whole in video memory and repeats as the plane does.
//!
//! Before every frame the console's picture is compared with the maps. Where a cell differs, as while a part is loaded, the
//! picture has the console's size.

use crate::a5;
use crate::draw::{Draw, BUILD, BUILT};
use crate::status::{scene_name, status, BANI_MAZA, BROOD, CHAMBER, CORRIDOR};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::renderer::name_table_b;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::{
    h_scroll, is_dark, nearest, plane_cell, plane_row, v_scroll, Grow, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK,
};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;

struct Plane {
    map: i32,
    blocks: i32,
    width: i32,
    height: i32,
    base: i32,
    x: i32,
    y: i32,
}

/// g_Fg... for plane A, g_Bg... for plane B.
static PLANES: [Plane; 2] = [
    Plane {
        map: a5(0x3a84),
        blocks: a5(0x3aa6),
        width: a5(0x3a6e),
        height: a5(0x3a78),
        base: a5(0x3a6a),
        x: a5(0x3ac2),
        y: a5(0x3ac4),
    },
    Plane {
        map: a5(0x3a88),
        blocks: a5(0x3a8c),
        width: a5(0x3a7a),
        height: a5(0x3a7c),
        base: a5(0x3a6c),
        x: a5(0x3ac6),
        y: a5(0x3ac8),
    },
];

/// A word at an address of the console: in work RAM or in the cartridge.
fn word_at(rom: &[u8], ram: &[u8], at: i32) -> Option<i32> {
    let at = at & 0xff_ffff;
    if at >= 0xff_0000 {
        Some(ram.u16(at & 0xffff))
    } else {
        (at + 1 < rom.len() as i32).then(|| rom.u16(at))
    }
}

/// Width and height of a plane's map in blocks.
pub fn map_blocks(ram: &[u8], layer: usize) -> Option<(i32, i32)> {
    let (width, height) = (ram.u16(PLANES[layer].width), ram.u16(PLANES[layer].height));
    ((1..0x400).contains(&width) && (1..0x400).contains(&height)).then_some((width, height))
}

/// The name-table word of a cell of a plane's map, as the game writes it. None outside the map.
pub fn map_entry(rom: &[u8], ram: &[u8], layer: usize, x: i32, y: i32) -> Option<i32> {
    let (width, height) = map_blocks(ram, layer)?;
    if !(0..width * 4).contains(&x) || !(0..height * 4).contains(&y) {
        return None;
    }
    let plane = &PLANES[layer];
    let block = word_at(rom, ram, ram.address(plane.map).wrapping_add(((y >> 2) * width + (x >> 2)) * 2))?;
    let (across, down) = (block & 0x200 != 0, block & 0x400 != 0);
    let column = if across { 3 - (x & 3) } else { x & 3 };
    let row = if down { 3 - (y & 3) } else { y & 3 };
    let cell = word_at(rom, ram, ram.address(plane.blocks).wrapping_add(((block & 0x1ff) * 16 + row * 4 + column) * 2))?;
    let turned = cell ^ if across { 0x800 } else { 0 } ^ if down { 0x1000 } else { 0 };
    let base = ram.u16(plane.base);
    Some((turned + base) & 0x7fff | (block ^ base) & 0x8000)
}

/// The place of the map at the top-left of the console's picture: the game's own scroll, put on that of the chip.
fn shown(m: &Machine, layer: usize) -> (i32, i32) {
    let plane = &PLANES[layer];
    // Before the Brood boss the picture stands eight cells further along the plane.
    let shift = if layer == 0 && scene_name(m.ram) == BROOD { 64 } else { 0 };
    let x = nearest(m.ram.s16(plane.x), -h_scroll(m.vdp, layer, 0) - shift, 512);
    (x, nearest(m.ram.s16(plane.y), v_scroll(m.vdp, layer), 256))
}

/// A cell of the picture round a stage. The perimeter's far picture repeats left and right, the elevator's up and down.
fn stage_cell(m: &Machine, layer: usize, x: i32, y: i32) -> Option<i32> {
    let (mut column, mut row) = (x, y);
    if layer == 1 {
        let (width, height) = (m.ram.u16(PLANES[1].width), m.ram.u16(PLANES[1].height));
        if width == 16 || x < 0 && scene_name(m.ram) == BANI_MAZA {
            column = x & 63;
        }
        // The chamber's last lines lie below its map. They are one plane wide, with what is beside them.
        if y >= height * 4 && scene_name(m.ram) == CHAMBER {
            return Some(plane_cell(m.vdp, 1, column, y));
        }
        if height == 8 {
            row = y & 31;
        }
    }
    map_entry(m.rom, m.ram, layer, column, row)
}

/// Whether the plane itself holds all there is.
fn from_chip(m: &Machine, layer: usize) -> bool {
    if map_blocks(m.ram, layer) == Some((16, 8)) {
        return true;
    }
    // The corridor leaves the map of the part before it in memory, but clears plane B.
    let table = name_table_b(m.vdp) as usize;
    layer == 1 && scene_name(m.ram) == CORRIDOR && m.vdp.vram[table..][..4096].iter().all(|&b| b == 0)
}

/// Whether a plane shows its map in every cell of the console's picture.
pub fn agrees(m: &Machine, layer: usize) -> bool {
    let (x0, y0) = shown(m, layer);
    let (first, v) = (h_scroll(m.vdp, layer, 0), v_scroll(m.vdp, layer));
    let mut before = -1;
    (0..SCREEN_HEIGHT).all(|line| {
        let scroll = h_scroll(m.vdp, layer, line);
        if scroll == before && (y0 + line) & 7 != 0 {
            return true;
        }
        before = scroll;
        let x = nearest(x0, x0 + first - scroll, 512);
        (0..if x & 7 != 0 { 41 } else { 40 }).all(|n| {
            let want = stage_cell(m, layer, (x >> 3) + n, (y0 + line) >> 3);
            want.unwrap_or(0) == plane_cell(m.vdp, layer, ((n * 8 - scroll) & 511) >> 3, ((line + v) & 255) >> 3)
        })
    })
}

/// The plane with the stage, when that is wider than the screen. A tall far picture can have more blocks than the stage.
pub fn stage_plane(ram: &[u8]) -> Option<usize> {
    let [a, b] = [0, 1].map(|layer| map_blocks(ram, layer).unwrap_or((0, 0)));
    let (layer, size) = if a.0 <= 16 && b.0 * b.1 > a.0 * a.1 { (1, b) } else { (0, a) };
    (size.0 * 32 > SCREEN_WIDTH).then_some(layer)
}

/// A stage that scrolls across is played, and both planes show their maps.
fn in_play(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    status(m.ram).on
        && matches!(reg[11] & 7, 0 | 3)
        && reg[12] & 7 == 1
        && reg[16] & 0x33 == 1
        && stage_plane(m.ram).is_some()
        && (0..2).all(|layer| from_chip(m, layer) || map_blocks(m.ram, layer).is_some() && agrees(m, layer))
}

/// The portrait and the bars, the first two sprites in play, go to the corner of the picture. They are taken only
/// together, so that the pause's sign, which also comes first, stays in the middle.
fn move_status(m: &Machine, round: &mut Round) {
    let vram = &m.vdp.vram[..];
    let table = (m.vdp.reg[5] as i32 & 126) << 9;
    let sprite = |at: i32| {
        let (x, y) = ((vram.u16(at + 6) & 511) - 128, (vram.u16(at) & 511) - 128);
        Sprite { x, y, size: vram.u8(at + 2), attr: vram.u16(at + 4), bank: false }
    };
    let both = [sprite(table), sprite(table + 8)];
    let bars = |x: i32, size: i32, attr: i32| Sprite { x, y: 179, size, attr, bank: false };
    let portrait = Sprite { x: 37, y: 178, size: 15, attr: 0xa7e8, bank: false };
    let known = both[1] == bars(15, 7, 0xa7f8) || both[1] == bars(23, 3, 0xa7fc);
    if vram.u8(table + 3) & 127 != 1 || both[0] != portrait || !known {
        return;
    }
    let part = |of: i32, long: i32, own: i32| (of * long * 2 + own) / (own * 2);
    let (width, height) = (round.asked.width, round.asked.height);
    let left = both[1].x;
    let under = SCREEN_HEIGHT - (179 + 32);
    let dx = part(left, width, SCREEN_WIDTH) - left - ((width - SCREEN_WIDTH) >> 1);
    let dy = (height - SCREEN_HEIGHT + 1) / 2 + under - part(under, height, SCREEN_HEIGHT);
    for (place, s) in round.sprites.iter_mut().zip(both) {
        *place = Place::Moved(Sprite { x: s.x + dx, y: s.y + dy, ..s });
    }
}

#[derive(Default)]
pub struct Stage {
    wide: Grow<60>,
    from_chip: [bool; 2],
    draw: Draw,
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        self.draw.next_frame();
        let good = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) && in_play(m);
        if !self.wide.step(good, is_dark(m.vdp), || true) {
            return None;
        }
        round.primary = stage_plane(m.ram).unwrap_or(0);
        for layer in 0..2 {
            let (h, v) = (h_scroll(m.vdp, layer, 0), v_scroll(m.vdp, layer));
            self.from_chip[layer] = from_chip(m, layer);
            let (x, y) = if self.from_chip[layer] { (-h, v) } else { shown(m, layer) };
            round.layers[layer] = Layer { x, y, scroll_x: h, scroll_y: v };
        }
        Some(round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        self.draw.show(m.vdp, &mut round.extras);
        round.sprites.fill(Place::Game);
        if round.asked.displays_at_edges {
            move_status(m, round);
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if self.from_chip[layer] {
            return plane_row(m.vdp, layer, x, y, row);
        }
        for (x, cell) in (x..).zip(row) {
            *cell = stage_cell(m, layer, x, y).unwrap_or(0);
        }
    }

    /// Black past the ends of the stage.
    fn cover(&mut self, m: &Machine, round: &Round, x: i32, y: i32, row: &mut [u8]) {
        if self.from_chip[round.primary] {
            return;
        }
        let (width, height) = map_blocks(m.ram, round.primary).unwrap_or((0, 0));
        for (x, cell) in (x..).zip(row) {
            if !(0..width * 4).contains(&x) || !(0..height * 4).contains(&y) {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        if self.draw.power_on(mem.rom()) {
            watches.code(BUILD);
            watches.code(BUILT);
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        if self.wide.on {
            self.draw.reached(cpu, &board.mem.ram);
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.draw.forget();
        }
    }
}
