// SPDX-License-Identifier: GPL-3.0-only
//! A copy of what the game holds when a map has finished loading, from which the pages draw its picture: the layout and the
//! blocks from work RAM, the tiles and colours from video memory. It is taken on the first frame the map can be walked on,
//! because the scene of an attack uses the same memory. It is kept beside the playthrough's log, in the form of earlier
//! versions: layout 8,192 bytes ($FF0000), blocks 18,432 ($FF2000), video memory 65,536, colours 128.
//!
//! Over the map's layer lies the roof layer, elsewhere in the same layout. The game takes a roof off by emptying its squares
//! there, so a copy taken after the layout changed shows the roofs as the console does.

use crate::ram::{self, BLOCK_PIXELS, MAP_BLOCKS};
use mdengine::vdp::Vdp;
use mdpages::console::{colour, tile};
use mdpages::ui::{Colour, Land};
use shared::Bytes;
use std::collections::HashMap;

pub const LAYOUT_BYTES: usize = 8192;
pub const BLOCK_BYTES: usize = 18432;
const VRAM: usize = LAYOUT_BYTES + BLOCK_BYTES;
const CRAM: usize = VRAM + 0x10000;
pub const COPY_BYTES: usize = CRAM + 128;

/// Which plane holds the map: 0 is A (B then shows a background), 1 is B (A then shows the roofs).
pub fn map_plane(ram: &[u8]) -> usize {
    (ram.u8(ram::MAP_PLANE) == 0) as usize
}

/// The top-left corner of what a plane shows, in pixels of the map.
pub fn view_pixels(ram: &[u8], plane: usize) -> (i32, i32) {
    let at = if plane == 0 { ram::VIEW_A } else { ram::VIEW_B };
    (ram.u16(at) / ram::UNITS_PER_PIXEL, ram.u16(at + 2) / ram::UNITS_PER_PIXEL)
}

pub fn copy_map(ram: &[u8], vdp: &Vdp) -> Vec<u8> {
    let mut copy = Vec::with_capacity(COPY_BYTES);
    copy.extend_from_slice(&ram[..LAYOUT_BYTES]);
    copy.extend_from_slice(&ram[ram::BLOCKS as usize..][..BLOCK_BYTES]);
    copy.extend_from_slice(&vdp.vram[..]);
    copy.extend(vdp.cram.iter().flat_map(|c| c.to_be_bytes()));
    copy
}

/// Where the roof layer lies: square (x + dx, y + dy) of the layout is the roof over square (x, y).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Roof {
    pub dx: i32,
    pub dy: i32,
}
say::fields!(Roof { dx, dy });

impl Roof {
    /// None when the map has no roofs, or the planes are not whole squares apart.
    pub fn of(ram: &[u8]) -> Option<Roof> {
        if map_plane(ram) == 0 {
            return None;
        }
        let ((ax, ay), (bx, by)) = (view_pixels(ram, 0), view_pixels(ram, 1));
        let (x, y) = (ax - bx, ay - by);
        let whole = x % BLOCK_PIXELS == 0 && y % BLOCK_PIXELS == 0 && (x, y) != (0, 0);
        whole.then_some(Roof { dx: x / BLOCK_PIXELS, dy: y / BLOCK_PIXELS })
    }

    /// As the log has it: "0,32".
    pub fn read(text: &str) -> Option<Roof> {
        let (dx, dy) = text.split_once(',')?;
        Some(Roof { dx: dx.parse().ok()?, dy: dy.parse().ok()? })
    }

    pub fn write(roof: Option<Roof>) -> String {
        roof.map_or(String::new(), |r| format!("{},{}", r.dx, r.dy))
    }
}

/// The parts of a copy needed to draw it.
pub struct Drawing {
    layout: Vec<u8>,
    vram: Vec<u8>,
    colours: [Colour; 64],
    back: Colour,
    roof: Option<Roof>,
}

impl Drawing {
    /// None for a copy of another size. `backdrop` is the colour number shown where nothing is.
    pub fn new(copy: &[u8], backdrop: i32, roof: Option<Roof>) -> Option<Drawing> {
        if copy.len() != COPY_BYTES {
            return None;
        }
        let colours = std::array::from_fn(|i| colour(copy.u16((CRAM + i * 2) as i32) as u16));
        let back = colours[backdrop as usize & 63];
        Some(Drawing { layout: copy[..VRAM].into(), vram: copy[VRAM..CRAM].into(), colours, back, roof })
    }

    fn block(&self, x: i32, y: i32) -> Option<i32> {
        let inside = (0..MAP_BLOCKS).contains(&x) && (0..MAP_BLOCKS).contains(&y);
        inside.then(|| self.layout.u16((y * MAP_BLOCKS + x) * 2) & 0x3ff)
    }

    /// The first `wide` by `high` squares.
    pub fn land(&self, wide: i32, high: i32) -> Option<Land> {
        // Cells that look alike: the map's entry with the roof's over it.
        let mut known: HashMap<(i32, i32), u16> = HashMap::new();
        let (mut grid, mut tiles) = (Vec::with_capacity((wide * high * 9) as usize), Vec::new());
        for (x, y) in (0..high * 3).flat_map(|y| (0..wide * 3).map(move |x| (x, y))) {
            let entry = |block: i32| self.layout.u16(LAYOUT_BYTES as i32 + block * 18 + (y % 3 * 3 + x % 3) * 2);
            let under = self.block(x / 3, y / 3).map_or(0, entry);
            let over = self.roof.and_then(|r| self.block(x / 3 + r.dx, y / 3 + r.dy)).map_or(0, entry);
            let next = u16::try_from(known.len()).ok()?;
            grid.push(*known.entry((under, over)).or_insert_with(|| {
                tiles.extend(self.cell(under as u16, over as u16));
                next
            }));
        }
        Land::new(wide as usize * 3, grid, tiles)
    }

    fn cell(&self, under: u16, over: u16) -> [Colour; 64] {
        let mut dots = [self.back; 64];
        for entry in [under, over] {
            let palette = usize::from(entry >> 13 & 3) * 16;
            for (to, dot) in dots.iter_mut().zip(tile(&self.vram, entry)).filter(|(_, dot)| *dot != 0) {
                *to = self.colours[palette + dot as usize];
            }
        }
        dots
    }
}
