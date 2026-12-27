// SPDX-License-Identifier: GPL-3.0-only
//! The game's font and boxes in video memory. The font's first tile is $201 in flight and $556 in the starport; the game
//! keeps it in work RAM. From there on: a blank, the digits, the capitals, marks, and the corner, the top edge and one side
//! of a box, which are mirrored for the others. Letters are colour 2 on colour 1 of the last palette line, white on blue in
//! flight.
//!
//! The pages stand on the colour round the boxes, black, because a whole screen of their blue is hard on the eyes. The blue
//! is kept for the one main button.

use mdpages::gamestyle::StyleFacts;
use mdpages::ui::{Colour, Look};

const CORNER: u16 = 0x25;
const EDGE: u16 = 0x26;
const SIDE: u16 = 0x27;
const ACROSS: u16 = 0x800;
const DOWN: u16 = 0x1000;
const LINE: usize = 3;
const BACK: usize = 1;

fn letter(code: usize) -> Option<char> {
    Some(match code {
        1..=10 => (b'0' + code as u8 - 1) as char,
        11..=36 => (b'A' + code as u8 - 11) as char,
        0x28 => '!',
        0x29 => '+',
        0x2a => '=',
        0x2b => '-',
        0x2c => ':',
        0x2d => '?',
        0x2e => '%',
        0x2f => '#',
        0x32 => '.',
        0x33 => ',',
        0x38 => '(',
        0x39 => ')',
        0x3a => '\'',
        0x3b => ';',
        _ => return None,
    })
}

/// For a font whose blank is this tile.
pub fn facts(font: i32) -> StyleFacts {
    let f = font as u16;
    let left = [f + CORNER, f + EDGE, f + CORNER + ACROSS];
    StyleFacts {
        text: 2,
        back: BACK as u8,
        frame: Some([left[0], left[1], left[2], f + SIDE + ACROSS, f, f + SIDE, left[0] + DOWN, left[1] + DOWN, left[2] + DOWN]),
        accents: &[("screen", 0, 0), ("box", LINE, BACK)],
        accept: |look| accent(look, "screen") == Some([0, 0, 0, 255]),
        ..StyleFacts::new(font as usize, 0x3b, letter)
    }
}

fn accent(look: &Look, name: &str) -> Option<Colour> {
    look.accents.iter().find(|a| a.0 == name).map(|a| a.1)
}

/// The look as the pages wear it: on the screen's black, and with the capitals standing for the small letters, which the font
/// does not have.
pub fn worn(look: &Look) -> Look {
    let mut out = look.clone();
    let Some(screen) = accent(look, "screen") else { return out };
    for colour in out.palette.iter_mut().filter(|c| **c == look.back) {
        *colour = screen;
    }
    out.back = screen;
    let small = look.letters.iter().filter(|l| l.0.is_ascii_uppercase()).map(|l| (l.0.to_ascii_lowercase(), l.1));
    out.letters.extend(small);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn letters_stand_at_their_codes() {
        assert_eq!([letter(1), letter(10), letter(11), letter(36), letter(0x25)], [Some('0'), Some('9'), Some('A'), Some('Z'), None]);
    }
}
