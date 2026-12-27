// SPDX-License-Identifier: GPL-3.0-only
//! Monster World IV's widescreen: the room goes on past the console's picture from its blocks in work RAM, and so does the
//! layer behind it while plane B agrees. Not on the title, in the demonstration, in a dark fade or on a full screen.

use crate::door::{Door, Key};
use crate::layers::{bar_rows, picture_cells, Layer, WHOLE};
use mdengine::state::Stream;
use shared::figures::NOWHERE;
use shared::Bytes;
use std::collections::{HashMap, HashSet};
use widescreen::{is_dark, Corners, Ends, Machine, Margins, Panel, Place, Round, Scene, To, BLACK};

/// Lit frames in which the room must match before the picture grows.
const GROW_AFTER: i32 = 30;
/// Lines of the status bar: the hearts up to column 136, then Life Drops and gold.
const BAR: i32 = 32;
const SPLIT: i32 = 136;
/// Not 0 during the demonstration.
const DEMONSTRATION: i32 = 0x96c1;

#[derive(Default)]
pub struct Rooms {
    on: bool,
    waited: i32,
    door: Option<Door>,
    /// Doors that a check has failed in: they keep the console's picture from their beginning the next time, so that no
    /// door changes the picture's size twice.
    unsure: HashSet<Key>,
    /// What the picture is drawn from: the room, and the layer behind it when it is known.
    room: Option<Layer>,
    behind: Option<Layer>,
    /// The entry above the layer behind.
    sky: i32,
}

/// The screen can be the game's: not interlaced, no demonstration, no window over all of it.
fn is_play_screen(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    reg[12] & 6 == 0 && reg[11] & 4 == 0 && m.ram.u8(DEMONSTRATION) == 0 && bar_rows(m) < 24
}

fn is_in_play(m: &Machine) -> bool {
    let room = Layer::read(m.ram, 0, false).filter(|_| m.ram.u8(0xc716) == 0xc0 && is_play_screen(m));
    room.is_some_and(|room| room.is_on(m, 0, m.ram, WHOLE))
}

/// The commonest entry of a layer's top row, the plain sky. It is shown above the layer, where the console has the bar.
fn sky(layer: &Layer, ram: &[u8]) -> i32 {
    let mut count = HashMap::new();
    let (mut best, mut most) = (0, 0);
    for entry in (0..layer.width()).map(|x| layer.entry(ram, x, 0)) {
        let n = count.entry(entry).or_insert(0);
        *n += 1;
        if *n > most {
            (best, most) = (entry, *n);
        }
    }
    best
}

/// No pixel of the entry's tile is transparent.
fn is_solid(m: &Machine, entry: i32) -> bool {
    let at = (entry as usize & 0x7ff) * 32;
    m.vdp.vram[at..at + 32].iter().all(|b| b & 0xf0 != 0 && b & 0x0f != 0)
}

/// The sprites of the status bar: those that hide others behind it, a spacer, and the pictures of Life Drops and gold.
fn is_bar_sprite(vram: &[u8], at: i32) -> bool {
    let y = (vram.u16(at) & 0x3ff) - 128;
    let x = (vram.u16(at + 6) & 0x3ff) - 128;
    let size = vram.u8(at + 2) & 15;
    match vram.u16(at + 4) {
        0 if y == 0 && size == 3 => [-128, -118].contains(&x),
        0 => y == 0 && size == 0 && x == 128,
        attr => attr & 0x8000 != 0 && (0..BAR).contains(&y) && x >= SPLIT,
    }
}

impl Rooms {
    /// Goes on with a door, or begins one. True while the picture can stay wide.
    fn pass_door(&mut self, m: &Machine, round: &Round, walks: bool) -> bool {
        let asked = round.asked;
        if let Some(mut door) = self.door.take() {
            let goes_on = if walks {
                let (columns, rows) = picture_cells(m);
                let before = |size: i32, own: i32| (size - own + 1).max(0) >> 1;
                let [left, top] = [before(asked.width, columns * 8), before(asked.height, rows * 8)];
                let corner = round.layers[0];
                if door.resume([corner.x - left, corner.y - top, asked.width + 1, asked.height + 1]) {
                    self.door = Some(door);
                }
                return true;
            } else if door.resumed {
                false
            } else if is_play_screen(m) && door.follow(m) {
                true
            } else {
                self.unsure.insert(door.key);
                false
            };
            if goes_on {
                self.door = Some(door);
                return true;
            }
        }
        if walks {
            return true;
        }
        // Another one, or a reason for the console's picture.
        let Some(mut door) = Door::begin(m).filter(|door| is_play_screen(m) && !self.unsure.contains(&door.key)) else { return false };
        if !door.follow(m) {
            self.unsure.insert(door.key);
            return false;
        }
        self.door = Some(door);
        true
    }

    /// Lays the two layers.
    fn place(&mut self, m: &Machine, round: &mut Round) {
        let door = self.door.as_ref();
        self.room = Layer::read(m.ram, 0, door.is_some());
        self.behind = match door {
            Some(door) if door.old_behind => door.behind(),
            Some(_) => Layer::read(m.ram, 1, true),
            // After a door the layer behind comes back into play two frames after the room.
            None => Layer::read(m.ram, 1, m.ram.u8(0xc71a) & 0xc0 == 0x80).filter(|layer| layer.is_on(m, 1, m.ram, WHOLE)),
        };
        self.sky = self.behind.map_or(0, |layer| sky(&layer, self.ram_behind(m)));
        for (at, layer) in round.layers.iter_mut().zip([self.room, self.behind.or(self.room)]) {
            *at = layer.map_or(*at, |layer| layer.place());
        }
    }

    fn ram_behind<'a>(&'a self, m: &Machine<'a>) -> &'a [u8] {
        self.door.as_ref().filter(|door| door.old_behind).map_or(m.ram, |door| &door.old)
    }
}

impl Scene for Rooms {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let (columns, rows) = picture_cells(m);
        let (width, height) = (columns * 8, rows * 8);
        let lit = m.vdp.reg[1] & 0x40 != 0;
        let wanted = round.asked.beyond(width, height);
        let walks = wanted && lit && is_in_play(m);
        let dark = is_dark(m.vdp);
        if !(wanted && lit && if self.on { self.pass_door(m, round, walks) } else { walks }) {
            self.door = None;
            self.on = false;
            self.waited = if wanted && !lit { GROW_AFTER } else { 0 };
            return None;
        }
        if !self.on {
            self.waited += 1;
            if !dark && self.waited <= GROW_AFTER {
                return None;
            }
            (self.on, self.waited) = (true, 0);
        }
        self.place(m, round);
        let bar = bar_rows(m) * 8;
        round.panel = if bar < BAR {
            None
        } else if round.asked.displays_at_edges {
            let corners = Corners { split: SPLIT, below: bar - BAR, blank: 0, ends: Ends::Float };
            Some(Panel { lines: BAR, bottom: false, to: To::Corners(corners) })
        } else {
            Some(Panel { lines: bar, bottom: false, to: To::Middle })
        };
        Some(round.asked.centred(width, height))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.sprites = [Place::Game; 80];
        if round.panel.is_some_and(|panel| panel.to != To::Middle) {
            let table = i32::from(m.vdp.reg[5] & 0x7f) << 9;
            let mut index = 0;
            for _ in 0..64 {
                let at = table + index * 8;
                if is_bar_sprite(&m.vdp.vram, at) {
                    round.sprites[index as usize] = NOWHERE;
                }
                index = m.vdp.vram[..].u8(at + 3) & 0x7f;
                if index == 0 || index >= 64 {
                    break;
                }
            }
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 1 {
            let Some(behind) = self.behind else { return };
            let ram = self.ram_behind(m);
            (x..).zip(row).for_each(|(x, cell)| *cell = if y < 0 { self.sky } else { behind.entry(ram, x, y) });
            return;
        }
        for (x, cell) in (x..).zip(row) {
            let entry = match &self.door {
                Some(door) => door.cell(m, self.room, x, y),
                None => self.room.map_or(0, |room| room.entry(m.ram, x, y)),
            };
            // Above the room a ceiling goes on, but what has gaps, such as stars, leaves the sky.
            *cell = if y < 0 && self.behind.is_some() && !is_solid(m, entry) { 0 } else { entry };
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            let outside = match &self.door {
                Some(door) => door.is_outside(self.room, x, y),
                None => self.room.is_none_or(|room| room.is_outside(x, y)),
            };
            if outside {
                *cell = BLACK;
            }
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        // A door belongs to the moment before the state was loaded.
        if s.reading() {
            self.door = None;
        }
    }
}
