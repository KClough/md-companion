// SPDX-License-Identifier: GPL-3.0-only
//! The region map the game shows behind the command screen and the city choices, for the Region page.
//!
//! Which region is on show comes from the city markers: sprites placed at each city's spot, so the region whose spots
//! carry the most sprites is the one drawn. The map is the top 18 rows of cells, planes A and B.

use crate::panels::{cities_of, region_of, REGIONS};
use mdengine::vdp::Vdp;
use mdpages::artmap::compose;
use mdpages::console::colour;
use mdpages::ui::Land;
use shared::Bytes;

pub const MAP_W: usize = 256;
pub const MAP_H: usize = 144;
const COLUMNS: usize = MAP_W / 8;
/// Fewest city markers on their spots before a region counts as on show.
const LEAST_MARKERS: usize = 4;

/// The region on show.
pub fn on_show(vdp: &Vdp, points: &[Vec<i32>]) -> Option<usize> {
    let vram = &vdp.vram[..];
    let mut votes = [0; REGIONS.len()];
    let table = (i32::from(vdp.reg[5]) & 0x7f) << 9;
    let mut i = 0;
    for _ in 0..80 {
        let at = (table + i * 8) & 0xffff;
        let spot = [(vram.u16(at + 6) & 0x1ff) - 128, (vram.u16(at) & 0x3ff) - 128];
        for (city, _) in points.iter().enumerate().filter(|p| p.1[..] == spot) {
            votes[region_of(city as i32)] += 1;
        }
        i = vram.u8(at + 3) & 0x7f;
        if i == 0 {
            break;
        }
    }
    let best = (0..votes.len()).rev().max_by_key(|&r| votes[r])?;
    // A spot two regions share votes for both, so the region needs most of its own cities.
    (votes[best] >= LEAST_MARKERS && votes[best] * 2 >= cities_of(best).count()).then_some(best)
}

/// The map's picture as video memory holds it, and a number that differs when the picture does.
pub fn picture(vdp: &Vdp) -> Option<(u64, Land)> {
    let width = [32, 64, 32, 128][usize::from(vdp.reg[16] & 3)];
    let planes = [(i32::from(vdp.reg[2]) & 0x38) << 10, (i32::from(vdp.reg[4]) & 7) << 13];
    let vram = &vdp.vram[..];
    let mut tiles = Vec::with_capacity(MAP_W * MAP_H);
    for cell in 0..COLUMNS * MAP_H / 8 {
        let at = ((cell / COLUMNS * width + cell % COLUMNS) * 2) as i32;
        let [a, b] = planes.map(|plane| vram.u16((plane + at) & 0xffff) as u16);
        let dots = compose(vram, a, b, vdp.reg[7] & 0x3f, false);
        tiles.extend(dots.map(|dot| colour(vdp.cram[usize::from(dot & 63)])));
    }
    let number = shared::fnv(tiles.iter().flatten().copied());
    let grid = (0..(COLUMNS * MAP_H / 8) as u16).collect();
    Some((number.into(), Land::new(COLUMNS, grid, tiles)?))
}

/// A dark map, for a region the game has not shown.
pub fn blank() -> Option<Land> {
    Land::new(COLUMNS, vec![0; COLUMNS * MAP_H / 8], vec![[0x0b, 0x16, 0x26, 255]; 64])
}
