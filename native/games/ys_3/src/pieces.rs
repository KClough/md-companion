// SPDX-License-Identifier: GPL-3.0-only
//! The people and things of a room, and what is drawn like them.

use crate::level::Place;
use shared::Bytes;
use widescreen::Machine;

/// Areas with candles in their walls: where each one's list of seven columns stands.
const CANDLES: [(i32, i32); 7] =
    [(35, 0x4038), (36, 0x4046), (41, 0x4054), (44, 0x4062), (45, 0x4070), (46, 0x407e), (50, 0x408c)];

/// A sprite's piece, placed in pixels of the room.
#[derive(Clone, Copy)]
pub struct Piece {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub tile: i32,
}

fn boxed(x: i32, y: i32, size: i32, tile: i32) -> Piece {
    Piece { x, y, width: 8 * (1 + ((size >> 2) & 3)), height: 8 * (1 + (size & 3)), tile }
}

/// The pieces of the picture a thing shows now, front first; `a` is its record in work RAM.
pub fn body(ram: &[u8], rom: &[u8], a: i32, pieces: &mut Vec<Piece>) {
    let end = rom.len() as i64;
    let faces = i64::from(ram.u32(a + 42));
    if faces == 0 || faces + 8 > end {
        return;
    }
    let frames = i64::from(rom.u32(faces as i32 + (ram.u8(a) & 1) * 4));
    let frame = frames + 4 * i64::from(ram.u16(a + 40));
    if frames == 0 || frame + 4 > end {
        return;
    }
    let start = i64::from(rom.u32(frame as i32));
    if start == 0 {
        return;
    }
    for p in (start + 8..=start + 128).step_by(8).take_while(|p| p + 8 <= end) {
        let p = p as i32;
        let size = rom.u8(p + 4);
        let x = ram.s16(a + 6) + ram.s16(a + 14) + rom.s16(p) - 128;
        let y = ram.s16(a + 10) + ram.s16(a + 18) + rom.s16(p + 2) - 128;
        pieces.push(boxed(x, y, size, rom.u16(p + 6)));
        if size & 128 != 0 {
            break;
        }
    }
}

/// The object drawer at $F46E selects a facing table then a frame. Its call to $207C skips an eight-byte box and emits
/// pieces until bit 15 of the size is set. With `far`, only those the game leaves out because they stand too far off.
fn objects(m: &Machine, far: bool, pieces: &mut Vec<Piece>) {
    let ram = m.ram;
    let camera = 8 * ram.u16(0xe23a) + (ram.u16(0xd8c4) & 7);
    for a in (0xe300..=0xe882).step_by(94) {
        let hidden = ram.u8(a + 2) & 1 != 0 && ram.u8(0xe1f1) & 16 != 0;
        if ram.u8(a) & 0x84 != 0x80 || ram.u8(a + 2) & 4 != 0 || hidden {
            continue;
        }
        // Bit 6 marks a defeated enemy. $F53A blinks it for 60 frames, then leaves it undrawn. The count at +46 has
        // already moved on by one since the picture on screen was made.
        if ram.u8(a) & 64 != 0 && (ram.u8(a + 47) & 1 == 0 || ram.u16(a + 46) > 60) {
            continue;
        }
        if far {
            let away = i32::from((ram.s16(a + 6) + ram.s16(a + 14) - camera) as i16);
            if ram.u8(a + 1) & 1 != 0 || (-32..=288).contains(&away) {
                continue;
            }
        }
        body(ram, m.rom, a, pieces);
    }
}

/// Posts and rails of the ground that hide whoever passes behind them ($2094): those with somebody there.
fn posts(ram: &[u8], people: &[Piece]) -> Vec<Piece> {
    let mut front = Vec::new();
    if ram.u8(0x2005) == 255 || ram.u16(0x2000) | ram.u16(0x2002) == 0 {
        return front;
    }
    for a in (0x2000..0x2800).step_by(8).take_while(|&a| ram.u16(a) != 0xffff) {
        let post = boxed(8 * ram.u16(a), 8 * ram.u16(a + 2), ram.u8(a + 6), ram.u16(a + 4) & 0x79ff);
        let behind = |p: &Piece| {
            p.x < post.x + post.width && post.x < p.x + p.width && p.y < post.y + post.height && post.y < p.y + p.height
        };
        if people.iter().any(behind) {
            front.push(post);
        }
    }
    front
}

/// Everything the sides may need, front first: what the game has just put in its own list for the coming picture (it
/// cuts the list only when it hands it to the video chip), things standing further off than it looks, and the few
/// pieces it lays straight into the sprite table.
pub fn side_pieces(m: &Machine, id: i32, at: &Place) -> Vec<Piece> {
    let (ram, rom) = (m.ram, m.rom);
    let mut pieces = Vec::new();
    // Where the far picture has no scenery the game forgets the list's end once it is used ($44F8); there every thing
    // is worked out from its record.
    let scenery = ram.u8(0x3807) != 255;
    let end = (ram.u32(0xe19c) & 0xffff).min(0xe19c) as i32;
    for a in (0xdf1c..end).step_by(8) {
        pieces.push(boxed(at.x + ram.s16(a) - 160, at.y + ram.s16(a + 2) - 160, ram.u8(a + 6), ram.u16(a + 4)));
    }
    objects(m, scenery, &mut pieces);
    let mut all = posts(ram, &pieces);
    all.append(&mut pieces);
    // Scenery of the far picture ($44EC).
    if scenery {
        for a in (0x3802..0x4002).step_by(8).take_while(|&a| ram.u8(a) & 128 == 0) {
            all.push(boxed(
                at.x + 8 * (ram.s16(a) - ram.s16(0xe23e)) - (ram.u8(0xd8c7) & 7),
                at.y + 8 * (ram.s16(a + 2) - ram.s16(0xe240)) - (ram.u8(0xdc4b) & 7),
                ram.u8(a + 6),
                (ram.u16(a + 4) + 0x100) & 0x7fff,
            ));
        }
    }
    // The glow of the candles, every other one a frame ($3F64).
    if let Some(&(_, list)) = CANDLES.iter().find(|c| c.0 == id) {
        for i in (ram.u8(0xe1f6) & 1..7).step_by(2) {
            all.push(boxed(8 * rom.u16(list + 2 * i), at.y + 72, 10, 0x6080));
        }
    }
    // The columns of the last halls ($4102).
    if id == 130 {
        let mut x = at.x - 432 - (ram.u8(0xd8c7) & 63);
        while x < at.x + 700 {
            all.extend([boxed(x, at.y + 16, 14, 0x6150), boxed(x + 8, at.y + 40, 7, 0x615c), boxed(x + 8, at.y + 72, 7, 0x615c)]);
            x += 64;
        }
    }
    all
}
