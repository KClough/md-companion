// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen picture: in a mission, the whole map around the console's own picture.
//!
//! The planes are 64 by 32 cells with one scroll value for the whole screen, the same for both; the status display is
//! sprites. The mission map is two byte maps of 100 by 64 blocks, the ground (plane B) and the buildings (plane A).
//! Each byte names a block of 4 by 4 cells: 16 name-table words in the ROM, 32 bytes a block, in the mission's own
//! table (the long at $FF0030). The plane's own origin is not the world's: the game picks it when it fills the planes,
//! so it is found from the camera and the scroll and confirmed by the cells themselves.
//!
//! The margins also show what stands, lies and flies there (objects.rs), placed where the game would draw it.

use crate::objects::{self, Kind, Piece};
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::vdp::Vdp;
use mdengine::{game::Watches, state::Stream};
use shared::Bytes;
use widescreen::{h_scroll, is_dark, plane_cell, v_scroll, Grow, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

const SCREEN_W: i32 = 320;
const SCREEN_H: i32 = 224;
pub const CAMERA_X: i32 = 0x3c00;
pub const CAMERA_Y: i32 = 0x3c02;
pub const GROUND: i32 = 0x755c;
pub const BUILDINGS: i32 = 0x5c5c;
pub const MAP_COLUMNS: i32 = 100;
pub const MAP_ROWS: i32 = 64;
/// The block table of the first mission, and the long in work RAM that points at this mission's.
const BLOCKS: u32 = 0x758f8;
const BLOCK_TABLE: i32 = 0x30;
/// The scroll the game has worked out, across (negated) and down.
const SCROLL_X: i32 = 0x26;
const SCROLL_Y: i32 = 0x2a;
/// The main loop waits for the vertical interrupt in these two loops. Only when the interrupt finds it waiting does the
/// game show a new frame, a third of the frames in play not: the game moves at 20 frames a second. Each pair is a
/// loop's first instruction and the one after it.
const WAIT_LOOPS: [[u32; 2]; 2] = [[0xf958, 0xf968], [0xf9be, 0xf9ce]];
/// Sprites 0 to 3 of the game's list are the status display, a pair at each top corner, with these tiles.
const HUD_SPRITES: usize = 4;
const HUD_TILES: i32 = 0x6e0;

/// The name-table word of a world cell from one of the byte maps, 0 outside it.
fn block_entry(rom: &[u8], ram: &[u8], map: i32, x: i32, y: i32) -> i32 {
    if !(0..MAP_COLUMNS * 4).contains(&x) || !(0..MAP_ROWS * 4).contains(&y) {
        return 0;
    }
    let pointer = ram.u32(BLOCK_TABLE);
    let table = if pointer >= 0x200 && pointer as usize + 256 * 32 <= rom.len() { pointer } else { BLOCKS };
    let block = ram.u8(map + (y >> 2) * MAP_COLUMNS + (x >> 2));
    rom.u16(table as i32 + block * 32 + (((y & 3) << 2) | (x & 3)) * 2)
}

/// Layer 0 is plane A, the buildings, shown with the priority bit; layer 1 the ground.
fn layer_entry(rom: &[u8], ram: &[u8], layer: usize, x: i32, y: i32) -> i32 {
    match layer {
        0 => block_entry(rom, ram, BUILDINGS, x, y) | 0x8000,
        _ => block_entry(rom, ram, GROUND, x, y),
    }
}

/// The scroll both planes share, or None when they differ or it varies by line.
fn shared_scroll(vdp: &Vdp) -> Option<(i32, i32)> {
    let scroll = |plane| (h_scroll(vdp, plane, 0), v_scroll(vdp, plane));
    (vdp.reg[11] & 7 == 0 && scroll(0) == scroll(1)).then(|| scroll(0))
}

/// The world pixel at the top left of the console's picture, for a plane origin, nearest the camera.
fn screen_origin(origin: (i32, i32), (h, v): (i32, i32), ram: &[u8]) -> (i32, i32) {
    let near = |want: i32, at: i32, page: i32| at + ((f64::from(want - at) / f64::from(page) + 0.5).floor() as i32) * page;
    (near(ram.u16(CAMERA_X), origin.0 + (-h & 511), 512), near(ram.u16(CAMERA_Y), origin.1 + (v & 255), 256))
}

/// Whether the maps read with this plane origin are what both planes show on the console's picture.
fn fits(m: &Machine, origin: (i32, i32), scroll: (i32, i32)) -> bool {
    let (x, y) = screen_origin(origin, scroll, m.ram);
    (0..28).all(|row| {
        let world_y = y + row * 8;
        (0..40).all(|column| {
            let world_x = x + column * 8;
            let (cell_x, cell_y) = ((world_x - origin.0) >> 3, (world_y - origin.1) >> 3);
            (0..2).all(|layer| {
                layer_entry(m.rom, m.ram, layer, world_x >> 3, world_y >> 3) == plane_cell(m.vdp, layer, cell_x, cell_y)
            })
        })
    })
}

/// The screen is laid out as in a mission: display on, 320 wide, planes of 64 by 32 cells, one scroll, and ground under
/// the camera (an empty plane would match an empty map).
fn play_layout(m: &Machine) -> bool {
    let r = &m.vdp.reg;
    let (x, y) = (m.ram.u16(CAMERA_X), m.ram.u16(CAMERA_Y));
    r[1] & 0x40 != 0
        && r[12] & 1 != 0
        && r[12] & 6 == 0
        && r[16] & 0x33 == 1
        && x <= MAP_COLUMNS * 32 - SCREEN_W
        && y <= MAP_ROWS * 32 - SCREEN_H
        && m.ram.u8(GROUND + ((y + 112) >> 5) * MAP_COLUMNS + ((x + 160) >> 5)) != 0
}

/// The status display as the game's list has it, or None when sprites 0 to 3 are not it.
fn display(vdp: &Vdp) -> Option<[Sprite; HUD_SPRITES]> {
    let table = (i32::from(vdp.reg[5]) & 0x7e) << 9;
    let vram = &vdp.vram[..];
    let mut out = [Sprite::default(); HUD_SPRITES];
    for (i, sprite) in (0..).zip(&mut out) {
        let at = (table + i * 8) & 0xffff;
        if vram.u16(at + 4) & 0x7e0 != HUD_TILES {
            return None;
        }
        *sprite = Sprite {
            x: (vram.u16(at + 6) & 0x1ff) - 128,
            y: (vram.u16(at) & 0x1ff) - 128,
            size: vram.u8(at + 2),
            attr: vram.u16(at + 4),
            bank: false,
        };
    }
    Some(out)
}

/// The status display moved to the edges of a picture this big, each pair the same fraction of the picture from its
/// nearest edges as on the console's. None when a moved pair would still touch the console's picture, as the margins
/// alone draw moved sprites.
fn moved(mut all: [Sprite; HUD_SPRITES], width: i32, height: i32) -> Option<[Sprite; HUD_SPRITES]> {
    let (left, top) = ((width - SCREEN_W) >> 1, (height - SCREEN_H) >> 1);
    // Where an edge this far from the console's edge goes.
    let scaled = |gap: i32, from: i32, to: i32| (f64::from(gap * to) / f64::from(from) + 0.5).floor() as i32;
    for pair in all.chunks_mut(2) {
        let x0 = pair.iter().map(|s| s.x).min()?;
        let y0 = pair.iter().map(|s| s.y).min()?;
        let x1 = pair.iter().map(|s| s.x + s.width()).max()?;
        let y1 = pair.iter().map(|s| s.y + s.height()).max()?;
        let dx = if x0 + x1 < SCREEN_W {
            scaled(x0, SCREEN_W, width) - left - x0
        } else {
            width - scaled(SCREEN_W - x1, SCREEN_W, width) - left - x1
        };
        let dy = if y0 + y1 < SCREEN_H {
            scaled(y0, SCREEN_H, height) - top - y0
        } else {
            height - scaled(SCREEN_H - y1, SCREEN_H, height) - top - y1
        };
        if !(x1 + dx <= 0 || x0 + dx >= SCREEN_W || y1 + dy <= 0 || y0 + dy >= SCREEN_H) {
            return None;
        }
        for s in pair {
            (s.x, s.y) = (s.x + dx, s.y + dy);
        }
    }
    Some(all)
}

/// The sprites of all but the player's mech: aircraft in front of everything, then shots and flashes, then lower objects
/// before higher ones.
fn far_sprites(rom: &[u8], ram: &[u8], (left, top): (i32, i32), round: &mut Round) {
    let mut all = objects::all(ram);
    all.retain(|o| !o.player && !o.destroyed);
    let rank = |kind| match kind {
        Kind::Aircraft => 0,
        Kind::Shot => 1,
        _ => 2,
    };
    all.sort_by_key(|o| (rank(o.kind), -o.y));
    round.extras.clear();
    let mut pieces: Vec<Piece> = Vec::new();
    for o in &all {
        for &record in &o.records {
            objects::pieces(rom, ram, record, o.attr, &mut pieces);
        }
    }
    for p in pieces {
        if round.extras.len() == 80 {
            return;
        }
        // Tiles from the ROM go into the bank; a frame without its own names tiles that are in video memory.
        let tile = if p.vram {
            Some(p.tiles / 32)
        } else {
            let (from, to) = (p.tiles as usize, (p.tiles + p.count * 32) as usize);
            round.bank.place(p.tiles as u32 | (p.count as u32) << 24, || rom.get(from..to).map(<[u8]>::to_vec))
        };
        let Some(tile) = tile else { continue };
        round.extras.push(Sprite { x: p.x - left, y: p.y - top, size: p.size, attr: p.attr | tile, bank: !p.vram });
    }
}

#[derive(Default)]
pub struct Field {
    /// Short: the check of every cell never passed anything off as play, so this only covers a state loaded mid-mission.
    grow: Grow<8>,
    /// The plane's origin in the world, by 512 and 256, as last confirmed.
    origin: Option<(i32, i32)>,
    /// The far objects have been placed since the picture grew.
    placed: bool,
    /// The main loop is waiting for the next frame.
    waiting: bool,
}

impl Field {
    /// In a mission, with both planes showing the maps exactly. Tries the origin last confirmed, then the one the camera
    /// and scroll give, then its neighbours a cell away.
    fn in_play(&mut self, m: &Machine) -> bool {
        if !play_layout(m) {
            return false;
        }
        let Some(scroll) = shared_scroll(m.vdp) else { return false };
        let guess_x = (m.ram.u16(CAMERA_X) - (-scroll.0 & 511) + 4) & 511 & !7;
        let guess_y = (m.ram.u16(CAMERA_Y) - (scroll.1 & 255) + 4) & 255 & !7;
        let near = [0, -8, 8];
        let around = near.iter().flat_map(|&dy| near.map(move |dx| ((guess_x + dx) & 511, (guess_y + dy) & 255)));
        let found = self.origin.into_iter().chain(around).find(|&origin| fits(m, origin, scroll));
        self.origin = found.or(self.origin);
        found.is_some()
    }
}

impl Scene for Field {
    fn power_on(&mut self, _mem: &Mem, watches: &mut Watches) {
        WAIT_LOOPS.iter().flatten().for_each(|&at| watches.code(at));
    }

    fn reached(&mut self, cpu: &M68k, _board: &Board) {
        self.waiting = WAIT_LOOPS.iter().any(|w| w[0] == cpu.pc);
    }

    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let good = round.asked.beyond(SCREEN_W, SCREEN_H) && self.in_play(m);
        let on = self.grow.step(good, is_dark(m.vdp), || true);
        let (Some(mut scroll), Some(origin), true) = (shared_scroll(m.vdp), self.origin, on) else {
            round.extras.clear();
            self.placed = false;
            return None;
        };
        // The planes and the game's sprites change only on a frame that finds the main loop waiting: then the scroll is
        // the game's own and its sprites are the records as they are now. On a frame without a new picture the far
        // objects stay, as the game's own do, so that one crossing the console's edge keeps its place.
        if self.waiting {
            scroll = (-m.ram.u16(SCROLL_X) & 0x3ff, m.ram.u16(SCROLL_Y) & 0x3ff);
        }
        let (x, y) = screen_origin(origin, scroll, m.ram);
        if self.waiting || !self.placed {
            far_sprites(m.rom, m.ram, (x, y), round);
        }
        self.placed = true;
        round.layers = [Layer { x, y, scroll_x: scroll.0, scroll_y: scroll.1 }; 2];
        round.primary = 1;
        Some(round.asked.centred(SCREEN_W, SCREEN_H))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.sprites[..HUD_SPRITES].fill(Place::Game);
        let asked = round.asked;
        let Some(own) = display(m.vdp).filter(|_| asked.displays_at_edges) else { return true };
        // Margins too narrow for the pairs, and a zoom that cuts the picture: each stays where the console has it,
        // kept inside what the screen shows.
        let places = moved(own, asked.width, asked.height).or_else(|| (round.cut != (0, 0)).then_some(own));
        if let Some(places) = places {
            for (to, sprite) in round.sprites.iter_mut().zip(places) {
                *to = Place::Moved(sprite);
            }
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = layer_entry(m.rom, m.ram, layer, x, y);
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if !(0..MAP_COLUMNS * 4).contains(&x) || !(0..MAP_ROWS * 4).contains(&y) {
                *cell = BLACK;
            }
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            (self.placed, self.waiting) = (false, false);
        }
    }
}
