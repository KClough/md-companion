// SPDX-License-Identifier: GPL-3.0-only
//! The game's own letters, box and colours, from the running console. One 8 by 8 alphabet stays in video memory from
//! tile $780, in colour 2 of palette line 0 with a dark shade on black; the capitals stand on the seventh row of their
//! tile and the small letters on the eighth. Every box is the corner, top and side tiles $7CA to $7CC, mirrored.

use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use mdpages::Console;

const LIVE: usize = 0x780;
const FONT: usize = 0x100;
const LOWER: usize = 0x80;
const FILL: usize = 0x2f0;
const CORNER: u16 = 0x7ca;
const TOP: u16 = 0x7cb;
const SIDE: u16 = 0x7cc;
/// Tile $780 + n is code n + 1.
const SMALL_A: usize = 0x30;
const SMALL_Z: usize = 0x49;

fn letter(code: usize) -> Option<char> {
    let n = code.checked_sub(1)?;
    let ascii = |from: u8, i: usize| Some(char::from(from + i as u8));
    match n {
        0..=9 => ascii(b'0', n),
        0x10..=0x29 => ascii(b'A', n - 0x10),
        SMALL_A..=SMALL_Z => ascii(b'a', n - SMALL_A),
        0x0a => Some('!'),
        0x0b => Some('?'),
        0x0c => Some('/'),
        0x0f => Some(':'),
        0x2e => Some('\''),
        0x2f => Some('.'),
        _ => None,
    }
}

/// Two rows under the line for the letters the game keeps without a tail (bit 7 the leftmost dot).
fn tail(letter: char) -> Option<[u8; 2]> {
    match letter {
        'g' => Some([0x06, 0x7c]),
        'j' => Some([0x18, 0x70]),
        'p' => Some([0xc0, 0xc0]),
        'q' => Some([0x06, 0x06]),
        'y' => Some([0x30, 0xe0]),
        _ => None,
    }
}

const FACTS: StyleFacts = StyleFacts {
    lower_tile: Some(LOWER),
    text: 2,
    back: 1,
    shadows: &[14],
    frame: Some([
        CORNER,
        TOP,
        CORNER | 0x800,
        SIDE,
        FILL as u16,
        SIDE | 0x800,
        CORNER | 0x1000,
        TOP | 0x1000,
        CORNER | 0x1800,
    ]),
    frame_line: Some(0),
    // The dark green of the picture's own frame and the orange of its bars.
    accents: &[("window", 0, 14), ("bar", 0, 6)],
    ..StyleFacts::new(FONT, SMALL_Z + 1, letter)
};

/// The console's letters and box laid out for the shared reader, two tiles tall: the capitals a row lower than they
/// are kept, so that both kinds stand on one line, and the tails the game's own g, j, p, q and y do not have.
fn tiles(live: &[u8]) -> Vec<u8> {
    let mut vram = vec![0; 0x10000];
    vram[FONT * 32..(FONT + 2 * LOWER) * 32].fill(0x11);
    vram[FILL * 32..(FILL + 1) * 32].fill(0x11);
    let boxes = usize::from(CORNER) * 32..(usize::from(SIDE) + 1) * 32;
    vram[boxes.clone()].copy_from_slice(&live[boxes]);
    for n in 0..=SMALL_Z {
        let from = (LIVE + n) * 32;
        let to = (FONT + n + 1) * 32;
        if n >= SMALL_A {
            vram[to..to + 32].copy_from_slice(&live[from..from + 32]);
        } else {
            vram[to + 4..to + 32].copy_from_slice(&live[from..from + 28]);
        }
        for (row, bits) in letter(n + 1).and_then(tail).into_iter().flatten().enumerate() {
            let at = to + LOWER * 32 + 4 * row;
            for x in (0..8).filter(|x| bits & (0x80 >> x) != 0) {
                vram[at + (x >> 1)] ^= if x & 1 != 0 { 0x03 } else { 0x30 };
            }
        }
    }
    vram
}

/// White on black, as every box has it: not a fade.
fn fits(look: &Look) -> bool {
    look.back == [0, 0, 0, 255] && contrast(look.text, look.back) >= 10.0
}

#[derive(Default)]
pub struct Watch {
    colours: [u16; 16],
    pub look: Option<Look>,
}

impl Watch {
    /// Looks every half second, once the colours hold still. True when the look is another.
    pub fn after_frame(&mut self, c: &Console) -> bool {
        if c.frame % 30 != 0 {
            return false;
        }
        let colours: [u16; 16] = std::array::from_fn(|i| c.vdp.cram[i]);
        if std::mem::replace(&mut self.colours, colours) != colours {
            return false;
        }
        let vram = tiles(&c.vdp.vram[..]);
        let source = Source { vram: &vram, cram: &c.vdp.cram, reg: &c.vdp.reg[..] };
        let Some(look) = read_from(&FACTS, &source).filter(fits) else { return false };
        std::mem::replace(&mut self.look, Some(look)) != self.look
    }
}
