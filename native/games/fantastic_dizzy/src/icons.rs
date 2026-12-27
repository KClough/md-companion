// SPDX-License-Identifier: GPL-3.0-only
//! The pictures of the things carried, from the chip as it shows them. Only one that stands on the screen is taken: just
//! after a door the same picture number may mean another thing.

use crate::area::{self, AREA};
use crate::journal::{is_shown, slides};
use crate::things::{picture, CARRIED, COUNT};
use mdpages::console::colour;
use mdpages::ui::Colour;
use shared::Bytes;
use std::collections::HashMap;
use widescreen::{is_dark, Machine};

/// Dots across and down.
pub const SIDE: usize = 16;

pub struct Icon {
    /// Different for different pictures.
    pub name: String,
    pub dots: Vec<Colour>,
}

#[derive(Default)]
pub struct Icons {
    all: HashMap<i32, Icon>,
    /// The area and the pack for which all are here.
    done: [i32; 4],
}

impl Icons {
    pub fn get(&self, index: i32) -> Option<&Icon> {
        self.all.get(&index)
    }

    pub fn after_frame(&mut self, m: &Machine) {
        let [a, b, c] = CARRIED.map(|at| m.ram.u16(at));
        let now = [m.ram.u16(AREA) + 1, a, b, c];
        if self.done == now || slides(m.ram) || is_dark(m.vdp) || area::loaded(m.rom, m.ram).is_none() {
            return;
        }
        let mut whole = true;
        for (slot, index) in (0..).zip([a, b, c]).filter(|(_, index)| *index < COUNT) {
            match read(m, slot, index) {
                Some(icon) => drop(self.all.insert(index, icon)),
                None => whole = false,
            }
        }
        if whole {
            self.done = now;
        }
    }
}

fn read(m: &Machine, slot: i32, index: i32) -> Option<Icon> {
    let vram = &m.vdp.vram[..];
    let s = crate::pickups::sprite(m.ram, picture(m.ram, index), 112 + slot * 40, 200)?;
    let (first, line) = (s.attr & 0x7ff, s.attr >> 13 & 3);
    if s.size != 5 || first > 2044 || !is_shown(vram, s.x, s.y, s.size, s.attr) {
        return None;
    }
    let dot = |n: i32| {
        let (x, y) = (n % 16, n / 16);
        let two = vram.u8((first + (x >> 3) * 2 + (y >> 3)) * 32 + (y & 7) * 4 + ((x & 7) >> 1));
        let ink = if x & 1 == 0 { two >> 4 } else { two & 15 };
        if ink == 0 { [0; 4] } else { colour(m.vdp.cram[(line * 16 + ink) as usize]) }
    };
    let dots: Vec<Colour> = (0..256).map(dot).collect();
    let name = format!("item-{index}-{}", shared::hash_bytes(dots.iter().flatten().copied()));
    Some(Icon { name, dots })
}
