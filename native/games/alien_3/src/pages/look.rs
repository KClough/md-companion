// SPDX-License-Identifier: GPL-3.0-only
//! The look of the options screen. Its capitals stay in video memory through play: code c at tile $760 + c (ASCII), colour 1
//! of the last palette line on nothing. "!" is left out: play uses its tile again.

use crate::level::Level;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use mdpages::Console;

const FONT: usize = 0x760;
const LAST: usize = 0x5a;
const LINE: usize = 3;

const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 0,
    // One stray pixel each in "0" and "5".
    shadows: &[5, 12],
    // The screen has no box: nine empty tiles.
    frame: Some([0; 9]),
    frame_line: Some(LINE),
    ..StyleFacts::new(FONT, LAST, |code| if code >= 0x22 { char::from_u32(code as u32) } else { None })
};

/// From the letters alone, so that the tiles of the box are empty.
fn read(c: &Console) -> Option<Look> {
    let mut vram = vec![0; 0x10000];
    let letters = (FONT + 1) * 32..(FONT + 1 + LAST) * 32;
    vram[letters.clone()].copy_from_slice(&c.vdp.vram[letters]);
    let mut look = read_from(&FACTS, &Source { vram: &vram, cram: &c.vdp.cram, reg: &[0; 24] })?;
    if look.back[..3] != [0; 3] || contrast(look.text, look.back) < 4.5 {
        return None;
    }
    // Signs the game has no letter for are all the same cross. Without it they come from the plain letters.
    let cross = look.letters.iter().find(|l| l.0 == '&').map(|l| l.1);
    look.letters.retain(|l| Some(l.1) != cross);
    // Capitals stand for the small letters too.
    let small: Vec<_> = look.letters.iter().filter(|l| l.0.is_ascii_uppercase()).map(|l| (l.0.to_ascii_lowercase(), l.1)).collect();
    look.letters.extend(small);
    Some(look)
}

/// Frames from one reading to the next.
const EVERY: u64 = 30;

/// A level fades in, so a look counts once two readings in a row are the same.
#[derive(Default)]
pub struct LookWatch {
    last: Option<Look>,
    look: Option<Look>,
}

impl LookWatch {
    pub fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    pub fn after_frame(&mut self, c: &Console) {
        if c.frame % EVERY != 0 || Level::read(c.rom, c.ram).is_none() {
            return;
        }
        let look = read(c);
        if look.is_some() && look == self.last && look != self.look {
            self.look.clone_from(&look);
        }
        self.last = look;
    }
}
