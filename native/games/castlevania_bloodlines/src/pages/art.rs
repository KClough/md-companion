// SPDX-License-Identifier: GPL-3.0-only
//! The part of a stage as one picture in the game's own art, and the look of its windows.

use crate::map::{layout_cell, part, Part, CAMERA_Y};
use crate::sprites::has_sprite_layout;
use crate::wideview::{MINUS_X, PLAY, ROOM, SCENE, STATUS_LINES};
use mdengine::genesis::Genesis;
use mdengine::vdp::Vdp;
use mdpages::artmap::Facts;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use mdpages::{Console, Kept};
use shared::blind::{self, Blind};
use shared::Bytes;

/// The colours above the water: the chip's own at the end of a picture are those under it.
const COLOURS: i32 = 0xf880;
const FAR_Y: i32 = 0x927e;
/// Parts whose far plane is painted 40 cells wide on a ring of 64: the rest of the ring is empty.
const NARROW_FAR: [i32; 3] = [0x11, 0x17, 0x21];

#[derive(Default)]
pub struct Land {
    part: Option<Part>,
}

pub fn key(part: &Part) -> String {
    format!("{:x}-{}", part.room, part.x)
}

impl Land {
    /// The share of the cells of the picture that the chip shows as the layout has them.
    fn agreement(&self, c: &Console, part: &Part) -> f32 {
        let (x0, y0) = ((-c.ram.s16(MINUS_X) + 7) >> 3, (c.ram.s16(CAMERA_Y) + STATUS_LINES + 7) >> 3);
        let vram = &c.vdp.vram[..];
        let shown = |x: i32, y: i32| vram.u16(0xc000 + (y & 63) * 128 + (x & 63) * 2);
        let all = (y0..y0 + 23).flat_map(|y| (x0..x0 + 39).map(move |x| (x, y)));
        let same = all.filter(|&(x, y)| layout_cell(c.ram, part.climbs, x, y) == shown(x, y)).count();
        same as f32 / (23 * 39) as f32
    }
}

impl Facts for Land {
    /// Asked first in every frame.
    fn key(&mut self, c: &Console) -> String {
        self.part = part(c.ram, c.rom).filter(|_| has_sprite_layout(c.rom));
        self.part.as_ref().map_or(String::new(), key)
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        self.part.as_ref().map(|p| [p.width as usize, p.height as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        self.part.is_some() && c.ram.u16(SCENE) == PLAY
    }

    fn prepare(&mut self, c: &Console) -> bool {
        self.part.as_ref().is_some_and(|p| self.agreement(c, p) > 0.8)
    }

    /// The far plane is taken as it stands on the chip.
    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        let Some(p) = &self.part else { return 0 };
        let (x, y) = ((p.x >> 3) + x, (p.y >> 3) + y);
        if layer == 0 {
            return layout_cell(c.ram, p.climbs, x, y) as u16;
        }
        let row = y + ((c.ram.s16(FAR_Y) - c.ram.s16(CAMERA_Y)) >> 3);
        let column = if NARROW_FAR.contains(&c.ram.u8(ROOM)) { x % 40 } else { x & 63 };
        c.vdp.vram[..].u16(0xe000 + (row & 63) * 128 + column * 2) as u16
    }

    fn palette(&self, c: &Console) -> [u16; 64] {
        std::array::from_fn(|i| c.ram.u16(COLOURS + i as i32 * 2) as u16 & 0xeee)
    }

    /// Two parts turn the chip's shadow on for the water, further down the picture: the land itself has none.
    fn shaded(&self, _c: &Console) -> bool {
        false
    }
}

const LAST: usize = 36;
const FACTS: StyleFacts = StyleFacts {
    text: 13,
    back: 1,
    shadows: &[0],
    // The small box round the special item, mirrored both ways.
    frame: Some([0x522, 0x523, 0xd22, 0x524, 0x500, 0xd24, 0x1522, 0x1523, 0x1d22]),
    accents: &[("life", 0, 11), ("metal", 0, 2)],
    ..StyleFacts::new(0, LAST, |code| b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ".get(code.wrapping_sub(1)).map(|&c| c as char))
};

/// The letters, without that of code 0. Only the opening and the menus have them all; every tile is looked at, its empty
/// last row too.
fn font(vram: &[u8]) -> Option<Vec<u8>> {
    let letters = &vram[32..(LAST + 1) * 32];
    let letter = |tile: &[u8]| {
        tile.iter().any(|&b| b != 0) && tile[..28].iter().all(|b| [0, 13, 0xd0, 0xdd].contains(b)) && tile[28..].iter().all(|&b| b == 0)
    };
    letters.chunks_exact(32).all(letter).then(|| letters.into())
}

fn look(vdp: &Vdp, font: &[u8]) -> Option<Look> {
    if vdp.reg[18] != 4 || vdp.vram[0xb001] != 0x1f || vdp.cram[13] != 0xeee {
        return None;
    }
    let mut vram = vdp.vram.to_vec();
    vram[32..32 + font.len()].copy_from_slice(font);
    read_from(&FACTS, &Source { vram: &vram, cram: &vdp.cram, reg: &vdp.reg[..] }).filter(|l| contrast(l.text, l.back) >= 4.5)
}

/// Frames from one look at a console to the next.
const EVERY: u64 = 10;
/// Frames of the second console to one of the player's, and how many it runs in all: the letters are there by 91.
const PACE: u32 = 4;
const FRAMES: u32 = 200;

/// The look: the letters as the menus have them and the rest from the window in play. A game that begins with a saved
/// state may not have shown the menus, so a second console runs to them.
pub struct LookWatch {
    font: Option<Vec<u8>>,
    look: Option<Look>,
    second: Option<Box<Genesis<Blind>>>,
    frames: u32,
}

impl LookWatch {
    pub fn new(kept: &Kept) -> LookWatch {
        // A look kept from an earlier run makes the second console unnecessary.
        LookWatch { font: None, look: None, second: None, frames: if kept.get("look").is_some() { FRAMES } else { 0 } }
    }

    pub fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    pub fn after_frame(&mut self, c: &Console) {
        if self.look.is_some() {
            return;
        }
        let looks = c.frame % EVERY == 0;
        if self.font.is_none() && looks {
            self.font = font(&c.vdp.vram[..]);
        }
        if c.vdp.reg[18] != 4 {
            return;
        }
        if self.font.is_none() && self.frames < FRAMES {
            self.run(c.rom);
        }
        if let Some(font) = self.font.as_ref().filter(|_| looks) {
            self.look = look(c.vdp, font);
        }
    }

    fn run(&mut self, rom: &[u8]) {
        let second = self.second.get_or_insert_with(|| blind::console(rom));
        for _ in 0..PACE {
            blind::run_frame(second);
            self.frames += 1;
        }
        self.font = font(&second.board.vdp.vram[..]);
        if self.font.is_some() || self.frames >= FRAMES {
            (self.second, self.frames) = (None, FRAMES);
        }
    }
}
