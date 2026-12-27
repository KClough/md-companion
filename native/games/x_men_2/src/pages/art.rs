// SPDX-License-Identifier: GPL-3.0-only
//! The part of a stage as one picture in the game's own art, and the yellow capitals of its text screens.

use crate::status::{scene_name, status};
use crate::wideview::{agrees, map_blocks, map_entry, stage_plane};
use mdengine::vdp::Vdp;
use mdpages::artmap::Facts;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use mdpages::{Console, Kept};
use shared::lookwatch::LookWatch;
use widescreen::Machine;

#[derive(Default)]
pub struct Land {
    colours: Vec<u16>,
    /// Counts the frames in which 16 colours or more change on three of the four palette lines, as in a fade. The lamps,
    /// the snow, the factory's alarm and Apocalypse's room change fewer, again and again, and are let pass.
    fades: u32,
}

/// The plane with the ground; that in front where no plane is wider than the screen.
fn ground(c: &Console) -> usize {
    stage_plane(c.ram).unwrap_or(0)
}

impl Facts for Land {
    /// Asked first in every frame.
    fn key(&mut self, c: &Console) -> String {
        self.colours.resize(64, 0);
        let mut changed = [0; 4];
        for (i, _) in self.colours.iter().zip(&c.vdp.cram).enumerate().filter(|(_, (was, is))| was != is) {
            changed[i >> 4] += 1;
        }
        self.colours.copy_from_slice(&c.vdp.cram);
        self.fades += (changed.iter().sum::<i32>() >= 16 && changed.iter().filter(|&&n| n > 0).count() >= 3) as u32;
        scene_name(c.ram).into()
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        map_blocks(c.ram, ground(c)).map(|(width, height)| [width as usize * 32, height as usize * 32])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        status(c.ram).on
    }

    fn colours(&self, _c: &Console) -> u32 {
        self.fades
    }

    /// Not in the dark start of a fade, nor while the map in memory is not the one on the screen.
    fn prepare(&mut self, c: &Console) -> bool {
        let bright = |&c: &u16| c & 0xe >= 0xa || c & 0xe0 >= 0xa0 || c & 0xe00 >= 0xa00;
        c.vdp.cram.iter().any(bright) && agrees(&Machine { rom: c.rom, ram: c.ram, vdp: c.vdp }, ground(c))
    }

    /// The ground alone, in both layers.
    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        map_entry(c.rom, c.ram, ground(c), x, y).unwrap_or(0) as u16
    }
}

const FONT: usize = 0x6c0;
const LAST: usize = 0x3a;
const LINE: usize = 3;
const TEXT: usize = 15;
const EDGE: usize = 14;

/// Codes are those of ASCII less $20. Left out are the halves of a copyright sign, a bullet and a blank.
const FACTS: StyleFacts = StyleFacts {
    text: TEXT as u8,
    back: 0,
    edges: &[EDGE as u8],
    // The text screens have no window: nine clear tiles.
    frame: Some([0x100; 9]),
    frame_line: Some(LINE),
    accents: &[("gold", LINE, EDGE)],
    ..StyleFacts::new(FONT, LAST, |code| match code {
        1..=7 | 0xb..=0x1f | 0x21..=LAST => char::from_u32(0x20 + code as u32),
        _ => None,
    })
};

/// Only the letters and their colours are taken: the line's others change all the time.
fn read(vdp: &Vdp) -> Option<Look> {
    if vdp.cram[LINE * 16 + TEXT] == 0 {
        return None;
    }
    let mut vram = vec![0; 0x10000];
    let font = FONT * 32..(FONT + LAST + 1) * 32;
    vram[font.clone()].copy_from_slice(&vdp.vram[font]);
    let mut cram = [0; 64];
    for at in [0, EDGE, TEXT].map(|colour| LINE * 16 + colour) {
        cram[at] = vdp.cram[at];
    }
    let look = read_from(&FACTS, &Source { vram: &vram, cram: &cram, reg: &[0; 24] })?;
    (look.back == [0, 0, 0, 255] && contrast(look.text, look.back) >= 4.5).then_some(look)
}

/// In play the stage has other tiles in the letters' place. Without a button pressed the first stage ends by itself, and
/// the page of credits after it comes a little over half a minute from power-on.
pub fn watch(kept: &Kept) -> LookWatch {
    LookWatch::new(kept, read, 20, &[(3600, 0)])
}
