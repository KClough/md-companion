// SPDX-License-Identifier: GPL-3.0-only
//! The game's look for the pages.
//!
//! The game keeps no font in video memory: it draws each line of text as it is needed, from 96 letters packed in the
//! cartridge, character codes $20 to $7F. They are unpacked by the game's own routine. In a letter colour 15 is the face,
//! 13 the shaded side of each stroke, 14 the outline and 0 clear. The colours are palette line 0, which is the same in every
//! room and lies plain in the cartridge.
//!
//! The text is written straight over the picture, without a window. So the pages have no frame: they are the outline's
//! black with the white letters, and with the red, blue and gold of the bars.

use crate::bench::Bench;
use crate::builds::Build;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::Look;
use shared::Bytes;

const LETTERS: usize = 96;
/// Where the look is laid out for the reader: the tiles of the letters, and a full one for the frame.
const FONT_TILE: usize = 0x100;
const FULL_TILE: usize = 0x200;

const FACTS: StyleFacts = StyleFacts {
    edges: &[13],
    shadows: &[0],
    frame: Some([FULL_TILE as u16; 9]),
    frame_line: Some(0),
    accents: &[("health", 0, 2), ("spirit", 0, 6), ("gold", 0, 4)],
    ..StyleFacts::new(FONT_TILE, 0x5e, |code| char::from_u32(0x20 + code as u32))
};

/// The letters' tiles, 32 bytes each.
fn font(rom: &[u8], build: &Build) -> Option<Vec<u8>> {
    const TO: usize = 0x2fa8;
    let mut bench = Bench::new(rom.to_vec());
    bench.cpu.r[8] = build.font[1] as u32;
    bench.cpu.r[9] = 0xffff_0000 | TO as u32;
    let done = bench.run(build.unpack as u32, 0x0afc, 100_000) && bench.cpu.r[9] as usize & 0xffff == TO + LETTERS * 32;
    let mut font = done.then(|| bench.memory.ram[TO..TO + LETTERS * 32].to_vec())?;
    if build.version == "Spain" {
        // An accented letter stands for the apostrophe there. It is made from the comma's three lowest lines.
        let tile = |letter: u8| usize::from(letter - 0x20) * 32;
        font[tile(b'\'')..][..32].fill(FACTS.back * 0x11);
        font.copy_within(tile(b',') + 20..tile(b',') + 32, tile(b'\''));
    }
    Some(font)
}

pub fn read(rom: &[u8]) -> Option<Look> {
    let build = Build::of(rom)?;
    let mut cram = [0; 64];
    for (i, colour) in cram[..16].iter_mut().enumerate() {
        *colour = rom.u16(build.palette + i as i32 * 2) as u16;
        // A word of colour has nothing else in it.
        if *colour & 0xf111 != 0 {
            return None;
        }
    }
    let mut vram = vec![0; 0x10000];
    vram[FONT_TILE * 32..][..LETTERS * 32].copy_from_slice(&font(rom, build)?);
    vram[FULL_TILE * 32..][..32].fill(FACTS.back * 0x11);
    read_from(&FACTS, &Source { vram: &vram, cram: &cram, reg: &[0; 24] })
}
