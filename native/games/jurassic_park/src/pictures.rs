// SPDX-License-Identifier: GPL-3.0-only
//! The game's own pictures for the pages, from the player's cartridge: the weapons as its status display shows them, the
//! things to pick up, and the dinosaurs.

use crate::memory::shift;
use crate::things::{pieces, Piece};
use mdpages::console::colour;
use mdpages::ui::Colour;
use shared::Bytes;

/// By weapon: 16 tiles; and by kind of supply: a sprite list. Both are lists of places.
const ICONS: i32 = 0xf093e;
const SUPPLIES: i32 = 0xf7090;
const EARLY: i32 = 0x46000;
/// Sprite lists of the dinosaurs, in the order of `level::DINOSAURS`, with where each part stands. The triceratops has its
/// head apart.
const DINOSAURS: [&[(i32, i32, i32)]; 7] = [
    &[(0x1a0c9a, 0, 0)],
    &[(0x1c4af0, 0, 0)],
    &[(0x1c925c, 0, 0)],
    &[(0x1ab264, 0, 0)],
    &[(0x1d75c6, 44, -14), (0x1d4b5a, 0, 0)],
    &[(0x37c86, 0, 0)],
    &[(0x1de9c4, 0, 0)],
];
const TREX: usize = 3;
/// Colours: the first line, the second, the third, and the second while the tyrannosaurus is there.
const LINES: [i32; 4] = [0x13d202, 0x1a7712, 0x4b6e6, 0x1c11f2];

#[derive(Default)]
pub struct Picture {
    pub w: usize,
    pub h: usize,
    /// A colour each, line * 16 + number; 0 lets through what is behind.
    px: Vec<u8>,
}

#[derive(Default)]
pub struct Pictures {
    colours: Vec<Colour>,
    /// By weapon from 1.
    pub weapons: Vec<Picture>,
    pub supplies: Vec<Picture>,
    pub dinosaurs: Vec<Picture>,
}

impl Pictures {
    pub fn pixel(&self, p: &Picture, x: usize, y: usize) -> Colour {
        match p.px[y * p.w + x] {
            0 => [0; 4],
            c => self.colours[c as usize],
        }
    }
}

/// Pieces and where each stands, the first in front. `second` is the line of colours that stands for the chip's second.
fn draw(rom: &[u8], list: &[(Piece, i32, i32)], second: i32) -> Picture {
    let mut dots = Vec::new();
    for (p, dx, dy) in list.iter().rev() {
        let (columns, rows) = p.cells();
        let (wide, high) = (columns * 8, rows * 8);
        let own = p.look >> 13 & 3;
        let line = if own == 1 { second } else { own };
        for y in 0..high {
            for x in 0..wide {
                let tx = if p.flips & 0x800 != 0 { wide - 1 - x } else { x };
                let ty = if p.flips & 0x1000 != 0 { high - 1 - y } else { y };
                let two = rom.u8(p.from + (tx >> 3) * high * 4 + ty * 4 + ((tx & 7) >> 1));
                let dot = if tx & 1 != 0 { two & 15 } else { two >> 4 };
                if dot != 0 {
                    dots.push((p.dx + dx + x, p.dy + dy + y, (line * 16 + dot) as u8));
                }
            }
        }
    }
    if dots.is_empty() {
        return Picture::default();
    }
    let [x0, y0] = [dots.iter().map(|d| d.0).min().unwrap(), dots.iter().map(|d| d.1).min().unwrap()];
    let w = (dots.iter().map(|d| d.0).max().unwrap() - x0 + 1) as usize;
    let h = (dots.iter().map(|d| d.1).max().unwrap() - y0 + 1) as usize;
    let mut px = vec![0; w * h];
    for (x, y, c) in dots {
        px[(y - y0) as usize * w + (x - x0) as usize] = c;
    }
    Picture { w, h, px }
}

/// None for a cartridge whose code is not known.
pub fn pictures(rom: &[u8]) -> Option<Pictures> {
    let by = shift(rom)?;
    let at = |place: i32| if place < EARLY { place } else { place + by };
    let sprite = |parts: &[(i32, i32, i32)], second: i32| {
        let all = |&(list, dx, dy)| pieces(rom, list).into_iter().flatten().map(move |p| (p, dx, dy));
        draw(rom, &parts.iter().flat_map(all).collect::<Vec<_>>(), second)
    };
    let icon = |from: i32| draw(rom, &[(Piece { from, dx: 0, dy: 0, look: 0, flips: 0, size: 15 }, 0, 0)], 1);
    Some(Pictures {
        colours: LINES.iter().flat_map(|&line| (0..16).map(move |i| colour(rom.u16(at(line) + i * 2) as u16))).collect(),
        weapons: (0..7).map(|i| icon(rom.address(at(ICONS) + 4 + i * 4))).collect(),
        supplies: (0..10).map(|i| sprite(&[(rom.address(at(SUPPLIES) + i * 4), 0, 0)], 1)).collect(),
        dinosaurs: DINOSAURS
            .iter()
            .enumerate()
            .map(|(i, parts)| {
                let parts: Vec<_> = parts.iter().map(|&(list, dx, dy)| (at(list), dx, dy)).collect();
                sprite(&parts, if i == TREX { 3 } else { 1 })
            })
            .collect(),
    })
}
