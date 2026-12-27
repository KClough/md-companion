// SPDX-License-Identifier: GPL-3.0-only
//! The room's picture for the map, from the game's own blocks: the ground alone, for what drifts over it stands at no
//! fixed place. It is made once the room is lit, and again when its blocks have changed.

use crate::places::{room_now, Room};
use crate::wideview::entry;
use mdpages::artmap::{Builder, Facts, Pace, Picture};
use mdpages::Console;
use shared::{fnv, Bytes};

/// Frames between two looks at the blocks. They must be the same in two looks before a new picture is made.
const LOOK_EVERY: u32 = 40;

fn key(r: &Room) -> String {
    format!("{}/{}/{}/{}", r.area, r.x, r.y, r.width)
}

#[derive(Default)]
struct Here {
    room: Option<Room>,
}

impl Facts for Here {
    /// Asked first in every frame.
    fn key(&mut self, c: &Console) -> String {
        self.room = room_now(c.ram);
        self.room.map_or_else(String::new, |r| key(&r))
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        self.room.map(|r| [r.width as usize, r.height as usize])
    }

    fn in_play(&mut self, _c: &Console) -> bool {
        self.room.is_some()
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        let Some(r) = self.room.filter(|_| layer == 0) else { return 0 };
        entry(c.ram, c.ram.u16(0xa518), r.rows, (r.x >> 3) + x, (r.y >> 3) + y) as u16
    }
}

pub struct Art {
    builder: Builder<Here>,
    /// The room and its blocks in the picture made last, and in the last look.
    drawn: Option<(Room, u32)>,
    seen: Option<(Room, u32)>,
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
        let Some(room) = self.builder.facts.room else { return };
        self.frames += 1;
        if self.frames % LOOK_EVERY != 0 {
            return;
        }
        let map = 0x2c04..0x2c04 + c.ram.u16(0xa518) * room.rows;
        let now = Some((room, fnv(map.map(|at| c.ram.u8(at) as u8))));
        if self.drawn.map(|drawn| drawn.0) != Some(room) {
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
