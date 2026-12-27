// SPDX-License-Identifier: GPL-3.0-only
//! The sprites of map objects that the game leaves out because they lie outside the console's picture.
//!
//! In an object's record (`ram::OBJECTS`): +$04 the address of its frame table, +$08 a word added to the tile word of every
//! piece, +$24 the frame's number. The table begins with a word for each frame, the frame's offset from the table's start.
//! A frame is a count and then five bytes for each piece: y offset, size, tile word, x offset. The game puts the pieces
//! that touch the picture into its buffer at $FFF800, which the vertical interrupt sends to the video chip.
//!
//! While walking in a town every sprite of the buffer, but for one parked marker, was a piece found by this rule, and the
//! buffer lacked none inside the picture. When the buffer holds a sprite that the rule does not give, nothing is added.

use crate::ram::{OBJECTS, OBJECT_BYTES, X, Y};
use shared::Bytes;
use widescreen::Sprite;

const BUFFER: i32 = 0xf800;
const MOST: usize = 128;

/// A sprite of the buffer: its Y and X as the chip counts, its size and tile word, and whether the rule gives it.
type Held = ([i32; 4], bool);

#[derive(Default)]
pub struct ObjectSprites {
    held: Vec<Held>,
}

impl ObjectSprites {
    /// Lists the pieces the buffer lacks, for the camera at `camera`.
    pub fn take(&mut self, rom: &[u8], ram: &[u8], camera: [i32; 2], extras: &mut Vec<Sprite>) {
        self.held.clear();
        let mut link = 0;
        for _ in 0..80 {
            let at = BUFFER + link * 8;
            let (y, x) = (ram.u16(at), ram.u16(at + 6));
            if (y, x) != (0, 0) {
                self.held.push(([y, x, ram.u8(at + 2) & 15, ram.u16(at + 4)], false));
            }
            link = ram.u8(at + 3) & 0x7f;
            if link == 0 {
                break;
            }
        }
        for at in OBJECTS.step_by(OBJECT_BYTES).filter(|&at| ram.u16(at) != 0) {
            let (table, index) = (ram.u32(at + 4) as usize, ram.u16(at + 0x24));
            if table == 0 || table + 2 * index as usize + 2 > rom.len() {
                continue;
            }
            let frame = table as i32 + rom.u16(table as i32 + index * 2);
            let (x, y) = (ram.u16(at + X) - camera[0], ram.u16(at + Y) - camera[1]);
            for piece in (0..rom.u8(frame)).map(|n| frame + 1 + n * 5).take_while(|&p| p as usize + 4 < rom.len()) {
                let (x, y) = (x + rom.u8(piece + 4) as i8 as i32, y + rom.u8(piece) as i8 as i32);
                let size = rom.u8(piece + 1) & 15;
                let attr = (ram.u16(at + 8) + rom.u16(piece + 2)) & 0xffff;
                let own = [(y + 128) & 0xffff, (x + 128) & 0xffff, size, attr];
                let mut drawn = false;
                for (_, given) in self.held.iter_mut().filter(|h| h.0 == own) {
                    (*given, drawn) = (true, true);
                }
                if !drawn && extras.len() < MOST {
                    extras.push(Sprite { x: x as i16 as i32, y: y as i16 as i32, size, attr, bank: false });
                }
            }
        }
        // One at Y 0 is parked.
        if self.held.iter().any(|&([y, ..], given)| !given && y != 0) {
            extras.clear();
        }
    }
}
