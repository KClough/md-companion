// SPDX-License-Identifier: GPL-3.0-only
//! Light Crusader's widescreen: the room goes on past the console's picture with the same pairs of tiles that the game's
//! own routine copies to the planes. They come from picture grids in work RAM, separate from the grid of heights. The
//! addresses are the same in all four releases.

use crate::objects::Objects;
use crate::status::{in_play, GAME_STATE, PLAY};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::{h_scroll, is_dark, nearest, v_scroll, Corners, Layer, Machine, Margins, Panel, Place, Round, Scene, Sprite, To, BLACK};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
/// Lines of the status strip, the window at the top.
const STRIP: i32 = 32;
/// For plane A and plane B: the grid of chunks, 16 by 16 bytes, each for 16 by 8 tiles, and the plane's name table.
const GRIDS: [i32; 2] = [0xf00, 0xe00];
const PLANES: [i32; 2] = [0xc000, 0xe000];
/// The layers' records: the grid, the plane and the camera, 24 bytes for each.
const LAYERS: i32 = 0xea1c;
/// Eight words for each row of a chunk, each the place of a pair of tiles counted from `PAIRS`.
const CHUNKS: i32 = 0x1000;
const PAIRS: i32 = 0x5000;

fn chunk(ram: &[u8], layer: usize, x: i32, y: i32) -> i32 {
    if (0..256).contains(&x) && (0..128).contains(&y) { ram.u8(GRIDS[layer] + (y >> 3) * 16 + (x >> 4)) } else { 0 }
}

/// $00553A in the US release.
fn room_tile(ram: &[u8], layer: usize, x: i32, y: i32) -> i32 {
    match chunk(ram, layer, x, y) {
        0 => 0,
        number => ram.u16(PAIRS + (ram.s16(CHUNKS + number * 128 + (y & 7) * 16 + (x & 14)) & !1) + 2 * (x & 1)),
    }
}

#[derive(Default)]
pub struct Dungeon {
    objects: Objects,
    /// The room is shown around the console's picture.
    shown: bool,
    /// Work RAM as it was when the game left play: it loads the next room while this one still fades.
    kept: Option<Vec<u8>>,
    /// A great enemy is a picture of its own on plane A, 64 by 28 cells, moved line by line; the room is plane B.
    great: bool,
}

impl Dungeon {
    fn room<'a>(&'a self, m: &Machine<'a>) -> &'a [u8] {
        self.kept.as_deref().unwrap_or(m.ram)
    }

    /// Where the layers lie: the camera can already be a step ahead of the picture, so only its high bits are taken. None
    /// when the chip shows no room.
    fn place(&mut self, m: &Machine) -> Option<[Layer; 2]> {
        let (vdp, reg) = (m.vdp, &m.vdp.reg);
        if is_dark(vdp) {
            return None;
        }
        // A room shown wide a frame ago stays while it fades, at a door or on the way to the menu.
        let ram = self.room(m);
        if !self.shown && (!in_play(ram) || ram.u16(GAME_STATE) != PLAY) {
            return None;
        }
        let scrolls = reg[11] & 7;
        let mode = [0, 3].contains(&scrolls) && reg[12] & 7 == 1 && reg[16] & 0x33 == 1 && reg[1] & 8 == 0;
        let window = reg[17] == 0 && i32::from(reg[18]) == STRIP / 8 && reg[2] & 56 == 48 && reg[4] & 7 == 7;
        if !mode || !window {
            return None;
        }
        let mut layers = [Layer::default(); 2];
        for (n, layer) in layers.iter_mut().enumerate() {
            let at = LAYERS + n as i32 * 24;
            if ram.u32(at) != 0xffff_0000 + GRIDS[n] as u32 || ram.u16(at + 4) != PLANES[n] {
                return None;
            }
            let (h, v) = (h_scroll(vdp, n, 0), v_scroll(vdp, n));
            *layer = Layer { x: nearest(ram.u16(at + 6), -h, 512), y: nearest(ram.u16(at + 10), v, 256), scroll_x: h, scroll_y: v };
        }
        self.great = scrolls == 3;
        (self.great || (layers[0].x, layers[0].y) == (layers[1].x, layers[1].y)).then_some(layers)
    }

    /// The layers where the picture shows this room. The window covers the first four rows, and the game fills the planes
    /// only below them.
    fn matches(&mut self, m: &Machine) -> Option<[Layer; 2]> {
        let layers = self.place(m)?;
        let ram = self.room(m);
        let Layer { x, y, .. } = layers[1];
        let vram = &m.vdp.vram[..];
        let whole = |from: i32, to: i32| (from + 7) >> 3..to >> 3;
        let planes = if self.great { 1..2 } else { 0..2 };
        let same = |layer: usize, cx: i32, cy: i32| room_tile(ram, layer, cx, cy) == vram.u16(PLANES[layer] + (cy & 31) * 128 + (cx & 63) * 2);
        let row = |layer: usize, cy: i32| whole(x, x + SCREEN_WIDTH).all(|cx| same(layer, cx, cy));
        planes.into_iter().all(|layer| whole(y + STRIP, y + SCREEN_HEIGHT).all(|cy| row(layer, cy))).then_some(layers)
    }
}

impl Scene for Dungeon {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if m.ram.u16(GAME_STATE) == PLAY || !self.shown {
            self.kept = None;
        } else if self.kept.is_none() {
            self.kept = Some(m.ram.to_vec());
        }
        let layers = if round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) { self.matches(m) } else { None };
        self.shown = layers.is_some();
        round.layers = layers?;
        round.primary = 1;
        let corner = To::Corners(Corners { split: SCREEN_WIDTH, ..Corners::default() });
        round.panel = round.asked.displays_at_edges.then_some(Panel { lines: STRIP, bottom: false, to: corner });
        Some(round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        let Some(layers) = self.matches(m) else { return false };
        round.layers = layers;
        // Without the room's objects the game's own list is used, less the sprites that hide what is behind the strip: with
        // the strip in the corner they would cut people off below it.
        let all = self.objects.show(m.rom, m.vdp, round);
        let table = (i32::from(m.vdp.reg[5]) & 0x7e) << 9;
        for (n, place) in round.sprites.iter_mut().enumerate() {
            let hides = round.panel.is_some() && m.vdp.vram[..].u16(table + n as i32 * 8 + 6) & 0x1ff == 0;
            *place = if all || hides { Place::Round(Sprite { y: -4096, ..Sprite::default() }) } else { Place::Game };
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let ram = self.room(m);
        for (x, cell) in (x..).zip(row) {
            *cell = if !self.great || layer == 1 {
                room_tile(ram, layer, x, y)
            } else if (0..64).contains(&x) && (0..28).contains(&y) {
                m.vdp.vram[..].u16(PLANES[0] + y * 128 + x * 2)
            } else {
                0
            };
        }
    }

    fn cover(&mut self, m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let ram = self.room(m);
        for (x, cell) in (x..).zip(row) {
            if !self.great && chunk(ram, 0, x, y) == 0 && chunk(ram, 1, x, y) == 0 {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.objects.power_on(mem, watches);
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.objects.reached(cpu, board);
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.objects.forget();
        }
    }
}
