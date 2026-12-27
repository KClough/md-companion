// SPDX-License-Identifier: GPL-3.0-only
//! The map of a stage's part in the game's own art, made while that art is loaded, and the look of the strip at the top.

use crate::map::{ground, part_of};
use crate::wideview::{playing, stage_row};
use mdpages::artmap::Facts;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use mdpages::Console;

pub struct Land;

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        ground(c.ram).map_or(String::new(), |g| g.key)
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        ground(c.ram).map(|g| [g.width as usize, g.height as usize])
    }

    /// Also in the places where widescreen keeps the console's width.
    fn in_play(&mut self, c: &Console) -> bool {
        playing(c.ram) && part_of(c.ram).is_some()
    }

    fn colours(&self, _c: &Console) -> u32 {
        0
    }

    /// The ground alone, one entry for both planes: what lies behind it moves at a speed of its own.
    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        let Some((all, n)) = part_of(c.ram) else { return 0 };
        let mut entry = [0];
        stage_row(c.ram, x + all[n].left * 32, y + all[n].top * 32, &mut entry);
        entry[0] as u16
    }
}

/// The strip has no frame: its own fill stands on every side.
const FILL: usize = 0x700;
const FACTS: StyleFacts = StyleFacts {
    back: 8,
    shadows: &[7],
    frame: Some([FILL as u16; 9]),
    frame_line: Some(3),
    ..StyleFacts::new(0x5df, 38, |code| match code {
        1..=26 => Some((b'A' + code as u8 - 1) as char),
        27 => Some('?'),
        28 => Some('!'),
        29..=38 => Some((b'0' + code as u8 - 29) as char),
        _ => None,
    })
};

/// The letters of the prompt to join, in the cartridge: with two players the prompt is not there.
const PROMPT: usize = 0xd5c1e;
/// The strip's figures and its fill, in video memory.
const FIGURES: usize = 0x7ed;
const STRIP: usize = 0x7eb;
/// Colours of the strip's palette line.
const STRIP_BLUE: usize = 7;
const QUIET: usize = 14;

/// The two ranges side by side, as the letters are read.
fn read(c: &Console) -> Option<Look> {
    let from = |tile: usize, count: usize| &c.vdp.vram[tile * 32..][..count * 32];
    let mut vram = vec![0; 0x10000];
    let mut lay = |tile: usize, dots: &[u8]| vram[tile * 32..][..dots.len()].copy_from_slice(dots);
    lay(0x5e0, c.rom.get(PROMPT..)?.get(..28 * 32)?);
    lay(0x5fc, from(FIGURES, 10));
    lay(FILL, from(STRIP, 1));
    let look = read_from(&FACTS, &Source { vram: &vram, cram: &c.vdp.cram, reg: &[0; 24] })?;
    Some(calm(look))
}

/// The strip's blue is too bright for a whole screen. Its place takes the quiet blue of the same palette line, and the
/// ground that blue as the console's shadow shows it, at half its brightness.
fn calm(mut look: Look) -> Look {
    let [r, g, b, a] = look.palette[QUIET];
    look.palette[STRIP_BLUE] = [r, g, b, a];
    look.back = [r / 2, g / 2, b / 2, a];
    look
}

/// Frames from one look at the strip to the next.
const EVERY: u64 = 20;

/// The look, once two readings one after another are the same.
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
        // The window plane begins with the strip's own cell.
        let strip = c.vdp.vram[0xd000..][..2] == [0xe7, 0xeb];
        if self.look.is_some() || c.frame % EVERY != 0 || !playing(c.ram) || !strip {
            return;
        }
        let look = read(c);
        if look.is_some() && look == self.last {
            self.look = look.clone().filter(|l| contrast(l.text, l.back) >= 4.5);
        }
        self.last = look;
    }
}
