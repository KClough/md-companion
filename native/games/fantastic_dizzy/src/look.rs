// SPDX-License-Identifier: GPL-3.0-only
//! The game's look for the pages: the dark brown letters of its story card and inventory on the light tan of the parchment,
//! and the figures of the strip under the picture.
//!
//! The letters are 8 by 16 dots on plane A in palette line 1: glyph g is tile [$FF8058] + g, 40 more for the capitals, with
//! its lower half 40 tiles on. The table at $5626 has the glyph of each character from the space on. Of the figures the
//! font has only 1, 3 and 9, so all ten are those of the strip, tiles $780 to $789. The letters are in video memory only
//! while a page of text shows, and the figures only in play, so a second console runs through both. There is no frame.

use crate::area::IN_PLAY;
use mdengine::genesis::Genesis;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use mdpages::{Console, Kept};
use shared::blind::{self, Blind};
use shared::Bytes;

const FONT: i32 = 0x8058;
const GLYPHS: usize = 0x5626 - 0x20;
const FIGURES: usize = 0x780;
/// Where the look is laid out for the shared reader, in tiles of a video memory of its own: at each character's code.
const LETTERS: usize = 0x200;
const LOWER: usize = 0x80;
/// The code that the curly apostrophe gets here.
const CURLY: usize = 0x7b;

fn letter(code: usize) -> Option<char> {
    let c = char::from(code as u8);
    if code == CURLY { Some('’') } else { (c.is_ascii_alphanumeric() || ",.!'?".contains(c)).then_some(c) }
}

const FACTS: StyleFacts = StyleFacts {
    lower_tile: Some(LOWER),
    text: 3,
    back: 9,
    edges: &[4, 6],
    shadows: &[0],
    frame: Some([0x100; 9]),
    frame_line: Some(1),
    // The boxes of the inventory.
    accents: &[("box", 1, 6)],
    ..StyleFacts::new(LETTERS, CURLY, letter)
};

/// When the second console holds Start, for 8 frames each, and when it has the letters and the figures.
const STARTS: [u64; 4] = [300, 504, 708, 912];
const START: u32 = 1 << 7;
const LETTERS_AT: u64 = 450;
const FIGURES_AT: u64 = 1250;
/// Frames of the second console to one of the player's.
const PACE: usize = 4;

pub struct LookWatch {
    look: Option<Look>,
    second: Option<Box<Genesis<Blind>>>,
    /// Video memory laid out for the reader, with the letters, and the colours of that moment.
    laid: Option<(Vec<u8>, [u16; 64])>,
    done: bool,
}

impl LookWatch {
    /// A look kept from an earlier run makes the second console unnecessary.
    pub fn new(kept: &Kept) -> LookWatch {
        LookWatch { look: None, second: None, laid: None, done: kept.get("look").is_some() }
    }

    pub fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    pub fn after_frame(&mut self, c: &Console) {
        if self.done {
            return;
        }
        let second = self.second.get_or_insert_with(|| blind::console(c.rom));
        for _ in 0..PACE {
            let starts = STARTS.iter().any(|&at| (at..at + 8).contains(&second.frame));
            second.set_buttons(0, if starts { START } else { 0 });
            blind::run_frame(second);
            let (ram, vdp) = (&second.board.mem.ram[..], &second.board.vdp);
            if second.frame == LETTERS_AT {
                self.laid = letters(c.rom, &vdp.vram[..], ram.u16(FONT) as usize).map(|laid| (laid, vdp.cram));
            }
            if second.frame >= FIGURES_AT {
                let laid = self.laid.take().filter(|_| ram.u8(IN_PLAY) == 1);
                self.look = laid.and_then(|(laid, cram)| read(laid, &cram, &vdp.vram[..]));
                (self.second, self.done) = (None, true);
                return;
            }
        }
    }
}

/// Lays out the letters of a page of text whose font begins at tile `font`.
fn letters(rom: &[u8], vram: &[u8], font: usize) -> Option<Vec<u8>> {
    let glyph = |code: usize| usize::from(rom.get(GLYPHS + code).copied().unwrap_or(0xff));
    if font == 0 || glyph(0x41) != 40 || glyph(0x61) != 0 {
        return None;
    }
    let mut laid = vec![0; 0x10000];
    for code in (1..=CURLY).filter(|&code| letter(code).is_some_and(|c| !c.is_ascii_digit())) {
        let g = glyph(if code == CURLY { 0x27 } else { code });
        let top = font + g + if g >= 40 { 40 } else { 0 };
        for (half, tile) in [top, top + 40].into_iter().enumerate() {
            let to = (LETTERS + code + half * LOWER) * 32;
            laid[to..to + 32].copy_from_slice(vram.get(tile * 32..)?.get(..32)?);
        }
    }
    Some(laid)
}

/// The look, with the figures out of the video memory of play: their own colour alone, without the plate behind them, and
/// a row lower, on the letters' line.
fn read(mut laid: Vec<u8>, cram: &[u16; 64], vram: &[u8]) -> Option<Look> {
    for figure in 0..10 {
        let (from, to) = ((FIGURES + figure) * 32, (LETTERS + 0x30 + figure) * 32 + 4);
        for i in 0..28 {
            let two = vram[from + i];
            laid[to + i] = if two >> 4 == 3 { 0x30 } else { 0 } | if two & 15 == 3 { 3 } else { 0 };
        }
    }
    let look = read_from(&FACTS, &Source { vram: &laid, cram, reg: &[0; 24] })?;
    (contrast(look.text, look.back) >= 4.5).then_some(look)
}
