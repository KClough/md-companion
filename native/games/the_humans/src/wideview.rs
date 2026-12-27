// SPDX-License-Identifier: GPL-3.0-only
//! A level is 512 x 320 pixels and the game draws all of it into its two screen maps before it begins, so the picture's
//! sides are the game's own ground, from its own memory of it. Its sprites have places there too, but the walking dinosaurs
//! past the right edge, which it leaves out. The far view is 416 pixels wide and scrolls half as fast; where a picture wants
//! more it goes on as its reflection.

use crate::level::*;
use crate::pages::art::beast;
use shared::Bytes;
use std::sync::atomic::{AtomicU32, Ordering::Relaxed};
use widescreen::{Layer, Machine, Margins, Panel, Round, Scene, Spot, Sprite, To, BLACK};

const NEAR: i32 = 0xc000;
const FAR: i32 = 0xe000;
const FAR_CELLS: i32 = 52;
/// Its last cell ends in a black line in one world: seen only where the console itself shows it.
const FAR_WHOLE: i32 = 51;
/// Where video memory keeps the two scroll values across.
const SCROLL: i32 = 0x9000;
/// The window's place: from here down the console shows the game's bar, and only while a level is up.
const BAR_FROM: u8 = 0x97;
const BAR: i32 = 224 - VIEW_H;
/// A walking dinosaur further right than this has no sprite of the game's.
const BEAST_LEFT_OUT: i32 = 332;

/// The part of the level the picture shows: columns left of the console's picture, and the width in all, as two halves of
/// one number. The page's frame needs it, and only the picture knows.
static SHOWN: AtomicU32 = AtomicU32::new(VIEW_W as u32);

pub fn shown_part() -> [i32; 2] {
    let both = SHOWN.load(Relaxed);
    [(both >> 16) as i32, (both & 0xffff) as i32]
}

#[derive(Default)]
pub struct Level {
    wide: bool,
    /// Where the far view stands, in pixels.
    far: i32,
}

/// A level is up, and the chip shows it as every level is shown.
fn shown(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    in_level(m.ram) && reg[18] == BAR_FROM && reg[2] == 0x30 && reg[4] == 7 && reg[16] == 0x11 && reg[11] & 7 == 0
}

/// The walking dinosaurs that the game leaves out, as two sprites of 32 x 24 side by side.
fn beasts(m: &Machine, round: &mut Round, [left, top]: [i32; 2]) {
    for one in walkers(m.ram).filter(|one| one.x + 16 - left >= BEAST_LEFT_OUT) {
        let Some((tiles, word)) = beast(m.rom, one.n) else { continue };
        let Some(first) = round.bank.place(1 + one.n as u32, || Some(tiles.to_vec())) else { continue };
        for half in 0..2 {
            // The other way round for one that looks back.
            let x = one.x - left + if word & 0x800 != 0 { 1 - half } else { half } * 32;
            let attr = word | (first + half * 12);
            round.extras.push(Sprite { x, y: one.y - top, size: 0x0e, attr, bank: true });
        }
    }
}

impl Scene for Level {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        // The size changes only while the screen is black, or when a loaded state begins in a level.
        self.wide = shown(m) || self.wide && m.vdp.cram.iter().any(|&c| c != 0);
        let extra = if self.wide && round.asked.beyond(VIEW_W, 224) { (round.asked.width - VIEW_W).max(0) } else { 0 };
        // The sides follow the camera, which goes from one end of the level to the other: the picture never looks past an end.
        let room = LEVEL_W - VIEW_W;
        let inside = extra.min(room);
        let x = view(m.ram)[0].min(room);
        let left = ((extra - inside) >> 1) + (2 * x * inside + room) / (2 * room);
        SHOWN.store((left as u32) << 16 | (VIEW_W + extra) as u32, Relaxed);
        (extra > 0).then_some(Margins { left, right: extra - left, top: 0, bottom: 0 })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if !shown(m) {
            return false;
        }
        let at: [[i32; 2]; 2] = std::array::from_fn(|i| {
            [m.vdp.vram[..].s16(SCROLL + i as i32 * 2), i32::from(m.vdp.vsram[i] as i16)]
        });
        round.layers = at.map(|[h, v]| Layer { x: -h, y: v, scroll_x: h & 0x3ff, scroll_y: v & 0x3ff });
        self.far = -at[1][0];
        round.extras.clear();
        beasts(m, round, [-at[0][0], at[0][1]]);
        // The game's bar stays in the middle of the picture, whatever part of the level the console's own picture is.
        round.panel = Some(Panel { lines: BAR, bottom: true, to: To::Centred });
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let vram = &m.vdp.vram[..];
        let cell = |table: i32, x: i32| vram.u16(table + (y & 63) * 128 + (x & 63) * 2);
        let end = if self.far + VIEW_W > FAR_WHOLE * 8 { FAR_CELLS } else { FAR_WHOLE };
        for (x, entry) in (x..).zip(row) {
            *entry = match layer {
                0 => cell(NEAR, x),
                _ if (0..end).contains(&x) => cell(FAR, x),
                _ => cell(FAR, if x < 0 { -1 - x } else { 2 * FAR_WHOLE - 1 - x }) ^ 0x800,
            };
        }
    }

    /// Black past the level's sides.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, _y: i32, row: &mut [u8]) {
        for (_, cover) in (x..).zip(row).filter(|(x, _)| !(0..LEVEL_W / 8).contains(x)) {
            *cover = BLACK;
        }
    }

    /// The bar is in the middle of the picture, the game has it at the console's left edge.
    fn spot(&self, round: &Round, x: i32, y: i32) -> Spot {
        let moved = round.margins.left - (round.margins.left + round.margins.right) / 2;
        let display = round.panel.is_some() && y >= VIEW_H;
        Spot { x: if display { x + moved } else { x }, y, display }
    }
}
