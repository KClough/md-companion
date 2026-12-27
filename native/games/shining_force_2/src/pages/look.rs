// SPDX-License-Identifier: GPL-3.0-only
//! Where the game's window font, frame and colours are in video memory, where they stay from power-on:
//! - ASCII '!' to '_' from tile $021, small letters from $081, in white on royal blue ($066 to $080 hold an orange copy);
//! - the window: corner $060, top $061, side $070, each mirrored for the other sides, and $020 plain blue, on palette line 2.

use mdpages::gamestyle::StyleFacts;
use mdpages::ui::Look;

const CORNER: u16 = 0x060;
const TOP: u16 = 0x061;
const SIDE: u16 = 0x070;
const FILL: u16 = 0x020;
const ACROSS: u16 = 0x0800;
const DOWN: u16 = 0x1000;

pub const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 15,
    frame: Some([CORNER, TOP, CORNER | ACROSS, SIDE, FILL, SIDE | ACROSS, CORNER | DOWN, TOP | DOWN, CORNER | ACROSS | DOWN]),
    frame_line: Some(2),
    accents: &[("gold", 2, 11), ("bronze", 2, 12), ("orange", 2, 7), ("sky", 2, 6), ("black", 2, 2)],
    accept: gold_rimmed,
    ..StyleFacts::new(FILL as usize, 0x7a, letter)
};

fn letter(code: usize) -> Option<char> {
    match code {
        0x01..=0x3f => Some((0x20 + code as u8) as char),
        0x61..=0x7a => Some(code as u8 as char),
        _ => None,
    }
}

/// True for the golden frame round royal blue, false for another screen's graphics in the same tiles.
fn gold_rimmed(look: &Look) -> bool {
    let [r, g, b, _] = look.back;
    let tile = |n: usize| (0..64).map(move |i| look.frame[(n / 3 * 8 + i / 8) * 24 + n % 3 * 8 + i % 8]);
    let rim = |n: usize| tile(n).all(|c| matches!(c, 0 | 1 | 2 | 11 | 12 | 15)) && tile(n).any(|c| c == 11);
    b > r && b > g && (0..9).all(|n| if n == 4 { tile(n).all(|c| c == 15) } else { rim(n) })
}
