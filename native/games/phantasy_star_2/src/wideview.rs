// SPDX-License-Identifier: GPL-3.0-only
//! Phantasy Star II's widescreen: where the game keeps its map, measured in a town and on the open field.
//!
//! The width and height in pixels are at $FFF722 and $FFF720, the camera at $FFF71E and $FFF71C for plane A and at $FFF71A
//! and $FFF718 for plane B. Boxes and menus are drawn into plane A only.

use crate::ram::{on_map, MAP, MAP_HEIGHT, MAP_WIDTH};
use crate::sprites::ObjectSprites;
use shared::blockmap::{Layout, Rules};
use shared::Bytes;
use widescreen::Sprite;

pub const LAYOUT: Layout = Layout {
    on_map,
    map: |ram| ram.u16(MAP),
    // Map 0 is the open field of Motavia.
    world_map: |ram| ram.u16(MAP) == 0,
    size: |ram| [ram.u16(MAP_WIDTH) >> 5, ram.u16(MAP_HEIGHT) >> 5],
    cameras: |ram| [[ram.u16(0xf71e), ram.u16(0xf71c)], [ram.u16(0xf71a), ram.u16(0xf718)]],
    layouts: [0xa800, 0x9000],
    layout_bytes: 0x1800,
    blocks: 0x6800,
    block_bytes: 0x2000,
    stride: 32,
    entries: 0,
};

#[derive(Default)]
pub struct Field(ObjectSprites);

impl Rules for Field {
    const LAYOUT: Layout = LAYOUT;

    fn left_out(&mut self, rom: &[u8], ram: &[u8], camera: [i32; 2], extras: &mut Vec<Sprite>) {
        self.0.take(rom, ram, camera, extras);
    }
}
