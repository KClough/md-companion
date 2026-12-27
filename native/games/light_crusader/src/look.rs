// SPDX-License-Identifier: GPL-3.0-only
//! The game's look for the pages: the white capitals of its menu screen on the blue of the status strip, inside the
//! strip's red and gold bevel; and for a deal in a shop the black window in a gold rope that people talk in.
//!
//! The font stays in video memory all through play, a tile for each character on palette line 0: tiles $7D4 to $7DD hold
//! the digits, $7DE to $7F7 the capitals, then '.', ',', '!', '?', a raised dot (left out), ':', '"' and an apostrophe at
//! $7FF.
//!
//! The frame is the strip at the top of the play screen: tile $6C0 its corners and joins, $6C1 the top edge, $6C2 the
//! sides, $6C3 the fill and $6C5 the bottom. The game lays the same tiles unmirrored at both ends. The colours 1 to 9 of
//! line 0 held still in every room measured; 10 to 14 change from room to room and are not used.
//!
//! The talk window is drawn with sprites, whose tiles stay in video memory too: $798 the corner, $790 the rope across,
//! $794 the rope down, on palette line 2, whose colour 15 is black. Its own letters are drawn as pictures, so the pages
//! keep the menu's.

use crate::status::in_play;
use mdpages::gamestyle::{StyleFacts, StyleWatch};
use mdpages::ui::Look;
use mdpages::Console;

fn letter(code: usize) -> Option<char> {
    let c = match code {
        1..=10 => b'0' + (code - 1) as u8,
        11..=36 => b'A' + (code - 11) as u8,
        _ => *b".,!?\0:\"'".get(code.checked_sub(37)?)?,
    };
    (c != 0).then_some(c as char)
}

const STRIP: StyleFacts = StyleFacts {
    text: 1,
    back: 8,
    shadows: &[0],
    frame: Some([0x6c0, 0x6c1, 0x6c0, 0x6c2, 0x6c3, 0x6c2, 0x6c5, 0x6c5, 0x6c5]),
    frame_line: Some(0),
    // The strip's bevel, the life orbs' sky blue, and its lighter blue for a heading's band.
    accents: &[("gold", 0, 2), ("orange", 0, 3), ("red", 0, 4), ("sky", 0, 5), ("band", 0, 7)],
    still_lines: &[0],
    accept: is_strip,
    ..StyleFacts::new(0x7d3, 0x2c, letter)
};

const WINDOW: StyleFacts = StyleFacts {
    back: 15,
    frame: Some([0x798, 0x790, 0xf98, 0x794, 0, 0xf94, 0x1798, 0x1790, 0x1f98]),
    frame_line: Some(2),
    accents: &[("gold", 0, 2), ("orange", 0, 3), ("red", 0, 4), ("sky", 0, 5), ("band", 2, 11)],
    still_lines: &[2],
    accept: |look| look.back[..3] == [0; 3],
    ..STRIP
};

/// On dark blue: anything else is a fade.
fn is_strip(look: &Look) -> bool {
    let [r, g, b, _] = look.back;
    b > r && b > g && (0x44..=0xaa).contains(&b)
}

#[derive(Default)]
pub struct Watch {
    strip: StyleWatch,
    window: StyleWatch,
}

impl Watch {
    /// Only in play: a screen before it has other tiles in these places.
    pub fn after_frame(&mut self, c: &Console) {
        if in_play(c.ram) {
            self.strip.after_frame(&STRIP, c);
            self.window.after_frame(&WINDOW, c);
        }
    }

    /// `deal`: with a shop or a trader.
    pub fn look(&self, deal: bool) -> Option<&Look> {
        self.window.look().filter(|_| deal).or(self.strip.look())
    }
}
