// SPDX-License-Identifier: GPL-3.0-only
//! The whole table as one picture for the second screen: the game's own map with everything that stands still on it, and
//! beside it one look of each kind of thing that moves, so that the page can put those where they are now. It is made
//! again when something on the table changed.

use crate::table::*;
use mdpages::console::{colour, is_dark, tile};
use mdpages::ui::{Colour, Land};
use mdpages::Console;
use shared::Bytes;
use std::sync::Arc;

/// A look of a moving thing: a square with the thing's own middle in it. They stand in a column right of the table.
pub const LOOK: i32 = 48;
const LOOKS: usize = (HEIGHT / LOOK) as usize;
pub const ACROSS: i32 = WIDTH + LOOK;

/// Kinds that are one and the same creature in its turns and poses; the first names them. The ball is the first of all.
const FAMILIES: [&[i32]; 12] = [
    &[0x01, 0x02, 0x03, 0x18, 0x19],
    &[0x0e, 0x0f, 0x10, 0x11, 0x13, 0x14, 0x15, 0x1a],
    &[0x4b, 0x4c],
    &[0x5a, 0x5b, 0x5c, 0x5d, 0x5e, 0x5f, 0x60, 0x61, 0x62],
    &[0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x6b],
    &[0x16, 0x17, 0x6c, 0x6d, 0x6e, 0x6f, 0x70],
    &[0x7c],
    &[0x79, 0x7a, 0x7b],
    &[0x8c, 0x8d, 0x8e, 0x8f],
    &[0x90, 0x91, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0x9b, 0x9c],
    &[0x45],
    &[0xac],
];

/// Which creature a moving thing is, or None for what stands still.
pub fn family(kind: i32) -> Option<i32> {
    FAMILIES.iter().find(|kinds| kinds.contains(&kind)).map(|kinds| kinds[0])
}

/// Flippers are drawn at rest: left ones, right ones.
fn rest(kind: i32) -> Option<i32> {
    match kind {
        0x05 | 0x25 | 0x29 => Some(0x24),
        0x12 | 0x27 | 0x2a => Some(0x26),
        _ => None,
    }
}

/// Sparks, puffs and the small lights that come and go: left out.
const PASSING: [i32; 7] = [0x3a, 0x50, 0x57, 0x58, 0x7d, 0xa0, 0xa1];

/// Frames between two looks at the table, and between two pictures.
const LOOK_EVERY: u32 = 20;
const REST_FRAMES: u32 = 60;

/// The table is on the console's screen, lit.
fn up(c: &Console) -> bool {
    let reg = &c.vdp.reg;
    c.ram.u8(AWAY) == 0 && reg[2] == 0x30 && reg[4] == 7 && reg[18] == 0x99 && ball(c.ram).is_some() && !is_dark(c.vdp)
}

/// What the picture shows, in short: the map, what stands still, and which creatures there are.
fn contents(ram: &[u8]) -> Vec<i64> {
    let mut out = vec![stamp(ram), ram.u16(0xb496).into()];
    let mut moving = Vec::new();
    for t in things(ram) {
        match family(t.kind) {
            Some(kin) => moving.push(i64::from(kin)),
            None if !PASSING.contains(&t.kind) => {
                out.extend([rest(t.kind).unwrap_or(t.kind), t.x, t.y].map(i64::from));
            }
            None => {}
        }
    }
    moving.sort_unstable();
    moving.dedup();
    // No kind is negative: it parts the two lists.
    out.push(-1);
    out.extend(moving);
    out
}

fn sprite(c: &Console, thing: Thing, x: i32, y: i32, mut put: impl FnMut(i32, i32, u8)) {
    let (ram, vram) = (c.ram, &c.vdp.vram);
    let (record, frame) = match rest(thing.kind) {
        Some(kind) => (kind_record(c.rom, kind), 0),
        None => (ram.address(thing.at), ram.u16(thing.at + 0x42)),
    };
    let mut list = Vec::new();
    pieces(c.rom, ram, record, frame, x, y, |left, top, size, attr| list.push((left, top, size, attr)));
    // The first piece is in front.
    for &(left, top, size, attr) in list.iter().rev() {
        let (wide, high) = ((size >> 2) + 1, (size & 3) + 1);
        for j in 0..high * 8 {
            for i in 0..wide * 8 {
                let fx = if attr & 0x800 != 0 { wide * 8 - 1 - i } else { i };
                let fy = if attr & 0x1000 != 0 { high * 8 - 1 - j } else { j };
                let number = ((attr & 0x7ff) + (fx >> 3) * high + (fy >> 3)) & 0x7ff;
                let two = vram[(number * 32 + (fy & 7) * 4 + ((fx & 7) >> 1)) as usize];
                let dot = if fx & 1 != 0 { two & 15 } else { two >> 4 };
                if dot != 0 {
                    put(left + i, top + j, ((attr >> 9) & 0x30) as u8 | dot);
                }
            }
        }
    }
}

/// The dots of a cell of the table as the console mixes its two planes: colour numbers.
fn cell(c: &Console, x: i32, y: i32) -> [u8; 64] {
    let plane = |layer| {
        let entry = entry(c.ram, layer, x, y) as u16;
        (tile(&c.vdp.vram, entry), (entry >> 9 & 0x30) as u8, entry & 0x8000 != 0)
    };
    let (a, line_a, high_a) = plane(0);
    let (b, line_b, high_b) = plane(1);
    std::array::from_fn(|i| {
        if a[i] != 0 && (high_a || !high_b || b[i] == 0) {
            line_a | a[i]
        } else if b[i] != 0 {
            line_b | b[i]
        } else {
            c.vdp.reg[7] & 63
        }
    })
}

/// The picture, and which creature each look beside the table is.
#[derive(Clone)]
pub struct Art {
    pub land: Arc<Land>,
    pub looks: Vec<i32>,
}

fn make(c: &Console) -> Option<Art> {
    let mut dots = vec![0u8; (ACROSS * HEIGHT) as usize];
    let at = |x: i32, y: i32| (y * ACROSS + x) as usize;
    for y in 0..HEIGHT / 8 {
        for x in 0..WIDTH / 8 {
            for (j, row) in cell(c, x, y).chunks(8).enumerate() {
                dots[at(x * 8, y * 8 + j as i32)..][..8].copy_from_slice(row);
            }
        }
    }
    let mut looks = Vec::new();
    for thing in things(c.ram).into_iter().rev() {
        match family(thing.kind) {
            None if PASSING.contains(&thing.kind) => {}
            None => sprite(c, thing, thing.x, thing.y, |x, y, dot| {
                if (0..WIDTH).contains(&x) && (0..HEIGHT).contains(&y) {
                    dots[at(x, y)] = dot;
                }
            }),
            Some(kin) if !looks.contains(&kin) && looks.len() < LOOKS => {
                looks.push(kin);
                let top = (looks.len() as i32 - 1) * LOOK;
                sprite(c, thing, LOOK / 2, LOOK / 2, |x, y, dot| {
                    if (0..LOOK).contains(&x) && (0..LOOK).contains(&y) {
                        dots[at(WIDTH + x, top + y)] = dot;
                    }
                });
            }
            Some(_) => {}
        }
    }
    let colours: [Colour; 64] = std::array::from_fn(|i| colour(c.vdp.cram[i]));
    let land = Land::from_picture(ACROSS as usize, HEIGHT as usize, |x, y| {
        let dot = dots[at(x as i32, y as i32)];
        // Nothing beside the table: see-through.
        if x as i32 >= WIDTH && dot == 0 { [0; 4] } else { colours[usize::from(dot)] }
    })?;
    Some(Art { land: Arc::new(land), looks })
}

pub struct Painter {
    pub art: Option<Art>,
    made: Vec<i64>,
    frames: u32,
    since: u32,
}

impl Default for Painter {
    fn default() -> Painter {
        Painter { art: None, made: Vec::new(), frames: 0, since: REST_FRAMES }
    }
}

impl Painter {
    pub fn after_frame(&mut self, c: &Console) {
        self.frames = self.frames.wrapping_add(1);
        self.since = self.since.saturating_add(1);
        if self.since < REST_FRAMES || self.frames % LOOK_EVERY != 0 || !up(c) {
            return;
        }
        let now = contents(c.ram);
        if now != self.made {
            self.art = make(c).or(self.art.take());
            (self.made, self.since) = (now, 0);
        }
    }

    /// For a jump in time: the picture may be of another table.
    pub fn reset(&mut self) {
        self.made.clear();
        self.since = REST_FRAMES;
    }
}
