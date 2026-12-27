// SPDX-License-Identifier: GPL-3.0-only
//! Dune's units in their own sprite pictures, for the whole battlefield, as the game's sprite
//! routine would draw them if the screen were that big.
//!
//! Traced on the US cartridge (Atreides mission 1, buttons only, a write watch on the sprite
//! objects and the sprite buffer):
//! - Sprite objects are 16-byte records in a pool from $FFE6A8 to $FFF3A8 (208 of them; the free
//!   list's head is at $FFF3A8). +0 long: the address of the thing's place (for a unit its record
//!   +$A: y then x, 8 to a pixel); +4, +5 a blink counter and its reload; +6 word: its attribute
//!   bits (priority, palette, flips) in the top 5 bits; +7 flags: bit 7 hidden, bit 6 the place
//!   is in screen pixels, bit 5 blinking (bit 4 its off phase), bit 2 a shake; +8 long: the
//!   picture's frame in the ROM; +$C, +$E the previous and next object of the drawing list.
//! - A frame is a word (pieces less one) then 12 bytes a piece: width and height in pixels, y
//!   offset, the sprite's size byte (and link), the attribute word (tile, flips, palette), x offset.
//! - The routine at $1088 walks the list once a frame and fills the sprite buffer at $FFE428
//!   (sent to the chip's sprite table): place minus the camera ($FFE3BE, $FFE3C0) plus 128 and the
//!   piece's offsets; attribute = (piece & $9FFF) xor (object +6 & $F800), and a piece that names
//!   its own palette keeps it. A piece wholly off the screen is left out.
//! - The picture is chosen by $12300-$124D8 (once a frame for each unit): the facing is the
//!   record's byte +$6A (0-255, 8 or 16 ways) through tables at $6C668/$6C688 (picture offset and
//!   flips); it calls $9598 with the object, the picture number, the flips and the house. $9598
//!   takes the frame from a table of 8-byte entries at $60E8C (+0 the tiles' ROM address, high bit
//!   set when they are copied into video memory then, +4 the frame), the flips into the object's
//!   bits 11-12 and the house's palette into bits 13-14 (house 1 palette 1, house 2 palette 3).
//!   A tank's turret is a second object (record +$5A) whose frame $967C sets the same way.
//! - Most pictures stay in video memory for the whole mission. 27 of the 205 entries of the table
//!   copy their tiles into one shared place in video memory when chosen: such a picture is in
//!   video memory only for the last unit that chose it.

use crate::panels::*;
use crate::wideview::{SCREEN_HEIGHT, SCREEN_WIDTH};
use shared::Bytes;
use std::collections::{HashMap, HashSet};
use widescreen::{Machine, Sprite};

/// Work RAM: the sprite objects' pool and its end.
pub const OBJECTS: i32 = 0xe6a8;
pub const OBJECTS_END: i32 = 0xf3a8;
/// Work RAM: the drawing list's first object (a word), as play hands it to $1088 (ROM $720E); +$E links the next.
pub const DRAWN: i32 = 0xf3ac;
pub const OBJECT_BYTES: i32 = 16;
/// ROM: the table of pictures $9598 chooses from, and its entry count.
pub const PICTURE_TABLE: i32 = 0x60e8c;
pub const PICTURE_ENTRIES: i32 = 360;
/// ROM $1164: the shake's x, y offsets (as words there).
pub static SHAKE: &[[i32; 2]] = &[[0, 0], [0, -1], [1, 0], [0, -1], [1, 0], [0, 0], [1, 0], [0, 0]];
/// Unit records looked at: the area up to the houses at $4D10 would hold 111.
pub const UNIT_RECORDS: i32 = 111;
pub const CLEAR: i32 = 255;
pub static UNITS_MAGIC: &[i32] = &[0x44, 0x55, 0x4e, 0x55];

/// One sprite of a unit's picture, in world pixels (its top left).
#[derive(Clone, Copy)]
pub struct UnitPiece {
    pub x: i32,
    pub y: i32,
    /// Size as the chip has it: 1 to 4 cells each way.
    pub size: i32,
    /// The attribute word the game would write: tile, flips, palette, priority.
    pub attr: i32,
    /// The sprite object (its work RAM offset) the piece belongs to.
    pub object: i32,
}

/// A unit as the game would draw it: its pieces, front first.
pub struct UnitSprite {
    pub unit: i32,
    /// Its place (the sprite's centre), world pixels.
    pub x: i32,
    pub y: i32,
    pub pieces: Vec<UnitPiece>,
    /// The frames' ROM addresses: pictures copied into a shared place are told apart by them.
    pub frames: Vec<i32>,
}

/// The frame an object shows, by its ROM address.
pub fn frame_of(ram: &[u8], object: i32) -> i32 {
    ram.address(object + 8) & 0xffffff
}

/// The frames whose tiles the game copies into video memory when chosen (one shared place each),
/// with the tiles' ROM addresses each may take (one per step of an animation).
pub fn copied_sources(rom: &[u8]) -> HashMap<i32, HashSet<i32>> {
    let mut out: HashMap<i32, HashSet<i32>> = HashMap::new();
    for at in (0..PICTURE_ENTRIES).map(|i| PICTURE_TABLE + i * 8) {
        let (tiles, frame) = (rom.u32(at), rom.address(at + 4));
        if frame > 0 && tiles & 0x8000_0000 != 0 {
            out.entry(frame & 0xffffff).or_default().insert(tiles as i32 & 0xffffff);
        }
    }
    out
}

/// Tiles a copied frame takes: $9598 copies as many as its first piece has cells (the words to copy
/// from the table at $9610 by the piece's size byte, 16 a cell), to that piece's own tile.
pub fn copied_tile_count(rom: &[u8], frame: i32) -> i32 {
    let size = rom.u8(frame + 8);
    ((size >> 2 & 3) + 1) * ((size & 3) + 1)
}

/// The pieces of one sprite object's frame at (x, y), as $1088 makes them (no screen test).
fn object_pieces(rom: &[u8], ram: &[u8], object: i32, x: i32, y: i32) -> Option<Vec<UnitPiece>> {
    let frame = frame_of(ram, object);
    let count = rom.u16(frame) + 1;
    if frame < 0x200 || count > 16 || frame + 2 + count * 12 > rom.len() as i32 {
        return None;
    }
    let own = ram.u16(object + 6) & 0xf800;
    let piece = |k: i32| {
        let e = frame + 2 + k * 12;
        let piece = rom.u16(e + 8);
        let mut attr = piece & 0x9fff ^ own;
        if piece & 0x6000 != 0 {
            attr = attr & 0x9fff | piece;
        }
        UnitPiece { x: x + rom.s16(e + 10), y: y + rom.s16(e + 4), size: rom.u8(e + 6) & 15, attr, object }
    };
    Some((0..count).map(piece).collect())
}

/// An object of the game's drawing list that points at a unit's place.
#[derive(Clone, Copy)]
pub struct Drawn {
    pub object: i32,
    /// The unit's record number.
    pub unit: i32,
    flags: i32,
}

/// The objects on the game's drawing list that point at a unit's place, hidden ones left out. This is what the game
/// draws, so what is in play (a harvester whose record reads not live is still on it).
pub fn drawn_unit_objects(ram: &[u8]) -> Vec<Drawn> {
    let mut out = Vec::new();
    let mut o = ram.u16(DRAWN);
    for _ in 0..208 {
        if !(OBJECTS..=OBJECTS_END - OBJECT_BYTES).contains(&o) {
            break;
        }
        let (place, flags, object) = (ram.address(o), ram.u8(o + 7), o);
        o = ram.u16(o + 0xe);
        let rel = (place & 0xffff) - UNITS - 0xa;
        let unit = rel / UNIT_BYTES;
        let points = place >> 16 == 0xff && rel >= 0 && rel % UNIT_BYTES == 0 && unit < UNIT_RECORDS;
        if points && flags & 0xc0 == 0 && ram.u16(UNITS + unit * UNIT_BYTES) == unit {
            out.push(Drawn { object, unit, flags });
        }
    }
    out
}

/// Every unit's sprites the game draws, by their height on the ground. Others' units only on squares the player has
/// uncovered (the game hides them under the shroud) unless `shroud` is false; hidden objects left out.
pub fn unit_sprites(rom: &[u8], ram: &[u8], shroud: bool) -> Vec<UnitSprite> {
    let mine = ram.u16(PLAYER_HOUSE);
    let mut units: Vec<UnitSprite> = Vec::new();
    for Drawn { object, unit, flags } in drawn_unit_objects(ram) {
        let at = UNITS + unit * UNIT_BYTES;
        let n = units.iter().position(|s| s.unit == unit).unwrap_or_else(|| {
            let (x, y) = (ram.u16(at + 0xc) >> 3, ram.u16(at + 0xa) >> 3);
            units.push(UnitSprite { unit, x, y, pieces: Vec::new(), frames: Vec::new() });
            units.len() - 1
        });
        let s = &mut units[n];
        if shroud && ram.u8(at + UNIT_HOUSE) != mine && !uncovered(ram, s.x >> 5, s.y >> 5) {
            continue;
        }
        // Flag bit 2: the unit's shake, a pixel at most, from its byte +$72 through the table at $1164.
        let [dx, dy] = SHAKE[if flags & 4 != 0 { ram.u8(at + 0x72) as usize & 7 } else { 0 }];
        let Some(pieces) = object_pieces(rom, ram, object, s.x + dx, s.y + dy) else { continue };
        // The body (record +$10) behind, any other object (a turret) in front.
        let place = if ram.u16(at + 0x10) == object { (s.pieces.len(), s.frames.len()) } else { (0, 0) };
        s.pieces.splice(place.0..place.0, pieces);
        s.frames.insert(place.1, frame_of(ram, object));
    }
    units.retain(|s| !s.pieces.is_empty());
    units.sort_by_key(|s| (s.y, s.unit));
    units
}

/// A unit's picture: palette indices (0-63), 255 where nothing is drawn.
#[derive(Clone, PartialEq, Eq, Hash)]
pub struct UnitImage {
    pub width: i32,
    pub height: i32,
    pub pixels: Vec<u8>,
}

/// Draws a unit's pieces from the tiles in video memory, as the chip would, and gives the world pixel of its top left.
/// None when nothing of them is to be seen.
fn unit_image(vram: &[u8], pieces: &[UnitPiece]) -> Option<(i32, i32, UnitImage)> {
    let size = |p: &UnitPiece| ((p.size >> 2 & 3) * 8 + 8, (p.size & 3) * 8 + 8);
    let left = pieces.iter().map(|p| p.x).min()?;
    let top = pieces.iter().map(|p| p.y).min()?;
    let width = pieces.iter().map(|p| p.x + size(p).0).max()? - left;
    let height = pieces.iter().map(|p| p.y + size(p).1).max()? - top;
    let mut pixels = vec![CLEAR as u8; (width * height) as usize];
    let mut any = false;
    // The front piece last, over the others.
    for p in pieces.iter().rev() {
        let (pw, ph) = size(p);
        for py in 0..ph {
            let sy = if p.attr & 0x1000 != 0 { ph - 1 - py } else { py };
            for px in 0..pw {
                let sx = if p.attr & 0x800 != 0 { pw - 1 - px } else { px };
                // Sprite cells go down the columns first.
                let tile = p.attr + (sx >> 3) * (ph >> 3) + (sy >> 3) & 0x7ff;
                let pair = vram.u8((tile << 5) + ((sy & 7) << 2) + ((sx & 7) >> 1));
                let v = if sx & 1 != 0 { pair & 15 } else { pair >> 4 };
                if v != 0 {
                    pixels[((p.y - top + py) * width + p.x - left + px) as usize] = (p.attr >> 9 & 0x30 | v) as u8;
                    any = true;
                }
            }
        }
    }
    any.then_some((left, top, UnitImage { width, height, pixels }))
}

/// Units the console did not draw whole, for the margins round the picture whose top left is at world pixel `origin`.
/// `banked` gives, for an object whose picture the game copies into one shared place, the first tile in the scene's
/// own bank of the copy it last chose; without one the unit is left out. The first piece is in front. `view` is the
/// bigger picture (left, top, right, bottom), counted from the console's.
pub fn place_units(
    rom: &[u8],
    ram: &[u8],
    origin: (i32, i32),
    view: [i32; 4],
    copied: &HashMap<i32, HashSet<i32>>,
    mut banked: impl FnMut(i32) -> Option<i32>,
    extras: &mut Vec<Sprite>,
) {
    let mut list = unit_sprites(rom, ram, true);
    list.sort_by_key(|s| (-s.y, s.unit));
    let [left, top, right, bottom] = view;
    for s in list {
        // Every copied frame is one piece and the copy is exactly its tiles, so its first tile is the bank's.
        let place = |p: &UnitPiece| {
            let s = Sprite { x: p.x - origin.0, y: p.y - origin.1, size: p.size, attr: p.attr, bank: false };
            if !copied.contains_key(&frame_of(ram, p.object)) {
                return Some(s);
            }
            Some(Sprite { attr: p.attr & 0xf800 | banked(p.object)?, bank: true, ..s })
        };
        let Some(pieces) = s.pieces.iter().map(place).collect::<Option<Vec<_>>>() else { continue };
        extras.extend(pieces.into_iter().filter(|s| {
            let (x1, y1) = (s.x + s.width(), s.y + s.height());
            let seen = x1 >= left && y1 >= top && s.x <= right && s.y <= bottom;
            seen && !(s.x >= 0 && s.y >= 0 && x1 <= SCREEN_WIDTH && y1 <= SCREEN_HEIGHT)
        }));
    }
}

/// The units' pictures for the map: distinct images, where each stands, and the colours.
#[derive(Default)]
pub struct UnitsPicture {
    /// 64 colours as the chip has them.
    pub cram: Vec<u16>,
    pub images: Vec<UnitImage>,
    /// Top left in the map picture's pixels, and the image drawn there; back to front.
    pub places: Vec<(i32, i32, usize)>,
    /// Units left out: drawn as nothing, or with a picture the game copies into a shared place that another unit's
    /// picture may hold.
    pub missing: i32,
}

/// The units' pictures over the mission, whose top left is at world pixel `origin`.
pub fn units_picture(m: &Machine, origin: (i32, i32), copied: &HashMap<i32, HashSet<i32>>) -> UnitsPicture {
    // A copied picture is in video memory only if no other unit (seen or not) uses the same frame, which names one shared place.
    let mut users: HashMap<i32, i32> = HashMap::new();
    for f in unit_sprites(m.rom, m.ram, false).iter().flat_map(|s| &s.frames).filter(|f| copied.contains_key(f)) {
        *users.entry(*f).or_default() += 1;
    }
    let mut out = UnitsPicture { cram: m.vdp.cram.to_vec(), ..UnitsPicture::default() };
    let mut numbers = HashMap::new();
    for s in unit_sprites(m.rom, m.ram, true) {
        let shared = s.frames.iter().any(|f| users.get(f).is_some_and(|&n| n > 1));
        let image = if shared { None } else { unit_image(&m.vdp.vram[..], &s.pieces) };
        let Some((x, y, image)) = image.filter(|(_, _, i)| i.width <= 255 && i.height <= 255) else {
            out.missing += 1;
            continue;
        };
        let n = *numbers.entry(image.clone()).or_insert(out.images.len());
        if n == out.images.len() {
            out.images.push(image);
        }
        out.places.push((x - origin.0, y - origin.1, n));
    }
    out
}
