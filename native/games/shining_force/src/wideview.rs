// SPDX-License-Identifier: GPL-3.0-only
//! A picture bigger than the console's 256 by 224 in the towns, on the roads and in the battles. The close-up of a blow, the
//! title and the menus over the whole screen keep the console's size.

use crate::ground::{Follower, Ground, HEIGHT, NOBODY, SIDE, SQUARE, UNIT, UNITS, WIDTH};
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{is_dark, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

/// The slot of the unit that is moving: the game shows it with sprites of its own.
const MOVING: i32 = 0xb4d3;
/// The sprite of the first unit in the chip's list, and the size of 24 by 24.
const FIRST_SPRITE: usize = 22;
const UNIT_SIZE: i32 = 10;

#[derive(Default)]
pub struct Field {
    follower: Follower,
    ground: Ground,
}

impl Field {
    /// The chip can take the new squares and the scroll during vertical blanking: looks again as the first line is drawn.
    fn settle(&mut self, m: &Machine) -> bool {
        if self.ground.shows(m.rom, m.ram, m.vdp) {
            return true;
        }
        if !self.ground.field || is_dark(m.vdp) {
            return false;
        }
        let was = self.ground.layer;
        let Some(now) = Ground::read(m.ram, m.vdp).filter(|g| g.field) else { return false };
        (self.ground, self.follower.last) = (now, now);
        now.shows(m.rom, m.ram, m.vdp) || was.y == now.layer.y && half_copied(&now, was.x - now.layer.x, m)
    }

    /// The units outside the console's picture, whose sprites the game parks. The chip still has their tiles and step.
    fn place(&self, m: &Machine, round: &mut Round) {
        round.sprites = [Place::Game; 80];
        if !self.ground.field {
            return;
        }
        let (ram, vram) = (m.ram, &m.vdp.vram[..]);
        let table = (m.vdp.reg[5] as i32 & 127) << 9;
        let [left, top] = self.ground.corner(m.vdp);
        for n in (0..32).filter(|&n| n != ram.u8(MOVING)) {
            let unit = UNITS + n * UNIT;
            let (column, row) = (ram.u8(unit + 1), ram.u8(unit + 2));
            let slot = FIRST_SPRITE + n as usize;
            let at = table + slot as i32 * 8;
            // $99CC scrolls parked places too, so that 1 may be 5 or 9 until the next square is drawn.
            let parked = vram.u16(at + 6) < SQUARE || vram.u16(at) < SQUARE;
            if ram.u8(unit) == NOBODY || vram.u8(at + 2) != UNIT_SIZE || !parked || !self.ground.has(column * SIDE, row * SIDE) {
                continue;
            }
            let (x, y) = (column * SQUARE - left, row * SQUARE - top - 8);
            if x <= -SQUARE || x >= WIDTH || y <= -SQUARE || y >= HEIGHT {
                round.sprites[slot] = Place::Round(Sprite { x, y, size: UNIT_SIZE, attr: vram.u16(at + 4), bank: false });
            }
        }
    }
}

/// At a step sideways the copy may still run on the first line: whole rows of the new picture stand above rows of the old.
fn half_copied(now: &Ground, dx: i32, m: &Machine) -> bool {
    if dx.abs() != SQUARE {
        return false;
    }
    let vdp: &Vdp = m.vdp;
    let [columns, rows] = now.inside(vdp);
    let (mut fresh, mut old) = (false, false);
    for y in rows {
        let is = |by: i32| columns.clone().all(|x| now.on_plane(vdp, x, y) == now.tile(m.rom, m.ram, x + by, y));
        old |= !is(0);
        if !is(dx / 8) {
            if old {
                return false;
            }
            fresh = true;
        }
    }
    fresh && old
}

impl Scene for Field {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        round.primary = 1;
        self.ground = self.follower.step(m.rom, m.ram, m.vdp)?;
        round.parked = self.ground.field.then_some(1);
        self.place(m, round);
        Some(round.asked.centred(WIDTH, HEIGHT))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        let was = self.ground.layer;
        let ready = self.settle(m);
        let layer = self.ground.layer;
        round.layers[1] = layer;
        if (was.x, was.y) != (layer.x, layer.y) {
            self.place(m, round);
        }
        ready
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 1 {
            for (x, cell) in (x..).zip(row) {
                *cell = self.ground.tile(m.rom, m.ram, x, y);
            }
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if !self.ground.has(x, y) {
                *cell = BLACK;
            }
        }
    }
}
