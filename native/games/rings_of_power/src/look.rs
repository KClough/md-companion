// SPDX-License-Identifier: GPL-3.0-only
//! The game's own look for the pages: the lettering of its side menu, read from the running console, in light letters on
//! the dark brown of the menu's palette line. The menu itself writes black on a dusty rose stone, 5.7 to 1: too little for
//! figures read at a glance on a small screen, so the rose is kept for lines and outlines.
//!
//! The font stays in video memory from the start of play: code c is ASCII c at tile $114 + c, so the space is tile $134
//! (all see-through) and 'A' is tile $155. Each letter is colour 1 on see-through 0; the lower case is drawn as small
//! capitals. Codes $7C and up are pictures. The tiles are not in the cartridge unpacked.
//!
//! The menu's text is drawn on the window plane in palette line 1 (its headings in line 2, the same black), over plane B's
//! stone, whose plain tile is colour 12 of line 1. The menu has no box round it, so buttons have a plain outline. From it
//! come the white of its marked row (line 2, colour 15), the yellow for headings and power, and the red of its upper bar
//! for health. Lines 1 and 2 hold still; line 0 darkens at night.

use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Colour, Look};
use mdpages::Console;

const FONT_TILE: usize = 0x114;
const LAST_CODE: usize = 0x7a;
const SPACE: u16 = 0x134;
const LINE: usize = 1;

const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 12,
    shadows: &[0],
    frame: Some([SPACE; 9]),
    frame_line: Some(LINE),
    accents: &[("bark", LINE, 4), ("stone", LINE, 12), ("yellow", LINE, 15), ("red", 2, 3)],
    ..StyleFacts::new(FONT_TILE, LAST_CODE, |code| if code > 0x20 { char::from_u32(code as u32) } else { None })
};

/// Two marks the pages use that the menu's font lacks.
const MARKS: [(char, [u8; 8]); 2] = [('→', [0, 0x08, 0x0c, 0xfe, 0xfe, 0x0c, 0x08, 0]), ('✓', [0, 0x03, 0x06, 0xcc, 0xd8, 0x70, 0x20, 0])];

fn accent(look: &Look, name: &str) -> Option<Colour> {
    look.accents.iter().find(|a| a.0 == name).map(|a| a.1)
}

/// The look with the menu's marked white for its letters, on its brown; none in a fade.
fn read(c: &Console) -> Option<Look> {
    let mut cram = c.vdp.cram;
    cram[LINE * 16 + 1] = cram[2 * 16 + 15];
    let look = read_from(&FACTS, &Source { vram: &c.vdp.vram[..], cram: &cram, reg: &c.vdp.reg[..] })?;
    let bark = accent(&look, "bark")?;
    let fits = look.back != [0, 0, 0, 255] && contrast(look.text, bark) >= 9.0;
    let mut letters = look.letters;
    letters.extend(MARKS.map(|(mark, rows)| (mark, std::array::from_fn(|i| rows.get(i).copied().unwrap_or(0)))));
    fits.then_some(Look { back: bark, letters, ..look })
}

/// Frames from one look at the console to the next.
const EVERY: u64 = 30;

/// Keeps the last look read while the colours held still.
#[derive(Default)]
pub struct Watch {
    colours: Vec<u16>,
    pub look: Option<Look>,
}

impl Watch {
    pub fn after_frame(&mut self, c: &Console) {
        if c.frame % EVERY != 0 {
            return;
        }
        if self.colours == c.vdp.cram[..] {
            self.look = read(c).or(self.look.take());
        }
        self.colours = c.vdp.cram.to_vec();
    }
}
