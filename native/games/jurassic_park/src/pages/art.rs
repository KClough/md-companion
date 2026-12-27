// SPDX-License-Identifier: GPL-3.0-only
//! What the Map page's picture is made with. Two things differ from the console's picture. The jungle and the power station
//! load some tiles only while a part of the level is on the screen, over others: the whole level needs them all. And the
//! far layer moves at a speed of its own, so it cannot be in a map: one colour from it stands behind the ground instead.

use crate::level::Layer;
use crate::memory::*;
use mdpages::artmap::{brightness, Facts};
use mdpages::console::colour;
use mdpages::Console;
use shared::Bytes;

/// Sets of 200 tiles: where each is in the cartridge, then its place in video memory (the game's routine at $50BE).
const SETS: i32 = 0x46030;
const SET_TILES: i32 = 200;
/// The wrecked car over the jungle's first steps has a set of its own, in the place of the rest of the jungle's.
const CAR_LEVEL: i32 = 0;
const CAR_SET: i32 = 8;
const CAR_CELLS: (i32, i32) = (20, 24);

#[derive(Default)]
pub struct Art {
    near: Layer,
    tiles: Vec<u8>,
    /// The colour that stands for the far layer.
    behind: u16,
    /// The car's first tile as the map names it.
    car: Option<i32>,
}

/// The colour nearest to the far layer's average where the console shows it now.
fn far_colour(c: &Console) -> u16 {
    let far = Layer::read(c.ram, 1);
    if far.width == 0 {
        return c.vdp.cram[0];
    }
    let (mut sum, mut dots) = ([0u64; 3], 0);
    for y in 0..28 {
        for x in 0..40 {
            let word = far.entry(c.ram, (far.x >> 3) + x, (far.y >> 3) + y);
            let line = (word >> 13 & 3) * 16;
            let at = (word & 0x7ff) as usize * 32;
            for &two in &c.vdp.vram[at..at + 32] {
                for dot in [two >> 4, two & 15] {
                    let rgb = colour(c.vdp.cram[if dot != 0 { line as usize + dot as usize } else { 0 }]);
                    sum.iter_mut().zip(rgb).for_each(|(s, v)| *s += u64::from(v));
                    dots += 1;
                }
            }
        }
    }
    let away = |&word: &u16| {
        let rgb = colour(word);
        (0..3).map(|i| (sum[i] as f64 / dots as f64 - f64::from(rgb[i])).powi(2)).sum::<f64>()
    };
    *c.vdp.cram.iter().min_by(|a, b| away(a).total_cmp(&away(b))).expect("64 colours")
}

impl Facts for Art {
    fn key(&mut self, c: &Console) -> String {
        format!("level {}", c.ram.u8(LEVEL))
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        let near = Layer::read(c.ram, 0);
        (in_level(c.ram) && near.width > 0).then(|| [near.width as usize * 8, near.height as usize * 8])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        shift(c.rom).is_some() && in_level(c.ram) && c.vdp.reg[1] & 0x40 != 0
    }

    fn prepare(&mut self, c: &Console) -> bool {
        let Some(by) = shift(c.rom) else { return false };
        let level = c.ram.u8(LEVEL);
        let entry = |set: i32| SETS + by + set * 6;
        self.near = Layer::read(c.ram, 0);
        self.tiles = c.vdp.vram.to_vec();
        let load = |tiles: &mut [u8], set: i32, to: usize| {
            let from = c.rom.address(entry(set)) as usize;
            if let (Some(out), Some(from)) = (tiles.get_mut(to..to + SET_TILES as usize * 32), c.rom.get(from..)) {
                out.copy_from_slice(&from[..out.len()]);
            }
        };
        // The sets that belong to the level.
        let wanted: &[i32] = match level {
            0 => &[7],
            1 => &[0, 1, 2],
            3 => &[2],
            _ => &[],
        };
        for &set in wanted {
            let to = c.rom.u16(entry(set) + 4) as usize;
            load(&mut self.tiles, set, to);
        }
        // The planes' own part of video memory holds no tiles.
        self.car = (level == CAR_LEVEL).then(|| c.rom.u16(entry(CAR_SET) + 4) >> 5);
        if self.car.is_some() {
            load(&mut self.tiles, CAR_SET, 0);
        }
        self.behind = far_colour(c);
        true
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        let word = self.near.entry(c.ram, x, y);
        let car = self.car.filter(|_| x < CAR_CELLS.0 && y < CAR_CELLS.1);
        let moved = car.map(|first| (word & 0x7ff) - first).filter(|tile| (0..SET_TILES).contains(tile));
        moved.map_or(word, |tile| word & 0xf800 | tile) as u16
    }

    fn tiles<'a>(&'a self, _c: &Console<'a>) -> &'a [u8] {
        &self.tiles
    }

    fn layout(&mut self, c: &Console) -> Option<u32> {
        Some(c.ram.u32(RECORD))
    }

    fn behind_all(&self) -> Option<u16> {
        Some(self.behind)
    }

    /// Lava and water go round in the last two palettes; the first two fade in with them.
    fn colours(&self, c: &Console) -> u32 {
        brightness(&c.vdp.cram[..32])
    }
}
