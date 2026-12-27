// SPDX-License-Identifier: GPL-3.0-only
//! The look of Ecco the Dolphin and The Tides of Time: the white capitals of the level cards on the dark blue of the sea. The
//! font is compressed in the cartridge, and the games write other tiles over it in many levels. `LookWatch` then finds it on a
//! second console.

use crate::lookwatch::{LookWatch, Presses};
use mdengine::vdp::Vdp;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use mdpages::Kept;

const FONT: usize = 0x5c0;
const LAST: usize = 58;
const LINE: usize = 0;

/// Codes are those of ASCII less $20.
const FACTS: StyleFacts = StyleFacts {
    text: 4,
    back: 15,
    shadows: &[0],
    // The games draw no window: nine clear tiles.
    frame: Some([0x100; 9]),
    frame_line: Some(LINE),
    accents: &[("air", LINE, 8), ("health", LINE, 6), ("border", LINE, 9), ("deep", LINE, 14)],
    ..StyleFacts::new(FONT, LAST, |code| match code {
        1 | 2 | 7 | 10..=14 | 16..=26 | 31 | 33..=58 => char::from_u32(0x20 + code as u32),
        _ => None,
    })
};

fn read(vdp: &Vdp) -> Option<Look> {
    let mut vram = vec![0; 0x10000];
    let font = (FONT + 1) * 32..(FONT + 1 + LAST) * 32;
    vram[font.clone()].copy_from_slice(&vdp.vram[font]);
    read_from(&FACTS, &Source { vram: &vram, cram: &vdp.cram, reg: &[0; 24] }).filter(|l| contrast(l.text, l.back) >= 4.5)
}

pub fn watch(kept: &Kept, patience: u32, presses: Presses) -> LookWatch {
    LookWatch::new(kept, read, patience, presses)
}
