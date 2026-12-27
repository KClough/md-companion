// SPDX-License-Identifier: GPL-3.0-only
//! What stands beside the console's picture. The game asks for every object in every frame, wherever it is ($B046C, with
//! its picture sent to video memory first), and only then leaves out what lies outside 320 by 224 pixels. So each
//! request is worked out again here with wider limits, and nothing is guessed. The game itself is not touched.

use mdengine::game::Watches;
use mdengine::genesis::Board;
use mdengine::m68k::M68k;
use shared::Bytes;
use widescreen::Sprite;

/// In the drawing routine, once the object's tiles are in place: a3 the sprite's record, d6 and d5 its place, d7 its attributes.
pub const ASKED: i32 = 0xb04d6;
/// A new list is begun, and the finished one is sent to the chip.
pub const BEGIN: i32 = 0xaf634;
pub const SENT: i32 = 0x1a48;
/// By size: tiles, width and height ($B0D00).
pub const SIZES: i32 = 0xb0d00;
pub const MAX: i32 = 160;

#[derive(Default)]
pub struct Far {
    next: Vec<Sprite>,
    /// The pieces the game leaves out, for the list the chip has.
    pub sent: Vec<Sprite>,
    /// Pixels beside the console's picture.
    pub left: i32,
    pub right: i32,
}

impl Far {
    pub fn watch(&mut self, rom: &[u8], watches: &mut Watches) {
        // Only where the cartridge holds the code this was read from.
        if rom.u32(ASKED) == 0x7000102b && rom.u32(BEGIN) == 0x7051b06d && rom.u32(SENT) == 0x48e70110 {
            [ASKED, BEGIN, SENT].into_iter().for_each(|at| watches.code(at as u32));
        }
    }

    /// After a jump (a load, a rewind) the list belongs to another moment.
    pub fn forget(&mut self) {
        self.next.clear();
        self.sent.clear();
    }

    pub fn reached(&mut self, cpu: &M68k, board: &Board) {
        match cpu.pc as i32 {
            BEGIN => self.next.clear(),
            ASKED => self.asked(board.mem.rom(), &board.mem.ram[..], &cpu.r),
            SENT => self.sent.clone_from(&self.next),
            _ => {}
        }
    }

    fn asked(&mut self, rom: &[u8], ram: &[u8], r: &[u32; 16]) {
        if self.left + self.right == 0 {
            return;
        }
        let record = (r[11] & 0xffff) as i32;
        let (x, y) = (i32::from(r[6] as i16), i32::from(r[5] as i16));
        let attr = (r[7] & 0xffff) as i32;
        let picture = ram.u8(record + 10);
        let art = ram.address(record + 2) & 0xff_ffff;
        // Kind $20 draws itself in another way ($B0B3A).
        if picture >= 128 || (art + 36 + picture * 20 + 20) as usize > rom.len() || !(0x14..=0x15).contains(&rom.u8(art)) {
            return;
        }
        let head = art + 36 + picture * 20;
        let s8 = |at: i32| i32::from(rom.u8(at) as i8);
        let flip_x = ram.u8(record) & 16 != 0;
        let flip_y = ram.u8(record) & 8 != 0;
        let down = if flip_y { y + s8(head + 5) + s8(head + 7) } else { y };
        let x0 = if flip_x { x - s8(head + 2) } else { x + s8(head) };
        let x1 = if flip_x { x - s8(head) } else { x + s8(head + 2) };
        let y0 = if flip_y { down - s8(head + 3) } else { y + s8(head + 1) };
        let y1 = if flip_y { down - s8(head + 1) } else { y + s8(head + 3) };
        if y0 > 224 || y1 < 0 || x0 >= 320 + self.right || x1 <= -self.left {
            return;
        }
        // The game draws the object: only the pieces it leaves out are wanted.
        let drawn = x0 <= 320 && x1 >= 0;
        let mut tile = attr;
        let mut run = 0;
        let count = rom.u8(head + 16);
        let mut at = art + rom.u16(head + 18);
        let mut i = 0;
        let size_at = |at: i32| rom.u8(SIZES + (rom.u16(at) & 15));
        while i < count && (at + 4) as usize <= rom.len() {
            let to = rom.u16(at + 2);
            if to != 0 {
                let mut piece = art + to;
                let rule = rom.u16(piece);
                if rule & 0x9cc0 != 0 {
                    run = if rule & 63 != 0 { rule & 63 } else { 1 };
                    if !met(rom, ram, record, piece, rule) {
                        // Left out: its tiles are stepped over.
                        loop {
                            let other = art + rom.u16(at + 2);
                            tile += size_at(if rom.u16(other) & 0x9cc0 != 0 { art + rom.u16(other + 2) } else { other });
                            run -= 1;
                            if run == 0 {
                                break;
                            }
                            at += 4;
                            i += 1;
                            if i >= count {
                                return;
                            }
                        }
                        (i, at) = (i + 1, at + 4);
                        continue;
                    }
                    tile ^= rule & 0x1800;
                    piece = art + rom.u16(piece + 2);
                }
                let size = rom.u16(piece) & 15;
                let dx = s8(at);
                let dy = ((rom.u8(at + 1) - 0x40) & 0xff) - 0xc0;
                let px = if flip_x { x - dx - rom.u8(SIZES + 16 + size) } else { x + dx };
                let py = if flip_y { down - dy - rom.u8(SIZES + 32 + size) } else { down + dy };
                let shown = drawn && px >= -32 && px <= 320;
                let beside = px > -self.left - 32 && px < 320 + self.right && py > -32 && py < 224;
                if !shown && beside && self.next.len() < MAX as usize {
                    self.next.push(Sprite { x: px, y: py, size, attr: tile, bank: false });
                }
                tile += rom.u8(SIZES + size);
                if run != 0 {
                    run -= 1;
                    if run == 0 {
                        tile = (tile & 0x7ff) | (attr & 0xf800);
                    }
                }
            }
            (i, at) = (i + 1, at + 4);
        }
    }
}

/// Whether a piece that hangs on a condition is wanted: bits or bytes of the record from +$10 ($B09A6).
fn met(rom: &[u8], ram: &[u8], record: i32, piece: i32, rule: i32) -> bool {
    let value = rom.u8(piece + 5);
    match rule & 0xc0 {
        0 => true,
        0x40 => (ram.u32(record + 16) >> (value & 31)) & 1 == u32::from(rom.u8(piece + 4) & 1 == 1),
        _ => ram.u8((record + 16 + (rom.u8(piece + 4) & 3)) & 0xffff) == value,
    }
}
