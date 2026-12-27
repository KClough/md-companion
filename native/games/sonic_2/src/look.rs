// SPDX-License-Identifier: GPL-3.0-only
//! The game's look for the pages: the capitals of its title screen, white with a grey edge, on the darkest of Sonic's blues,
//! with the status display's yellow. The letters are the first 40 of 88 tiles packed in the Nemesis format. The yellow is
//! a colour of the levels' own palettes, here Emerald Hill's.

use mdpages::console::Bytes;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::Look;
use mdpages::unpack::nemesis;

const FONT: usize = 0x7c43a;
const PALETTE: usize = 0x29e2;
const HILL_PALETTE: usize = 0x2a22;
/// A letter for each tile; the two after `9` are a star and a copyright sign.
const LETTERS: &[u8] = b"0123456789  :.ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/// Where the letters are laid for the reader.
const TILE: usize = 0x100;

const FACTS: StyleFacts = StyleFacts {
    text: 6,
    back: 2,
    edges: &[7],
    shadows: &[0, 1],
    // The game draws no window: nine clear tiles.
    frame: Some([0; 9]),
    frame_line: Some(0),
    accents: &[("yellow", 1, 12), ("sky", 0, 4)],
    ..StyleFacts::new(TILE, LETTERS.len(), |code| Some(LETTERS[code - 1] as char).filter(|&c| c != ' '))
};

pub fn read(rom: &[u8]) -> Option<Look> {
    let font = nemesis(rom, FONT, 128)?;
    let mut vram = vec![0; 0x10000];
    vram[(TILE + 1) * 32..][..LETTERS.len() * 32].copy_from_slice(font.get(..LETTERS.len() * 32)?);
    let mut cram = [0; 64];
    for n in 0..16 {
        cram[n] = rom.u16(PALETTE + n * 2) as u16;
    }
    cram[28] = rom.u16(HILL_PALETTE + 24) as u16;
    let known = cram[0] == 0 && cram[6] == 0xeee && cram[2] != 0 && cram[28] != 0;
    read_from(&FACTS, &Source { vram: &vram, cram: &cram, reg: &[0; 24] }).filter(|_| known)
}
