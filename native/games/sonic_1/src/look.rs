// SPDX-License-Identifier: GPL-3.0-only
//! The game's look for the pages: the slanted capitals of its level select on the darkest of Sonic's blues, with the status
//! display's yellow. Both the letters, 41 tiles that are not packed, and Sonic's palette are read from the cartridge.

use mdpages::console::Bytes;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::Look;

const FONT: usize = 0x5f0;
const PALETTE: usize = 0x2380;
/// A letter for each tile; the two after `=` are arrows.
const LETTERS: &[u8] = b"0123456789$-=  YZABCDEFGHIJKLMNOPQRSTUVWX";
/// Where the letters are laid for the reader.
const TILE: usize = 0x100;

const FACTS: StyleFacts = StyleFacts {
    text: 6,
    back: 2,
    shadows: &[0],
    // The game draws no window: nine clear tiles.
    frame: Some([0; 9]),
    frame_line: Some(0),
    accents: &[("yellow", 0, 15), ("sky", 0, 4)],
    ..StyleFacts::new(TILE, LETTERS.len(), |code| Some(LETTERS[code - 1] as char).filter(|&c| c != ' '))
};

pub fn read(rom: &[u8]) -> Option<Look> {
    let font = rom.get(FONT..FONT + LETTERS.len() * 32)?;
    let mut vram = vec![0; 0x10000];
    for (to, letter) in vram[(TILE + 1) * 32..].chunks_exact_mut(32).zip(font.chunks_exact(32)) {
        // A letter stands in the lower six rows; one row higher it is on the line of the plain letters.
        to[..28].copy_from_slice(&letter[4..]);
    }
    let mut cram = [0; 64];
    for (n, colour) in cram[..16].iter_mut().enumerate() {
        *colour = rom.u16(PALETTE + n * 2) as u16;
    }
    let known = cram[0] == 0 && cram[6] == 0xeee && cram[15] != 0 && cram[2] != 0;
    read_from(&FACTS, &Source { vram: &vram, cram: &cram, reg: &[0; 24] }).filter(|_| known)
}
