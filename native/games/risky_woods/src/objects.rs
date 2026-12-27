// SPDX-License-Identifier: GPL-3.0-only
//! What stands beside the console's picture: objects the game keeps but does not put in its sprite list, and those the
//! stage's own list has still to start. Both are drawn from the cartridge's pictures, so no tile has to be in video memory.

use crate::level::FIELD;
use shared::Bytes;

/// 50 records of 46 bytes: x, y, picture (+8), kind (+$A, bit 7 hidden), mirrored (+$B), in use (+$C), out of the picture
/// (+$D: bit 0 left, 1 right, 2 above, 3 below), its place in the sprite list (+$22), its tiles (+$24), shared with others
/// (+$2B).
const RECORDS: i32 = 0x152a;
const RECORD: i32 = 46;
/// Pointers to the pictures of each kind, four bytes each.
const KINDS: i32 = 0x30e;
/// The next entry of the stage's list the player has not reached. Twelve bytes: the player's x that starts it, x, y, how
/// many records, kind, two flags, two numbers.
const NEXT: i32 = 0x14d6;
const MOST: usize = 80;

/// How the kinds that wait at rest look when the game starts them: dx, picture. Left out: chests and pickups that burst out
/// of nothing in sight, guardians, and the flying and creeping enemies the game makes at a place drawn by lot at the edge.
fn waiting(kind: i32) -> &'static [[i32; 2]] {
    match kind {
        3 => &[[0, 0], [32, 0]],
        4 | 9 | 24 | 26 | 27 | 32 | 35 | 51 => &[[0, 0]],
        8 => &[[0, 8]],
        13 => &[[0, 4]],
        14 => &[[0, 1], [0, 0]],
        29 => &[[0, 0], [0, 1]],
        _ => &[],
    }
}

/// One sprite, with its tiles.
pub struct Piece {
    /// In the console's picture.
    pub x: i32,
    pub y: i32,
    pub size: i32,
    pub attr: i32,
    pub tiles: Vec<u8>,
}

struct Builder<'a> {
    rom: &'a [u8],
    vram: &'a [u8],
    /// Pixels beside the console's picture.
    left: i32,
    right: i32,
    pieces: Vec<Piece>,
}

struct Object {
    kind: i32,
    picture: i32,
    flip: bool,
    /// Its place in the console's picture.
    x: i32,
    y: i32,
    attr: i32,
    /// Where its tiles are in video memory; None takes them from the cartridge.
    shared: Option<i32>,
    /// Pieces further left are left out.
    least: i32,
}

impl Builder<'_> {
    /// The game's own sums at $AEC56.
    fn add(&mut self, o: Object) {
        let (rom, vram) = (self.rom, self.vram);
        if o.x < -self.left - 256 || o.x > 320 + self.right + 256 {
            return;
        }
        let kinds = rom.u32(KINDS + (o.kind & 63) * 4) as i32;
        let head = kinds + 4 + o.picture * 16;
        if kinds == 0 || head + 16 > rom.len() as i32 {
            return;
        }
        let pieces = rom.u32(head + 4) as i32;
        if pieces + 8 > rom.len() as i32 {
            return;
        }
        let signed = |n: i32| i32::from(n as u8 as i8);
        let x = o.x + signed(if o.flip { ((rom.u8(head) - 2) << 3) + rom.u8(head + 14) } else { rom.u8(head + 2) });
        let y = o.y + signed(rom.u8(head + if o.flip { 15 } else { 3 }));
        let (mut at, mut done) = (pieces + 8, 0);
        for _ in 0..rom.u16(pieces + 6) {
            if at + 22 > rom.len() as i32 {
                return;
            }
            let size = rom.u8(at + 2) & 15;
            let px = x + if o.flip { -rom.s16(at + 8) } else { rom.s16(at + 6) };
            let py = y + rom.s16(at);
            let tiles = ((size >> 2) + 1) * ((size & 3) + 1);
            if !(px < o.least || px >= 320 + self.right || px + 32 <= -self.left || py >= FIELD || py <= -32) {
                let (memory, from) = match o.shared {
                    Some(shared) => (vram, (shared + done * 32) & 0xffff),
                    None => (rom, ((rom.u8(at + 21) & 0x7f) << 16 | rom.u8(at + 19) << 8 | rom.u8(at + 17)) * 2),
                };
                let from = from as usize;
                let Some(dots) = memory.get(from..from + tiles as usize * 32) else { return };
                if self.pieces.len() == MOST {
                    return;
                }
                let attr = o.attr | if o.flip { 0x800 } else { 0 };
                self.pieces.push(Piece { x: px, y: py, size, attr, tiles: dots.to_vec() });
            }
            done += rom.u16(at + 10);
            at += 22;
        }
    }
}

/// The sprites for this many pixels to each side.
pub fn build(rom: &[u8], ram: &[u8], vram: &[u8], left: i32, right: i32) -> Vec<Piece> {
    let mut b = Builder { rom, vram, left, right, pieces: Vec::new() };
    if left + right == 0 || ram.u8(0x1100) != 0xff {
        return b.pieces;
    }
    let camera = ram.u16(0x11d2);
    let shake = ram.s16(0x11d8);
    // In use, not above or below the picture, shown, and given room for its tiles.
    let mut in_use: Vec<i32> = (0..50)
        .map(|i| RECORDS + i * RECORD)
        .filter(|&at| ram.u8(at + 12) != 0 && ram.u8(at + 13) & 12 == 0 && ram.u8(at + 10) & 0x80 == 0 && ram.u32(at + 0x24) != 0)
        .collect();
    // In front as in the game's own list.
    in_use.sort_by_key(|&at| ram.u16(at + 0x22));
    for at in in_use {
        let flip = ram.u8(at + 11) >= 128;
        // The game draws what is in the picture itself, but puts away the pieces of a big thing from 384 pixels on ($AEC98).
        let inside = ram.u8(at + 13) & 3 == 0;
        if inside && (flip || right <= 64) {
            continue;
        }
        b.add(Object {
            kind: ram.u8(at + 10),
            picture: ram.u8(at + 8),
            flip,
            x: ram.s16(at) - camera,
            y: ram.s16(at + 4) - shake,
            attr: ram.u16((ram.u16(at + 0x22) + 4) & 0xffff) & 0xe000,
            // A shared set stays in video memory all through the stage; it need not be the kind's own pictures.
            shared: (ram.u8(at + 0x2b) != 0).then(|| ram.u16(at + 0x26)),
            least: if inside { 384 } else { -4096 },
        });
    }
    if ram.u16(NEXT) != 0xffff {
        return b.pieces;
    }
    let mut at = ram.u16(NEXT + 2);
    for _ in 0..64 {
        if at >= 0xfff4 || ram.u16(at) == 0xffff {
            break;
        }
        let kind = ram.u8(at + 7);
        if ram.u8(at + 8) == 0 || ram.u8(at + 9) != 0 {
            let flip = kind == 14 && ram.u8(at + 10) >= 128;
            for &[dx, picture] in waiting(kind) {
                let (x, y) = (ram.u16(at + 2) + dx - camera, ram.s16(at + 4) - shake);
                b.add(Object { kind, picture, flip, x, y, attr: 0, shared: None, least: -4096 });
            }
        }
        at += 12;
    }
    b.pieces
}
