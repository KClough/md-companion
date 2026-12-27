// SPDX-License-Identifier: GPL-3.0-only
//! Phantasy Star III's widescreen: where the game keeps its map, measured in the running game on two maps.
//!
//! The width and height in blocks are at $FFD208 and $FFD20E. The words at $FFD200 (the camera's x from 0 down, for plane A
//! and then B) and $FFD204 (its y) are what the vertical interrupt sends to the chip. A block is a word and then its 16
//! cells. A menu replaces the whole picture.

use crate::ram::{in_world, SCENE, SCREEN, SCREEN_MAP};
use crate::sprites::ObjectSprites;
use shared::blockmap::{Layout, Rules};
use shared::Bytes;
use widescreen::Sprite;

/// Not 0 when plane B's layout has half the resolution (public disassembly brecert/ps3disasm; not seen): such a map keeps
/// the console's size.
const HALF: i32 = 0xd222;

pub const LAYOUT: Layout = Layout {
    on_map: |ram| ram.u16(SCREEN) == SCREEN_MAP && ram.u16(HALF) == 0,
    map: |ram| ram.u16(SCENE),
    world_map: |ram| in_world(ram.u16(SCENE)),
    size: |ram| [ram.u16(0xd208), ram.u16(0xd20e)],
    cameras: |ram| [[-ram.u16(0xd200) & 0xffff, ram.u16(0xd204)], [-ram.u16(0xd202) & 0xffff, ram.u16(0xd206)]],
    layouts: [0x2000, 0x3200],
    layout_bytes: 0x1200,
    blocks: 0x4400,
    block_bytes: 256 * 34,
    stride: 34,
    entries: 2,
};

#[derive(Default)]
pub struct Field(ObjectSprites);

impl Rules for Field {
    const LAYOUT: Layout = LAYOUT;
    const REMEMBERS: bool = true;

    fn left_out(&mut self, rom: &[u8], ram: &[u8], _camera: [i32; 2], extras: &mut Vec<Sprite>) {
        self.0.take(rom, ram, extras);
    }
}
