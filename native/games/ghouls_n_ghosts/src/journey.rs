// SPDX-License-Identifier: GPL-3.0-only
//! The journey map the game pans over before a stage and after a life is lost ($6654), read from the cartridge: its tiles
//! (packed at $4C786), the four rectangles of them laid on a plane ($4C1BA), its line of colours, and the place of the
//! marker for each stage and half ($4B30, read by $4AB2).

use crate::code::Code;
use mdpages::ui::Colour;
use mdpages::unpack::nemesis;
use shared::Bytes;

const ART_AT: usize = 0x4c786;
const ART_TILES: usize = 173;
const TABLE_AT: i32 = 0x4c1ba;
/// The rectangles: each one's columns, rows and place on the plane, as the chip addresses it from $2000.
const RECTANGLES: [[i32; 3]; 4] = [[16, 3, 0x0f04], [15, 3, 0x0e24], [14, 7, 0x0a42], [29, 19, 0x045e]];
const STAGES: i32 = 6;
/// The marker: four tiles of the map's own, in the status display's line.
const MARKER: i32 = 0xa4;

/// The picture: as far as the way reaches, and its rows. The way lies between lines 24 and 184.
pub const WIDE: i32 = 624;
pub const HIGH: i32 = 192;
pub const MARK: i32 = 16;

pub struct Journey {
    pub picture: Vec<Colour>,
    pub marker: Vec<Colour>,
    /// The marker's top left corner on the picture, for stage * 2 + half.
    pub marks: Vec<Option<(i32, i32)>>,
}

/// One entry of the chip's drawn at `x`, `y` of a picture `wide` across; colour 0 leaves what was there.
fn tile(art: &[u8], colours: &[Colour], to: &mut [Colour], wide: i32, entry: i32, (x, y): (i32, i32)) {
    for p in 0..64 {
        let across = if entry & 0x800 != 0 { 7 - (p & 7) } else { p & 7 };
        let down = if entry & 0x1000 != 0 { 7 - (p >> 3) } else { p >> 3 };
        let byte = art.u8((entry & 0x7ff) * 32 + down * 4 + (across >> 1));
        let colour = if across & 1 != 0 { byte & 15 } else { byte >> 4 };
        let at = ((y + (p >> 3)) * wide + x + (p & 7)) as usize;
        if let Some(dot) = to.get_mut(at).filter(|_| colour != 0) {
            *dot = colours[colour as usize];
        }
    }
}

fn line(rom: &[u8], at: i32) -> [Colour; 16] {
    std::array::from_fn(|i| match i {
        0 => [0, 0, 0, 255],
        _ => {
            let w = rom.u16(at + (i as i32 - 1) * 2);
            let part = |shift: i32| (((w >> shift) & 7) * 36) as u8;
            [part(1), part(5), part(9), 255]
        }
    })
}

pub fn read(rom: &[u8], code: &Code) -> Option<Journey> {
    let art = nemesis(rom, ART_AT, ART_TILES)?;
    if art.len() != ART_TILES * 32 {
        return None;
    }
    let (marking, map) = (line(rom, code.hud_colours), line(rom, code.map_colours));
    let mut picture = vec![[0, 0, 0, 255]; (WIDE * HIGH) as usize];
    let mut at = TABLE_AT;
    for [across, down, place] in RECTANGLES {
        for y in 0..down {
            for x in 0..across {
                let entry = rom.u16(at);
                // Every entry is in the map's line of colours and one of the map's tiles.
                if entry >> 13 != 3 || (entry & 0x7ff) as usize >= ART_TILES {
                    return None;
                }
                let to = (((place & 0xff) >> 1) * 8 + x * 8, ((place >> 8) + y) * 8);
                tile(&art, &map, &mut picture, WIDE, entry, to);
                at += 2;
            }
        }
    }
    let mut marker = vec![[0; 4]; (MARK * MARK) as usize];
    // A sprite of two by two tiles runs down its columns.
    for i in 0..4 {
        tile(&art, &marking, &mut marker, MARK, MARKER + i, ((i >> 1) * 8, (i & 1) * 8));
    }
    // The table counts 16 to the right of the picture's place and 40 above it.
    let marks = (0..STAGES * 2)
        .map(|n| {
            let x = rom.u16(code.marks + n * 4);
            (x != 0).then(|| (x - 16, rom.u16(code.marks + n * 4 + 2) + 40))
        })
        .collect();
    Some(Journey { picture, marker, marks })
}
