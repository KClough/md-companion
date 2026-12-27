// SPDX-License-Identifier: GPL-3.0-only
//! The room's picture for the map, in the game's own art. It is made once the room is lit and Asha walks, and again when
//! its blocks have changed: a bar gone from a door, a flame put out.

use crate::layers::Layer;
use crate::status::{chosen, Room};
use mdpages::artmap::{brightness, Builder, Facts, Pace, Picture};
use mdpages::Console;
use shared::{fnv, Bytes};

/// Frames between two looks at the blocks. They must be the same in two looks before a new picture is made.
const LOOK_EVERY: u32 = 40;
/// Where nothing of the room stands: neither rock nor unseen land. The console shows its far layer there, which moves at its
/// own speed and so has no one place behind the room.
const AIR: u16 = 0x0842;

#[derive(Default)]
struct Here {
    room: Option<Room>,
    layer: Option<Layer>,
}

fn key(room: &Room) -> String {
    room.key.to_string()
}

impl Facts for Here {
    /// Asked first in every frame.
    fn key(&mut self, c: &Console) -> String {
        *self = Here { room: Room::read(c.ram), layer: Layer::read(c.ram, 0, false) };
        chosen(c.ram).to_string()
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        self.room.map(|r| [r.width as usize * 16, r.height as usize * 16])
    }

    fn in_play(&mut self, _c: &Console) -> bool {
        self.room.is_some_and(|r| r.playing)
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        self.layer.filter(|_| layer == 0).map_or(0, |layer| layer.entry(c.ram, x, y)) as u16
    }

    fn behind_all(&self) -> Option<u16> {
        Some(AIR)
    }

    /// Water, lava and ice move through colours of the second half.
    fn colours(&self, c: &Console) -> u32 {
        brightness(&c.vdp.cram[..32])
    }
}

/// A checksum of a room's blocks.
fn blocks(ram: &[u8], layer: &Layer) -> u32 {
    let end = layer.base + layer.stride * layer.height();
    fnv((layer.base..end).map(|at| ram.u8(at) as u8))
}

pub struct Art {
    builder: Builder<Here>,
    /// The room and its blocks in the picture made last, and in the last look.
    drawn: Option<(i32, u32)>,
    seen: Option<(i32, u32)>,
    frames: u32,
}

impl Art {
    pub fn new(run: u32) -> Art {
        Art { builder: Builder::new(Here::default(), Pace::default(), run), drawn: None, seen: None, frames: 0 }
    }

    pub fn reset(&mut self) {
        self.builder.reset();
        self.drawn = None;
    }

    pub fn after_frame(&mut self, c: &Console) {
        self.builder.after_frame(c);
        let Here { room: Some(room), layer: Some(layer) } = &self.builder.facts else { return };
        if !room.playing {
            return;
        }
        self.frames += 1;
        if self.frames % LOOK_EVERY != 0 {
            return;
        }
        let now = Some((room.key, blocks(c.ram, layer)));
        if self.drawn.map(|drawn| drawn.0) != Some(room.key) {
            self.drawn = now;
        } else if now != self.drawn && now == self.seen {
            self.drawn = now;
            self.builder.reset();
        }
        self.seen = now;
    }

    /// The picture of this room, once it is made.
    pub fn of(&self, room: &Room) -> Option<&Picture> {
        self.builder.picture().filter(|picture| picture.key.split('#').next() == Some(&key(room)))
    }
}
