// SPDX-License-Identifier: GPL-3.0-only
//! What the maps in the game's own tiles are made from.

use super::ram::{self, MAP};
use crate::wideview::map::GameMap;
use mdpages::artmap::{Facts, Pace};
use mdpages::{Bytes, Console};
use shared::fnv;

/// The field is large, and the player walks on soon after a door.
pub const PACE: Pace = Pace { rows: 64, settle: 12, calm: 6 };

/// So many cells of the picture may differ from the map, as people and doors do.
const DIFFER: usize = 24;

pub struct Land(Box<GameMap>);

impl Default for Land {
    fn default() -> Land {
        Land(Box::new(GameMap::new()))
    }
}

impl Land {
    /// Whether plane B shows this map: a window or a story scene may have something else there.
    fn agrees(&self, c: &Console) -> bool {
        let reg = &c.vdp.reg;
        if reg[11] & 7 != 0 {
            return false;
        }
        let [width, height] = [if reg[12] & 1 != 0 { 320 } else { 256 }, if reg[1] & 8 != 0 { 240 } else { 224 }];
        let side = |bits: u8| [32, 64, 32, 128][usize::from(bits & 3)];
        let (plane_w, plane_h) = (side(reg[16]), side(reg[16] >> 4));
        let table = usize::from(reg[4] & 7) << 13;
        let word = |at: usize| i32::from(u16::from_be_bytes([c.vdp.vram[at & 0xffff], c.vdp.vram[(at + 1) & 0xffff]]));
        let across = word((usize::from(reg[13] & 0x3f) << 10) + 2) & 0x3ff;
        let down = i32::from(c.vdp.vsram[1] & 0x3ff);
        let l = &self.0.layers[1];
        let (left, top) = (l.camera_x, l.camera_y);
        let mut differ = 0;
        for y in (top + 7) >> 3..(top + height) >> 3 {
            for x in (left + 7) >> 3..(left + width) >> 3 {
                let row = ((y * 8 - top + down) & (plane_h * 8 - 1)) >> 3;
                let column = ((x * 8 - left - across) & (plane_w * 8 - 1)) >> 3;
                let entry = word(table + ((row * plane_w + column) * 2) as usize);
                differ += usize::from(entry != i32::from(self.0.cell(1, x, y)));
            }
        }
        differ <= DIFFER
    }
}

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        if let Ok(ram) = c.ram.try_into() {
            self.0.take(c.rom, ram);
        }
        if !self.0.valid {
            return String::new();
        }
        let [a, b] = &self.0.layers;
        let base = |b: Option<usize>| b.map_or("-1".into(), |b| b.to_string());
        format!("ps4:{}:{}x{}:{}:{}", c.ram.u16(MAP), a.columns, a.rows, base(a.base()), base(b.base()))
    }

    fn size(&mut self, _: &Console) -> Option<[usize; 2]> {
        let l = &self.0.layers[0];
        self.0.valid.then_some([l.columns * 32, l.rows * 32])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        self.0.valid && ram::mode(c.ram) == ram::MODE_MAP && ram::routine(c.ram) == ram::WALKING && c.ram.u8(ram::WINDOWS) == 0
    }

    fn prepare(&mut self, c: &Console) -> bool {
        self.agrees(c)
    }

    fn layout(&mut self, _: &Console) -> Option<u32> {
        let mut bytes = Vec::new();
        for l in &self.0.layers {
            bytes.extend([l.columns as u8, l.rows as u8]);
            match l.base() {
                Some(base) => bytes.extend(base.to_le_bytes()),
                None => bytes.extend(l.held()),
            }
        }
        Some(fnv(bytes))
    }

    fn cell(&self, _: &Console, layer: usize, x: i32, y: i32) -> u16 {
        self.0.cell(layer, x, y)
    }
}
