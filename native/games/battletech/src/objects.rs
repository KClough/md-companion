// SPDX-License-Identifier: GPL-3.0-only
//! The mechs, vehicles, turrets, pick-ups, shots and aircraft the game keeps in work RAM.
//!
//! A list of solid objects at $FFF820: a word count, then 16 bytes an object from $FFF824 (a long pointer to its first
//! piece record, its box in world pixels and two words; a pointer of 0 ends the list). The player's mech is in it.
//! A piece record is 26 bytes: +0 long frame in the ROM, +8 the attribute's high bits, +$A a word, not 0 when the frame
//! is drawn mirrored, +$16 x and +$18 y in the world. A mech is several records in a row; a vehicle or a turret is one.
//! A vehicle or turret record begins a slot of $140 bytes (slots from $FFD750) whose word at +$54 is set once it is
//! destroyed. Pick-ups, shots in flight and aircraft are in pools of their own.

use shared::Bytes;

const LIST: i32 = 0xf820;
pub const PLAYER_PIECES: i32 = 0xd264;
const RECORD: i32 = 26;
const SLOTS: i32 = 0xd750;
const SLOT_STATE: i32 = 0x54;
/// The frame the game gives an unused piece record.
const EMPTY_FRAME: u32 = 0x0c03e0;
/// The aircraft's table of frames in the ROM. The game keeps aircraft out of the list of solid objects and draws them
/// in front of everything ($1F7B0).
const AIRCRAFT_FRAMES: u32 = 0x040328;
const PRIORITY: i32 = 0x8000;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Solid,
    Pickup,
    Shot,
    Aircraft,
}

pub struct Object {
    pub kind: Kind,
    pub player: bool,
    /// A vehicle or turret marked destroyed, still listed for a while.
    pub destroyed: bool,
    /// Middle of its box, world pixels.
    pub x: i32,
    pub y: i32,
    /// Its piece records in work RAM, and attribute bits to add.
    pub records: Vec<i32>,
    pub attr: i32,
}

fn free(kind: Kind, ram: &[u8], at: i32, records: Vec<i32>) -> Object {
    Object { kind, player: false, destroyed: false, x: ram.s16(at + 0x16), y: ram.s16(at + 0x18), records, attr: 0 }
}

/// The list of solid objects.
pub fn solid(ram: &[u8]) -> Vec<Object> {
    let mut out = Vec::new();
    let mut seen = Vec::new();
    for entry in (0..40).map(|k| LIST + 4 + k * 16).take_while(|e| e + 16 <= 0xfffe) {
        let pointer = ram.u32(entry);
        let at = (pointer & 0xffff) as i32;
        if pointer & 0xff_0000 != 0xff_0000 || at + RECORD > 0xfffe {
            break;
        }
        if seen.contains(&at) {
            continue;
        }
        seen.push(at);
        let records = (0..12)
            .map(|r| at + r * RECORD)
            .take_while(|&r| r + RECORD <= 0xfffe && (1..0x40_0000).contains(&ram.u32(r)))
            .filter(|&r| ram.u32(r) != EMPTY_FRAME)
            .collect();
        out.push(Object {
            kind: Kind::Solid,
            player: at == PLAYER_PIECES,
            destroyed: at >= SLOTS && at + SLOT_STATE < 0xfffe && ram.u16(at + SLOT_STATE) != 0,
            x: (ram.s16(entry + 4) + ram.s16(entry + 8)) >> 1,
            y: (ram.s16(entry + 6) + ram.s16(entry + 10)) >> 1,
            records,
            attr: 0,
        });
    }
    out
}

/// The live pick-ups, flashes and explosions: 30 records of $44 bytes from $FF0CB6, live while the routine at +$1C is
/// not 0; +$1A the type, 8 a pick-up and 4 a flash.
pub fn pool(ram: &[u8]) -> impl Iterator<Item = Object> + '_ {
    (0..30).map(|k| 0x0cb6 + k * 0x44).filter_map(move |at| {
        let kind = match ram.u16(at + 0x1a) {
            8 => Kind::Pickup,
            4 => Kind::Shot,
            _ => return None,
        };
        let frame = ram.u32(at);
        let odd = frame <= 0x200 || frame == EMPTY_FRAME || (0x40_0000..0xffc0_0000).contains(&frame);
        (ram.u32(at + 0x1c) != 0 && !odd).then(|| free(kind, ram, at, vec![at]))
    })
}

/// The projectiles in flight: 32 records of $80 bytes from $FF244E, live while the long at +$36 is not 0. Each has a
/// second piece record for its shadow at +$1A, drawn while the long at +$3A is not 0.
fn shots(ram: &[u8]) -> impl Iterator<Item = Object> + '_ {
    (0..32).map(|k| 0x244e + k * 0x80).filter(|&at| ram.u32(at + 0x36) != 0 && ram.u32(at) != 0).map(|at| {
        let shadow = (ram.u32(at + 0x3a) != 0).then_some(at + 0x1a);
        free(Kind::Shot, ram, at, std::iter::once(at).chain(shadow).collect())
    })
}

/// Aircraft passing over: the slots whose table of frames (+$A2) is the aircraft's.
pub fn aircraft(ram: &[u8]) -> impl Iterator<Item = Object> + '_ {
    let slots = (0..22).map(|k| SLOTS + k * 0x140);
    slots
        .filter(|&at| ram.u32(at + 0xa2) == AIRCRAFT_FRAMES && ram.u32(at) != 0)
        .map(|at| Object { attr: PRIORITY, ..free(Kind::Aircraft, ram, at, vec![at]) })
}

/// Everything the widescreen margins draw.
pub fn all(ram: &[u8]) -> Vec<Object> {
    let mut out = solid(ram);
    out.extend(pool(ram));
    out.extend(shots(ram));
    out.extend(aircraft(ram));
    out
}

/// One sprite of an object.
pub struct Piece {
    /// World pixel of its top-left corner.
    pub x: i32,
    pub y: i32,
    /// The chip's size byte.
    pub size: i32,
    pub attr: i32,
    /// Where its first tile lies: in the ROM, or in video memory when `vram` is set.
    pub tiles: i32,
    pub count: i32,
    pub vram: bool,
}

/// The sprites of the piece record at `record`, as the game's routine at $10128 works them out. A frame in the ROM is:
/// long piece count, long tile count, long x and y of the anchor, 4 bytes a piece (x, y, size, tiles), then the tiles.
/// A frame of no pieces is 20 bytes: the size byte, the x and y offsets and the first tile of one sprite whose tiles the
/// game keeps in video memory.
pub fn pieces(rom: &[u8], ram: &[u8], record: i32, attr_or: i32, out: &mut Vec<Piece>) {
    // A negative long is the frame's address negated.
    let long = ram.u32(record);
    let frame = if long >= 0x8000_0000 { long.wrapping_neg() } else { long };
    if frame <= 0x200 || frame >= 0x40_0000 || frame as usize + 20 > rom.len() || frame == EMPTY_FRAME {
        return;
    }
    let frame = frame as i32;
    let (wx, wy) = (ram.s16(record + 0x16), ram.s16(record + 0x18));
    let attr = ram.u16(record + 8) | attr_or;
    let mirror = ram.u16(record + 10) != 0;
    let flip = if mirror { 0x800 } else { 0 };
    let count = rom.u32(frame);
    if count > 16 {
        return;
    }
    if count == 0 {
        let size = rom.u8(frame + 7) & 0x0f;
        let word = (attr + rom.u16(frame + 18)) & 0xffff;
        let anchor = rom.u32(frame + 8) as i32;
        let x = if mirror { wx + anchor - (size & 0x0c) * 2 - 7 } else { wx - anchor };
        return out.push(Piece {
            x,
            y: wy - rom.u32(frame + 12) as i32,
            size,
            attr: (word & 0xf800) | flip,
            tiles: (word & 0x7ff) * 32,
            count: ((size >> 2) + 1) * ((size & 3) + 1),
            vram: true,
        });
    }
    let (ax, ay) = (rom.s16(frame + 10), rom.s16(frame + 14));
    let mut tiles = frame + 16 + count as i32 * 4;
    for i in 0..count as i32 {
        let p = frame + 16 + i * 4;
        let signed = |at| i32::from(rom.u8(at) as u8 as i8);
        let size = rom.u8(p + 2) & 0x0f;
        let used = rom.u8(p + 3);
        if (tiles + used * 32) as usize > rom.len() {
            break;
        }
        let x = if mirror { wx + ax - signed(p) - (size & 0x0c) * 2 - 7 } else { wx - ax + rom.u8(p) };
        out.push(Piece { x, y: wy - ay + signed(p + 1), size, attr: (attr & 0xf800) | flip, tiles, count: used, vram: false });
        tiles += used * 32;
    }
}
