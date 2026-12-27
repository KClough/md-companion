// SPDX-License-Identifier: GPL-3.0-only
//! The sprites of map objects that the game leaves out because they lie outside the console's picture.
//!
//! Objects are 64-byte records in three tables, one after the other. In a record: +$00 bit 5 the object is off the screen and its pieces are not
//! drawn, +$0E where it faces, +$10 the address of its shape, +$14 a word joined to each tile word, +$18 its kind, +$1A and
//! +$1C its X and Y as the chip counts, +$22 its frame. The game writes the pieces into its buffer at $FFD400, in some
//! frames only: until then the buffer holds those of the frame before.
//!
//! When the buffer holds a sprite that this rule does not give, now or for the frame before, nothing is added.

use crate::ram::SCENE;
use shared::Bytes;
use std::collections::HashMap;
use widescreen::Sprite;

const TABLES: i32 = 0xc000;
const TABLES_END: i32 = 0xd000;
const OBJECT_BYTES: usize = 64;
const BUFFER: i32 = 0xd400;
const MOST: usize = 128;
/// move.b (a1)+,d1 / lea (shapes).l,a4: where the kind 8 finds its shapes, $1F9E0 in the US copy, $1F9E2 in the Japanese.
const SHAPES: [u8; 4] = [0x22, 0x19, 0x49, 0xf9];

/// As the chip has it: Y, X, size and tile word.
type Piece = [i32; 4];

struct Given {
    piece: Piece,
    off_screen: bool,
    /// The number of its object when that loads its tiles only as it is drawn.
    loads: Option<usize>,
}

#[derive(Default)]
pub struct ObjectSprites {
    shapes: Option<i32>,
    scene: i32,
    /// The objects whose tiles were loaded: the buffer has held them.
    loaded: Vec<usize>,
    /// The pieces that last explained the buffer, and what they left to add.
    last: Vec<Piece>,
    extras: Vec<Sprite>,
}

/// Whether every sprite of the buffer is among the pieces, each piece used once.
fn explains(pieces: impl Iterator<Item = Piece>, buffer: &[Piece]) -> bool {
    let mut have: HashMap<Piece, usize> = HashMap::new();
    pieces.for_each(|p| *have.entry(p).or_default() += 1);
    buffer.iter().all(|b| have.get_mut(b).filter(|n| **n > 0).map(|n| *n -= 1).is_some())
}

fn buffer(ram: &[u8]) -> Vec<Piece> {
    let (mut all, mut seen, mut link) = (Vec::new(), [false; 128], 0);
    for _ in 0..80 {
        if std::mem::replace(&mut seen[link as usize], true) {
            break;
        }
        let at = BUFFER + link * 8;
        let piece = [ram.u16(at), ram.u16(at + 6), ram.u8(at + 2), ram.u16(at + 4)];
        if (piece[0], piece[1], piece[3]) != (0, 0, 0) {
            all.push(piece);
        }
        link = ram.u8(at + 3) & 0x7f;
        if link == 0 {
            break;
        }
    }
    all
}

/// The pieces of one object, by the sums of the game's own routine for its kind.
fn pieces(rom: &[u8], ram: &[u8], at: i32, shapes: i32, mut put: impl FnMut(Piece, bool)) {
    let shape = ram.address(at + 0x10);
    let long = rom.len() as i32;
    if shape == 0 || !(0..long - 8).contains(&shape) {
        return;
    }
    let (x, y, art) = (ram.s16(at + 0x1a), ram.s16(at + 0x1c), ram.u16(at + 0x14));
    let (frame, face) = (ram.u16(at + 0x22), ram.u8(at + 0x0e));
    let mut piece = |from: i32, tile: i32, loads: bool| {
        let off = |n: i32| rom.u8(from + n) as i8 as i32;
        put([(y + off(0)) & 0xffff, (x + off(1)) & 0xffff, rom.u8(from + 2), (tile | art) & 0xffff], loads);
    };
    match ram.u16(at + 0x18) {
        0x00 => piece(shape, rom.u16(shape + 4), false),
        0x04 => {
            let list = shape + rom.u16(shape);
            piece(shape + 2, rom.u16(list + (frame & 6)) | rom.u16(shape + 6), false);
        }
        0x08 if shapes + 8 < long => {
            let n = ((face as i8 as i32 + 1) * 8 + (frame & 6)) * 2;
            piece(shapes, rom.u16(shape + 8) | rom.u16(shapes + 6 + n), true);
        }
        0x0c => {
            let list = shape + rom.u16(shape);
            piece(shape + 2, rom.u16(list + frame) | (ram.u8(at + 1) & 0x98) << 8, false);
        }
        kind @ (0x10 | 0x18) => {
            let (from, n) = if kind == 0x10 { (shape + face * 6, frame & 0x0c) } else { (shape, frame) };
            let list = from + rom.u16(from) + n;
            if from + 4 < long {
                piece(from + 2, rom.u16(list) | rom.u16(list + 2), false);
            }
        }
        0x14 => {
            let all = (0..=rom.u16(shape).min(31)).map(|n| shape + 2 + n * 6);
            all.take_while(|p| p + 5 < long).for_each(|p| piece(p, rom.u16(p + 4), false));
        }
        _ => {}
    }
}

impl ObjectSprites {
    /// Lists the pieces that the buffer lacks. To be called every frame.
    pub fn take(&mut self, rom: &[u8], ram: &[u8], extras: &mut Vec<Sprite>) {
        let shapes = *self.shapes.get_or_insert_with(|| {
            let found = rom.windows(SHAPES.len()).position(|bytes| bytes == SHAPES);
            found.map_or(0x1f9e0, |at| rom.address(at as i32 + 4))
        });
        let scene = ram.u16(SCENE);
        if scene != self.scene {
            self.scene = scene;
            self.loaded.clear();
            self.last.clear();
            self.extras.clear();
        }
        let mut all: Vec<Given> = Vec::new();
        for (slot, at) in (TABLES..TABLES_END).step_by(OBJECT_BYTES).enumerate() {
            let off_screen = ram.u8(at) & 0x20 != 0;
            pieces(rom, ram, at, shapes, |piece, loads| all.push(Given { piece, off_screen, loads: loads.then_some(slot) }));
        }
        let held = buffer(ram);
        if explains(all.iter().map(|g| g.piece), &held) {
            self.last = all.iter().map(|g| g.piece).collect();
            self.extras.clear();
            for g in all.iter().filter(|g| held.contains(&g.piece)) {
                if let Some(slot) = g.loads.filter(|slot| !self.loaded.contains(slot)) {
                    self.loaded.push(slot);
                }
            }
            let left = all.iter().filter(|g| g.off_screen && !held.contains(&g.piece));
            let ready = left.filter(|g| g.loads.is_none_or(|slot| self.loaded.contains(&slot)));
            self.extras.extend(ready.take(MOST).map(|g| {
                let [y, x, size, attr] = g.piece;
                Sprite { x: x as i16 as i32 - 128, y: y as i16 as i32 - 128, size, attr, bank: false }
            }));
        } else if !explains(self.last.iter().copied(), &held) {
            self.extras.clear();
        }
        extras.extend_from_slice(&self.extras);
    }
}
