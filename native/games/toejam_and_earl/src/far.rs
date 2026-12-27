// SPDX-License-Identifier: GPL-3.0-only
//! What lies beside the console's picture and has no sprite there: people, presents, things and lifts.
//!
//! People and the rest that moves are 40 records of $80 bytes at $FFA25A; one outside the game's picture keeps its
//! position and sprite descriptor (+$22) but has no sprites (+$2F bit 1 clear). A freed record keeps everything but
//! +$2F bit 0. Presents, things and props that nobody has come near lie in three tables of 32 records of 8 bytes.

use crate::sprites::pieces;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{Machine, Round, Sprite};

const PEOPLE: i32 = 0xa25a;
const PEOPLE_COUNT: i32 = 40;
const PERSON: i32 = 0x80;
const GROUND: [i32; 3] = [0xdae2, 0xdbe2, 0xdce6];
const GROUND_COUNT: i32 = 32;
/// ROM tables of sprite descriptors by the kind of thing on the ground (US revision 00): presents by their wrapping,
/// things from kind $40, props from $51.
pub const PRESENT_PICTURES: i32 = 0x0a_af34;
const ITEM_PICTURES: i32 = 0x0a_b616;
const PROP_PICTURES: i32 = 0x0a_f02c;
/// Two bytes for each of the 28 kinds of present: the wrapping, and whether it is known.
pub const PRESENT_TABLE: i32 = 0xda8a;
/// Four lifts of 8 bytes: X, Y, level, state, and the record it is now (0 while far away). A state has 10 bytes for its
/// front and its back: the order of the pictures, the pictures, and at +9 how far below the front the back stands
/// (ROM $012A26 and $012664).
const LIFTS: i32 = 0xda4a;
const LIFT_FRONTS: i32 = 0x0a_ee28;
const LIFT_BACKS: i32 = 0x0a_eeaa;
const LIFT_NONE: [i32; 2] = [0x0b, 0x0d];
/// How far past the picture a thing's position may lie and still reach into it.
const PAD: i32 = 64;
/// The game ends its sprite list after this sprite from the last line above the status bar on.
const CUT_AFTER: usize = 23;
const CUT_LINE: i32 = 183;

struct Thing {
    picture: u32,
    x: i32,
    y: i32,
    flipped: bool,
    /// How far in front: its place down the map for a standing thing, -1 for one lying flat.
    front: i32,
}

/// The ground thing of a kind.
fn ground_picture(rom: &[u8], ram: &[u8], kind: i32) -> u32 {
    match kind {
        0..=27 => rom.u32(PRESENT_PICTURES + ram.u8(PRESENT_TABLE + kind * 2) * 4),
        28..=0x3f => 0,
        0x40..=0x50 => rom.u32(ITEM_PICTURES + (kind - 0x40) * 4),
        _ => rom.u32(PROP_PICTURES + (kind - 0x51) * 4),
    }
}

/// The picture at place `step` of an animation: `order` is the list of picture numbers (bit 7: mirrored).
fn animation(rom: &[u8], order: u32, pictures: u32, step: u32) -> Option<(u32, bool)> {
    let at = (order + step) as i32;
    if order < 0x10000 || pictures < 0x10000 || at as usize >= rom.len() {
        return None;
    }
    // $FE and $FF end the list.
    let n = rom.u8(at);
    (n < 0xfe).then(|| (rom.u32(pictures as i32 + (n & 0x7f) * 4), n & 0x80 != 0))
}

/// The things of `level` around the camera, the front one first. `listed`: the sprites the chip shows.
fn things(m: &Machine, level: i32, listed: &[bool; 80], x: (i32, i32), y: (i32, i32)) -> Vec<Thing> {
    let (rom, ram) = (m.rom, m.ram);
    let near = |at: (i32, i32)| (x.0..=x.1).contains(&at.0) && (y.0..=y.1).contains(&at.1);
    let mut found = Vec::new();
    let mut add = |picture: u32, at: (i32, i32), high: i32, flipped: bool, stands: bool| {
        found.push(Thing { picture, x: at.0, y: at.1 - high, flipped, front: if stands { at.1 } else { -1 } });
    };
    for base in (0..PEOPLE_COUNT).map(|n| PEOPLE + n * PERSON) {
        let state = ram.u8(base + 0x2f);
        // +$4D bit 6: the game hides it.
        if state & 1 == 0 || ram.u8(base + 0x4c) as i8 as i32 != level || ram.u8(base + 0x4d) & 0x40 != 0 {
            continue;
        }
        if state & 2 != 0 && listed.get((ram.u8(base + 0x30) & 0x7f) as usize) == Some(&true) {
            continue;
        }
        let at = (ram.u16(base), ram.u16(base + 2));
        if !near(at) {
            continue;
        }
        let high = ram.s16(base + 4);
        let stands = ram.u8(base + 0x4d) & 1 != 0;
        let picture = ram.u32(base + 0x22);
        if picture >= 0x10000 {
            add(picture, at, high, ram.u8(base + 0x2c) & 8 != 0, stands);
        } else {
            // Not drawn by the game yet: the picture its animation is about to show.
            let step = ram.u8(base + 0x26);
            let step = if step == 0xff { 0 } else { step as u32 };
            if let Some((picture, flipped)) = animation(rom, ram.u32(base + 0x1a), ram.u32(base + 0x1e), step) {
                add(picture, at, high, flipped, stands);
            }
        }
    }
    for table in GROUND {
        for a in (0..GROUND_COUNT).map(|n| table + n * 8) {
            let kind = ram.u8(a);
            let at = (ram.u16(a + 4), ram.u16(a + 6));
            if kind != 0xff && ram.u8(a + 1) == level && ram.u8(a + 2) == 0 && near(at) {
                // Props stand, presents and things lie.
                add(ground_picture(rom, ram, kind), at, 0, false, kind >= 0x51);
            }
        }
    }
    for a in (0..4).map(|n| LIFTS + n * 8) {
        let state = ram.u8(a + 5);
        let at = (ram.u16(a), ram.u16(a + 2));
        if ram.u8(a + 4) as i8 as i32 != level || ram.u8(a + 6) != 0 || LIFT_NONE.contains(&state) || !near(at) {
            continue;
        }
        let back = LIFT_BACKS + state * 10;
        for (look, below) in [(LIFT_FRONTS + state * 10, 0), (back, rom.u8(back + 9) as i8 as i32)] {
            if let Some((picture, flipped)) = animation(rom, rom.u32(look), rom.u32(look + 4), 0) {
                add(picture, (at.0, at.1 + below), 0, flipped, true);
            }
        }
    }
    found.sort_by_key(|t| -t.front);
    found
}

/// Walks the chip's sprite list: which sprites it shows, and those reaching below the line where the game cuts the list
/// off, which the console hides behind its status bar. The latter go into `extras`.
pub fn sprite_list(vdp: &Vdp, extras: &mut Vec<Sprite>) -> [bool; 80] {
    let table = (vdp.reg[5] as i32 & 0x7e) << 9;
    let mut listed = [false; 80];
    let (mut cut, mut index) = (false, 0);
    for _ in 0..80 {
        let at = index as i32 * 8;
        let row = vdp.sat.u16(at) & 0x1ff;
        let size = vdp.sat.u8(at + 2) & 0x0f;
        // The game puts a sprite away at 0 or 1.
        listed[index] = row > 1;
        let y = row - 128;
        if cut && row > 1 && y < 224 && y + ((size & 3) + 1) * 8 > CUT_LINE {
            let attr = vdp.vram.u16(table + at + 4);
            let x = vdp.vram.s16(table + at + 6) - 128;
            extras.push(Sprite { x, y, size, attr, bank: false });
        }
        cut |= index == CUT_AFTER;
        index = (vdp.sat.u8(at + 3) & 0x7f) as usize;
        if index == 0 || index >= 80 {
            break;
        }
    }
    listed
}

/// Adds to `extras` what the chip's list does not show, around a camera at `camera` of the picture with its margins.
pub fn take(m: &Machine, round: &mut Round, level: i32, camera: (i32, i32), listed: &[bool; 80]) {
    let margins = round.margins;
    let x = (camera.0 - margins.left - PAD, camera.0 + 320 + margins.right + PAD);
    let y = (camera.1 - margins.top - PAD, camera.1 + 224 + margins.bottom + PAD);
    for thing in things(m, level, listed, x, y) {
        for piece in pieces(m.rom, thing.picture, thing.flipped) {
            let key = (piece.tiles * 4) as u32 | (piece.flags >> 6) as u32;
            let Some(tile) = round.bank.place(key, || piece.unpack(m.rom)) else { continue };
            let attr = 0x8000 | (piece.flags & 3) << 13 | if thing.flipped { 0x0800 } else { 0 } | tile;
            let size = (piece.width - 1) << 2 | (piece.height - 1);
            let at = (thing.x - camera.0 + piece.dx, thing.y - camera.1 + piece.dy);
            round.extras.push(Sprite { x: at.0, y: at.1, size, attr, bank: true });
        }
    }
}
