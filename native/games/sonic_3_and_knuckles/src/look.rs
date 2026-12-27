// SPDX-License-Identifier: GPL-3.0-only
//! The game's look for the pages: the capitals of its sound test, white with a grey edge, on that menu's blue. The letters are
//! the first 40 of 88 tiles packed in the Nemesis format.

use mdpages::console::Bytes;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::Look;
use mdpages::unpack::nemesis;

const FONT: usize = 0xca5e0;
const FONT_TILES: usize = 88;
const PALETTE: usize = 0xa8a7c;
/// A letter for each tile; the one after `*` is a copyright sign.
const LETTERS: &[u8] = b"0123456789* :.ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/// Where the letters are laid for the reader.
const TILE: usize = 0x100;

const FACTS: StyleFacts = StyleFacts {
    text: 6,
    back: 0,
    edges: &[7],
    shadows: &[1],
    // The game draws no window: nine clear tiles.
    frame: Some([0; 9]),
    frame_line: Some(0),
    accents: &[("gold", 0, 14), ("sky", 0, 4), ("orange", 0, 15)],
    ..StyleFacts::new(TILE, LETTERS.len(), |code| Some(LETTERS[code - 1] as char).filter(|&c| c != ' '))
};

pub fn read(rom: &[u8]) -> Option<Look> {
    if rom.u16(FONT) as usize != FONT_TILES {
        return None;
    }
    let font = nemesis(rom, FONT, FONT_TILES)?;
    let mut vram = vec![0; 0x10000];
    vram[(TILE + 1) * 32..][..LETTERS.len() * 32].copy_from_slice(font.get(..LETTERS.len() * 32)?);
    let mut cram = [0; 64];
    for (n, colour) in cram[..16].iter_mut().enumerate() {
        *colour = rom.u16(PALETTE + n * 2) as u16;
    }
    let known = cram[1] == 0 && cram[6] == 0xeee && cram[7] == 0xaaa;
    read_from(&FACTS, &Source { vram: &vram, cram: &cram, reg: &[0; 24] }).filter(|_| known)
}
