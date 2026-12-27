// SPDX-License-Identifier: GPL-3.0-only
//! The game's look for the pages: the white capitals of the page of text it opens with, on black. They lie unpacked in the
//! cartridge, with that page's four palettes, in which the same letters are white, red, green and blue.

use mdpages::console::Bytes;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};

/// The tile of character 0; the letters begin at the space.
const FONT: usize = 0x27040 - b' ' as usize * 32;
const PALETTES: usize = 0x4b7ea;
/// Where the letters are laid for the reader.
const TILE: usize = 0x100;

const FACTS: StyleFacts = StyleFacts {
    text: 4,
    back: 7,
    // The grey shadow.
    shadows: &[6],
    // No window: nine clear tiles.
    frame: Some([0; 9]),
    frame_line: Some(0),
    accents: &[("grey", 0, 6), ("red", 1, 4), ("green", 2, 4), ("blue", 3, 4)],
    accept: |look| look.back[..3] == [0; 3] && contrast(look.text, look.back) >= 4.5,
    // '@' is a copyright sign.
    ..StyleFacts::new(TILE, b'Z' as usize, |code| Some(code as u8 as char).filter(|&c| c > ' ' && c != '@'))
};

pub fn read(rom: &[u8]) -> Option<Look> {
    let mut vram = vec![0; 0x10000];
    let letters = b' ' as usize * 32..(FACTS.last_code + 1) * 32;
    vram[TILE * 32..][letters.clone()].copy_from_slice(rom.get(FONT..)?.get(letters)?);
    let cram: [u16; 64] = std::array::from_fn(|n| rom.u16(PALETTES + n * 2) as u16);
    let known = cram.chunks(16).all(|line| line[7] == 0 && line[4] != 0);
    let look = read_from(&FACTS, &Source { vram: &vram, cram: &cram, reg: &[0; 24] })?;
    (known && (FACTS.accept)(&look)).then_some(look)
}
