// SPDX-License-Identifier: GPL-3.0-only
//! The pieces of sprites that the game builds and then throws away because they lie past the console's picture.
//!
//! The main loop clears the sprite count ($FFE182) and points the next free entry ($FFE000) at the sprite list ($FFE280) at
//! $04A0, has every object build its pieces, and ends the list at $0506. At the next vertical blank $2792 sends that list
//! to the chip's sprite table at $F800 (the layout of play) or $27DC to $BC00 (another layout).
//!
//! An object is drawn through $09CE: its world x and y (+8, +$C) less the camera ($FFEA08, $FFEA0C) plus 128 go in d4 and
//! d3, the tile base in d5, and bits 5-6 of its frame's byte 7 choose one of four builders. Each reads a count and a spare
//! byte, then five bytes a piece from a1 (y, size, tile high, tile low, x), and keeps a piece only while 96 < y < 384 and
//! 96 < x < 448 (the chip's coordinates). So it drops every piece more than 32 pixels above, below or left of the picture
//! and every piece that starts past its right edge. The game calls them for objects up to about 600 pixels beyond.

use mdengine::game::Watches;
use mdengine::genesis::Board;
use mdengine::m68k::M68k;
use shared::Bytes;
use widescreen::Sprite;

/// The first instruction of each builder's loop over pieces, after its count check, and whether it mirrors them and
/// turns them upside down.
const BUILDERS: [(u32, bool, bool); 4] =
    [(0x230b8, false, false), (0x23126, true, false), (0x231a6, false, true), (0x23226, true, true)];
/// The main loop's reset of the sprite list, its end, and the routines that send it to the chip.
const LIST_START: u32 = 0x04a0;
const LIST_END: u32 = 0x0506;
const LIST_SENT: [u32; 2] = [0x2792, 0x27dc];
/// Pieces kept of one frame at most. The chip's own list holds 80.
const MOST: usize = 160;

/// One piece as the builder makes it, in the chip's coordinates.
fn piece(five: [u8; 5], [d3, d4, d5]: [i32; 3], mirrored: bool, upside: bool) -> Sprite {
    let [y, size, high, low, x] = five.map(i32::from);
    let (y, x) = (y as i8 as i32, x as i8 as i32);
    let (tall, wide) = ((size << 3 & 0x18) + 8, (size << 1 & 0x18) + 8);
    // Two of the builders turn the flip bit over before the tile base is added, the others after.
    let flip = if mirrored && !upside { 0x0800 } else { 0 };
    let turn = if upside { 0x1000 | if mirrored { 0x0800 } else { 0 } } else { 0 };
    let attr = (((high << 8 | low) ^ flip) + (d5 & 0xffff)) & 0xffff ^ turn;
    let y = if upside { d3.wrapping_sub(y + tall) } else { d3.wrapping_add(y) };
    let x = match (mirrored, upside) {
        (false, _) => d4.wrapping_add(x),
        (true, true) => d4.wrapping_sub(x + wide),
        // This one works in a byte.
        (true, false) => d4.wrapping_add(-(x + ((size << 1) + 8 & 0xf8)) as i8 as i32),
    };
    Sprite { x: x as i16 as i32, y: y as i16 as i32, size: size & 0x0f, attr, bank: false }
}

/// Whether the builder keeps a piece.
fn is_kept(p: &Sprite) -> bool {
    p.y > 0x60 && p.y < 0x180 && p.x > 0x60 && p.x < 0x1c0
}

/// The dropped pieces, at their places in the picture. They are shown when the game sends the list they belong to, so
/// that both show the same moment.
#[derive(Default)]
pub struct Dropped {
    pending: Vec<Sprite>,
    built: Vec<Sprite>,
    pub shown: Vec<Sprite>,
}

impl Dropped {
    pub fn watch(watches: &mut Watches) {
        let all = BUILDERS.iter().map(|b| b.0).chain([LIST_START, LIST_END]).chain(LIST_SENT);
        all.for_each(|at| watches.code(at));
    }

    pub fn reached(&mut self, cpu: &M68k, board: &Board) {
        match cpu.pc {
            LIST_START => self.pending.clear(),
            LIST_END => self.built.clone_from(&self.pending),
            at if LIST_SENT.contains(&at) => self.shown.clone_from(&self.built),
            at => {
                let Some(&(_, mirrored, upside)) = BUILDERS.iter().find(|b| b.0 == at) else { return };
                let from = (cpu.r[9] & 0xff_ffff) as i32;
                let (memory, from) = if from >= 0xe0_0000 { (&board.mem.ram[..], from & 0xffff) } else { (board.mem.rom(), from) };
                let five = [0, 1, 2, 3, 4].map(|n| memory.u8(from + n) as u8);
                let p = piece(five, [3, 4, 5].map(|n| cpu.r[n] as i32), mirrored, upside);
                if !is_kept(&p) && self.pending.len() < MOST {
                    self.pending.push(Sprite { x: p.x - 128, y: p.y - 128, ..p });
                }
            }
        }
    }

    /// Another moment was loaded: nothing until the game builds a list again.
    pub fn clear(&mut self) {
        *self = Dropped::default();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_piece_is_mirrored_round_its_object() {
        // 16 wide and 24 high, 4 to the right and 10 above, on tile $123 of an object at 300, 200.
        let five = [246, 0x06, 0x01, 0x23, 4];
        let of = |mirrored, upside| {
            let p = piece(five, [200, 300, 0x2000], mirrored, upside);
            (p.x, p.y, p.attr)
        };
        assert_eq!(of(false, false), (304, 190, 0x2123));
        assert_eq!(of(true, false), (280, 190, 0x2923));
        assert_eq!(of(false, true), (304, 186, 0x3123));
        assert_eq!(of(true, true), (280, 186, 0x3923));
    }
}
