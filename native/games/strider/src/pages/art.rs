// SPDX-License-Identifier: GPL-3.0-only
//! The part of the stage as one picture, the pick-ups as the game draws them, and the look of its status bar.

use crate::parts::{art_waits, banks_ready, belongs, figure, place, power_ups, Figure, Gear, Place};
use crate::wideview::{in_play, map_entry, play_layout};
use mdpages::artmap::{brightness, Facts};
use mdpages::console::colour;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Colour, Look};
use mdpages::{Console, Shelf};
use widescreen::Machine;

#[derive(Default)]
pub struct Land {
    at: Option<Place>,
    /// The banks that held the part's land at best: the game fills them with the next part's before this one ends.
    banks: i32,
    /// A tile with nothing in it, for what is not the part's.
    blank: u16,
}

/// The first tile of 32 empty bytes, or the last one.
fn blank_tile(vram: &[u8]) -> u16 {
    vram.chunks_exact(32).position(|tile| tile.iter().all(|&b| b == 0)).unwrap_or(0x7ff).min(0x7ff) as u16
}

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        let next = place(c.ram);
        let ready = if next.is_some() { banks_ready(c.ram) } else { 0 };
        if self.at != next || ready.count_ones() > self.banks.count_ones() {
            self.banks = ready;
        }
        self.at = next;
        self.at.as_ref().map_or(String::new(), |at| format!("{}/{}", at.key, self.banks))
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        self.at.as_ref().map(|at| [at.width as usize, at.height as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        play_layout(c.vdp) && self.at.is_some()
    }

    /// On the first roof colours 60 to 62 pulse even while standing still, on the ship of 2-7 two of the third line. The
    /// first two lines follow fades without that flicker.
    fn colours(&self, c: &Console) -> u32 {
        brightness(&c.vdp.cram[..32])
    }

    fn prepare(&mut self, c: &Console) -> bool {
        let shown = in_play(&Machine { rom: c.rom, ram: c.ram, vdp: c.vdp });
        self.blank = blank_tile(&c.vdp.vram[..]);
        shown && !art_waits(c.ram) && banks_ready(c.ram) == self.banks
    }

    /// The front plane alone, one entry for both layers.
    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        let Some(at) = self.at.as_ref().filter(|at| belongs(c.ram, at.left + x * 8, at.top + y * 8, self.banks)) else {
            return self.blank;
        };
        map_entry(c.rom, c.ram, 0, x + (at.left >> 3), y + (at.top >> 3)) as u16
    }
}

/// Frames of play with all art loaded before the pick-ups' pictures are taken.
const CALM: u32 = 60;

/// The pick-ups' pictures, taken once a part.
#[derive(Default)]
pub struct Figures {
    all: Vec<Figure>,
    colours: [u16; 32],
    /// The part they were taken in, and how many times any were.
    part: String,
    serial: u32,
    calm: u32,
}

impl Figures {
    pub fn after_frame(&mut self, c: &Console) {
        let at = place(c.ram).filter(|_| play_layout(c.vdp) && !art_waits(c.ram));
        self.calm = if at.is_some() { self.calm + 1 } else { 0 };
        let Some(at) = at.filter(|at| self.calm > CALM && at.key != self.part) else { return };
        let kinds = power_ups(&Gear::default(), 0).map(|up| up.kind);
        self.all = kinds.into_iter().filter_map(|kind| figure(c.rom, c.ram, &c.vdp.vram[..], kind)).collect();
        self.colours.copy_from_slice(&c.vdp.cram[..32]);
        self.part = at.key;
        self.serial += 1;
    }

    /// Another moment was loaded.
    pub fn reset(&mut self) {
        (self.calm, self.part) = (0, String::new());
    }

    /// A pick-up's picture, once the game has shown its art, and its name on the shelf.
    pub fn get(&self, kind: i32) -> Option<(&Figure, String)> {
        self.all.iter().find(|f| f.kind == kind).map(|f| (f, format!("pick-up {kind} {}", self.serial)))
    }

    pub fn pictures<A: Clone + PartialEq>(&self, shelf: &mut Shelf<A>) {
        for (f, name) in self.all.iter().filter_map(|f| self.get(f.kind)) {
            shelf.add(&name, f.width, f.height, |x, y| match f.dots[y * f.width + x] {
                0 => [0; 4],
                dot => colour(self.colours[dot as usize & 31]),
            });
        }
    }
}

/// The status bar's tiles in play: the digits first.
const BAR_FONT: usize = 0x680;
const BAR_BACK: usize = 0x6ff;
/// What they are. The hero's picture and the health bar are left out.
const BAR: &[u8] = b"0123456789-:TIMEPAUSHRBN     CDF";
/// Colours of the first palette line: the letters, their drop shadow, and the bar.
const INK: u8 = 12;
const SHADOW: u8 = 10;
const BACK: u8 = 15;

/// Laid out by ASCII less $20, with the empty tile first.
const FONT: usize = 0x100;

/// The letters the game lacks, in the same strokes: seven rows, the leftmost dot in the highest bit.
const DRAWN: [(u8, [u8; 7]); 10] = [
    (b'G', [0x3c, 0x42, 0x40, 0x4e, 0x42, 0x42, 0x3c]),
    (b'J', [0x04, 0x04, 0x04, 0x04, 0x04, 0x44, 0x38]),
    (b'K', [0x44, 0x48, 0x50, 0x60, 0x50, 0x48, 0x44]),
    (b'L', [0x40, 0x40, 0x40, 0x40, 0x40, 0x40, 0x7e]),
    (b'Q', [0x3c, 0x42, 0x42, 0x42, 0x4a, 0x44, 0x3a]),
    (b'V', [0x82, 0x82, 0x82, 0x44, 0x44, 0x28, 0x10]),
    (b'W', [0x82, 0x82, 0x82, 0x92, 0x92, 0xaa, 0x44]),
    (b'X', [0x82, 0x44, 0x28, 0x10, 0x28, 0x44, 0x82]),
    (b'Y', [0x82, 0x44, 0x28, 0x10, 0x10, 0x10, 0x10]),
    (b'Z', [0x7e, 0x04, 0x08, 0x10, 0x20, 0x40, 0x7e]),
];

const FACTS: StyleFacts = StyleFacts {
    text: INK,
    back: BACK,
    shadows: &[SHADOW],
    // No boxes: the bar's empty tile nine times.
    frame: Some([FONT as u16; 9]),
    frame_line: Some(0),
    accents: &[("shadow", 0, SHADOW as usize)],
    ..StyleFacts::new(FONT, 0x3a, |code| match code as u8 + b' ' {
        c @ (b'0'..=b'9' | b'A'..=b'Z' | b':' | b'-') => Some(c as char),
        _ => None,
    })
};

/// A tile of strokes in the letters' colour, on the bar.
fn drawn(rows: &[u8; 7]) -> [u8; 32] {
    std::array::from_fn(|n| {
        let row = rows.get(n / 4).copied().unwrap_or(0);
        let dot = |x: usize| if row << x & 0x80 != 0 { INK } else { BACK };
        dot(n % 4 * 2) << 4 | dot(n % 4 * 2 + 1)
    })
}

/// The bar's letters laid out by ASCII with the drawn ones. None on another screen, or in a fade.
fn read(c: &Console) -> Option<Look> {
    let own = |tile: usize| &c.vdp.vram[tile * 32..][..32];
    let mut vram = vec![0; 0x10000];
    let mut lay = |letter: u8, dots: &[u8]| vram[(FONT + usize::from(letter - b' ')) * 32..][..32].copy_from_slice(dots);
    lay(b' ', own(BAR_BACK));
    for (n, &letter) in BAR.iter().enumerate().filter(|(_, letter)| **letter != b' ') {
        lay(letter, own(BAR_FONT + n));
    }
    // The game writes it so.
    lay(b'O', own(BAR_FONT));
    DRAWN.iter().for_each(|(letter, rows)| lay(*letter, &drawn(rows)));
    let look = read_from(&FACTS, &Source { vram: &vram, cram: &c.vdp.cram, reg: &[0; 24] })?;
    (contrast(look.text, look.back) >= 4.5).then_some(look)
}

/// Frames from one look at the bar to the next.
const EVERY: u64 = 30;

/// The look, taken when two readings one after another are the same.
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
        if c.frame % EVERY != 0 || !play_layout(c.vdp) {
            return;
        }
        let look = read(c);
        if look.is_some() && look == self.last && self.look.as_ref().map(shades) != look.as_ref().map(shades) {
            self.look = look.clone().map(both_cases);
        }
        self.last = look;
    }
}

fn shades(look: &Look) -> (Colour, Colour, &[(String, Colour)]) {
    (look.text, look.back, &look.accents)
}

/// The game writes everything in capitals: they stand for the small letters too.
fn both_cases(mut look: Look) -> Look {
    let small: Vec<_> = look.letters.iter().filter(|l| l.0.is_ascii_uppercase()).map(|l| (l.0.to_ascii_lowercase(), l.1)).collect();
    look.letters.extend(small);
    look
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_empty_tile_is_blank() {
        let mut vram = vec![1; 0x10000];
        assert_eq!(blank_tile(&vram), 0x7ff);
        vram[96..128].fill(0);
        assert_eq!(blank_tile(&vram), 3);
    }
}
