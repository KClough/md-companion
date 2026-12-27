// SPDX-License-Identifier: GPL-3.0-only
//! The whole room in the game's own art: plane A, and plane B behind it where that repeats sideways (a sky or a far
//! wall). It is made once the room is on screen, and again when a door or passage opens.

use crate::builds::{self, Build};
use crate::layer::{self, Which};
use crate::status::DEMONSTRATION;
use crate::story::AREA;
use crate::view::room_key;
use crate::wideview;
use mdpages::artmap::{Builder, Facts, Pace, Picture};
use mdpages::Console;
use shared::Bytes;
use widescreen::Machine;

/// Area and room.
fn place(build: &Build, ram: &[u8]) -> [i32; 2] {
    let at = AREA as i32 + build.moved;
    [ram.u8(at), ram.u8(at + 1)]
}

/// The blocks that change when a passage opens in this room, which can take several frames after the story's mark.
fn passage(build: &Build, rom: &[u8], ram: &[u8]) -> Option<[i32; 2]> {
    let block = |x, y| layer::block(build, rom, ram, Which::Room, x, y);
    let one = |x, y| Some([block(x, y), 0]);
    let two = |a: [i32; 2], b: [i32; 2]| Some([block(a[0], a[1]), block(b[0], b[1])]);
    match place(build, ram).into() {
        (6, 2) => one(10, 5),
        // The jets across the way; the propellers beside them may still turn.
        (9, 2) => two([8, 14], [10, 14]),
        (9, 3) => two([21, 10], [21, 12]),
        (9, 5) => one(3, 34),
        (11, 2) => one(32, 22),
        (11, 1) => two([47, 10], [47, 22]),
        // In the bottom room the switch clears the floor itself.
        (11, 0) => one(20, 8),
        (7, 0) => one(6, 8),
        (7, 4) => one(15, 9),
        (7, 6) => one(27, 8),
        (7, 8) => two([14, 5], [14, 18]),
        (7, 10) => one(15, 5),
        // The music doors of Alsedo Cave.
        (3, 0) => Some([block(28, 4) << 16 | block(60, 9), block(18, 18)]),
        _ => None,
    }
}

#[derive(Default)]
struct Here {
    build: Option<&'static Build>,
}

impl Facts for Here {
    /// Asked first in every frame.
    fn key(&mut self, c: &Console) -> String {
        self.build = builds::of(c.rom);
        let [area, room] = self.build.map_or([0, 0], |build| place(build, c.ram));
        room_key(area, room)
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        let record = layer::record(self.build?, Which::Room);
        let [column, row] = layer::size(c.ram, record);
        (c.ram.u16(record + 0x22) != 0).then(|| [(column as usize + 1) * 16, (row as usize + 1) * 16])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        let machine = Machine { rom: c.rom, ram: c.ram, vdp: c.vdp };
        c.ram[DEMONSTRATION] & 0x80 == 0 && self.build.is_some_and(|build| wideview::is_in_play(build, &machine))
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        let Some(build) = self.build else { return 0 };
        let which = if layer == 0 { Which::Room } else { Which::Far };
        if layer != 0 && !layer::repeats(c.ram, layer::record(build, which)) {
            return 0;
        }
        layer::entry(build, c.rom, c.ram, which, x, y) as u16
    }
}

pub struct Art {
    builder: Builder<Here>,
    passage: Option<[i32; 2]>,
}

impl Art {
    pub fn new(run: u32) -> Art {
        Art { builder: Builder::new(Here::default(), Pace::default(), run), passage: None }
    }

    pub fn reset(&mut self) {
        self.builder.reset();
        self.passage = None;
    }

    pub fn after_frame(&mut self, c: &Console) {
        let now = self.builder.facts.build.and_then(|build| passage(build, c.rom, c.ram));
        if now.is_some() && self.passage.is_some() && now != self.passage {
            self.builder.reset();
        }
        self.passage = now;
        self.builder.after_frame(c);
    }

    /// The picture of the room with this key, once it is made.
    pub fn of(&self, key: &str) -> Option<&Picture> {
        self.builder.picture().filter(|picture| picture.key.split('#').next() == Some(key))
    }
}
