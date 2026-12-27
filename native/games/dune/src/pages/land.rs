// SPDX-License-Identifier: GPL-3.0-only
//! The two pictures of the Map page: the battlefield in the game's own art, with every unit painted on it, and the simple
//! one of coloured squares.

use crate::artmap::{area_key, battlefield_in_play};
use crate::panels::*;
use crate::sprites::{UnitsPicture, CLEAR};
use crate::wideview::cell_row;
use mdpages::artmap::{Facts, Pace};
use mdpages::console::colour;
use mdpages::map::UNSEEN;
use mdpages::ui::{Colour, Land};
use mdpages::Console;
use std::sync::Arc;
use widescreen::Machine;

pub const PACE: Pace = Pace { rows: 32, settle: 12, calm: 12 };

/// Cells of 8 pixels along a square's side.
const CELLS: i32 = SQUARE_PIXELS / 8;
/// Frames from one look at the squares to the next: with the calm frames and the reading a change shows within a second.
const KEY_EVERY: u32 = 40;

/// The mission's part of the grid. Its key holds a sum of the squares' pictures, as ground and shroud change in play.
#[derive(Default)]
pub struct Battlefield {
    key: String,
    age: u32,
    bounds: Option<Bounds>,
}

fn machine<'a>(c: &Console<'a>) -> Machine<'a> {
    Machine { rom: c.rom, ram: c.ram, vdp: c.vdp }
}

impl Facts for Battlefield {
    fn key(&mut self, c: &Console) -> String {
        self.age += 1;
        if self.age >= KEY_EVERY || self.key.is_empty() {
            self.age = 0;
            self.bounds = mission_bounds(c.ram);
            self.key = area_key(c.ram).unwrap_or_default();
        }
        self.key.clone()
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        self.bounds.map(|b| [b.width, b.height].map(|side| (side * SQUARE_PIXELS) as usize))
    }

    fn in_play(&mut self, c: &Console) -> bool {
        battlefield_in_play(&machine(c))
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        let Some(b) = self.bounds else { return 0 };
        let mut one = [0];
        cell_row(c.rom, c.ram, layer, x + b.left * CELLS, y + b.top * CELLS, &mut one);
        one[0] as u16
    }
}

/// The ground with the units on it, each as the game draws it.
pub fn with_units(ground: &Land, units: &UnitsPicture) -> Option<Land> {
    let dots = units.places.iter().flat_map(|&(left, top, image)| {
        let image = &units.images[image];
        let seen = (0..).zip(&image.pixels).filter(|(_, &n)| i32::from(n) != CLEAR);
        seen.map(move |(i, &n)| (left + i % image.width, top + i / image.width, colour(units.cram[usize::from(n)])))
    });
    ground.painted(dots)
}

/// Pixels of the battlefield to one pixel of the simple map.
pub const SIMPLE: i32 = SQUARE_PIXELS / 8;

/// Nothing, sand, rock, dunes, mountain, spice, thick spice, built.
const GROUNDS: [Colour; 8] = [
    [0x0b, 0x0d, 0x12, 255],
    [0xc9, 0xa4, 0x6a, 255],
    [0x6b, 0x4a, 0x2a, 255],
    [0xe0, 0xc4, 0x8c, 255],
    [0x4a, 0x40, 0x38, 255],
    [0xe0, 0x7a, 0x2a, 255],
    [0xb8, 0x48, 0x1a, 255],
    [0x8f, 0x96, 0xa3, 255],
];
const SHROUD: Colour = [0x15, 0x17, 0x1d, 255];
/// Share of its colour that is left to ground never uncovered.
const DIM: f32 = 0.45;

/// A tile of one colour for each square. With `all` the ground under the shroud can be made out.
pub fn simple(map: &DuneMapView, all: bool) -> Option<Arc<Land>> {
    let dim = |c: Colour| std::array::from_fn(|i| (f32::from(c[i]) * DIM + f32::from(UNSEEN[i]) * (1.0 - DIM)).round() as u8);
    let hidden = GROUNDS.map(|c| dim(if all { c } else { SHROUD }));
    let tiles = GROUNDS.iter().chain(&hidden).flat_map(|&c| [c; 64]).collect();
    let square = |(kind, seen): (u8, u8)| u16::from(kind - b'0') + if seen == b'1' { 0 } else { GROUNDS.len() as u16 };
    let grid = map.squares.bytes().zip(map.seen.bytes()).map(square).collect();
    Land::new(map.width as usize, grid, tiles).map(Arc::new)
}
