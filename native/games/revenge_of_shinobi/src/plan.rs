// SPDX-License-Identifier: GPL-3.0-only
//! A stage's two layers as the game keeps them in work RAM: a plan of 16 x 16 pixel blocks for each plane, and one
//! dictionary of blocks, four of the chip's entries each. The routine that draws ahead of the camera ($C73E) reads the same
//! words, so what comes next into the picture is known before it does.

use shared::Bytes;

/// The record of each plane's layer.
const LAYERS: [i32; 2] = [0xe080, 0xe0c0];
const BLOCKS: i32 = 0xd800;

#[derive(Clone, Copy, Default)]
pub struct Layer {
    /// The plan's size in cells of 8 pixels; 0 while there is none.
    pub width: i32,
    pub height: i32,
    /// The camera's place in this layer.
    pub camera_x: i32,
    pub camera_y: i32,
    plan: i32,
}

impl Layer {
    pub fn read(ram: &[u8], plane: usize) -> Layer {
        let at = LAYERS[plane];
        let (width, height) = (ram.u16(at + 4) * 2, ram.u16(at + 0x24) * 2);
        let good = ram.u16(at) == 0x00ff && width <= 1024 && height <= 512;
        Layer {
            width: if good { width } else { 0 },
            height: if good { height } else { 0 },
            camera_x: ram.s16(at + 0x10),
            camera_y: ram.s16(at + 0x30),
            plan: ram.u16(at + 2),
        }
    }

    /// The chip's entry for a cell. The plan goes round at its ends, as the game's own reader does.
    pub fn entry(&self, ram: &[u8], x: i32, y: i32) -> i32 {
        if self.width == 0 || self.height == 0 {
            return 0;
        }
        let (x, y) = (x.rem_euclid(self.width), y.rem_euclid(self.height));
        let block = ram.u16((self.plan + (y >> 1) * self.width + (x >> 1) * 2) & 0xffff);
        ram.u16((BLOCKS + block * 8 + (y & 1) * 4 + (x & 1) * 2) & 0xffff)
    }
}
