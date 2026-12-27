// SPDX-License-Identifier: GPL-3.0-only
//! The status bar's look, read while a level is in play: its round letters, yellow on dark navy, and its purple band
//! with orange streaks. Tile $5B4 is a blank, $5B5 to $5CE the letters in one case, then question marks, . , ' - ! and
//! the digits. The band's nine tiles differ on each side, so they are named here.

use mdengine::vdp::Vdp;
use mdpages::gamestyle::{read, StyleFacts};
use mdpages::ui::{contrast, Look};
use mdpages::Kept;
use shared::lookwatch::LookWatch;

const FONT: usize = 0x5b4;
/// The character of each tile from the blank on; 0 where it is not one the pages use.
const CODES: &[u8] = b" ABCDEFGHIJKLMNOPQRSTUVWXYZ\0?\0\0.,'-!0123456789";

fn letter(code: usize) -> Option<char> {
    CODES.get(code).filter(|&&c| code > 0 && c != 0).map(|&c| c.into())
}

const FACTS: StyleFacts = StyleFacts {
    text: 9,
    back: 15,
    shadows: &[4, 6, 7, 10],
    frame: Some([0x596, 0x5b3, 0x597, 0x58f, 0x580, 0x58d, 0x59d, 0x59b, 0x59c]),
    frame_line: Some(0),
    accents: &[("purple", 0, 13), ("orange", 0, 5)],
    still_lines: &[0],
    capitals: true,
    // The menus put black behind the letters.
    accept: |look| contrast(look.text, look.back) >= 7.0,
    ..StyleFacts::new(FONT, CODES.len() - 1, letter)
};

/// The status bar's window stands at the bottom of the picture only in play.
fn status_bar(vdp: &Vdp) -> Option<Look> {
    if vdp.reg[18] == 0x97 { read(&FACTS, vdp) } else { None }
}

pub fn watch(kept: &Kept) -> LookWatch {
    LookWatch::new(kept, status_bar, u32::MAX, &[])
}
