// SPDX-License-Identifier: GPL-3.0-only
//! A door that stays lit, for the widescreen picture round it.
//!
//! The game first sets the priority of every cell of plane A. Then it clears bit 6 of both layers' status, puts the new
//! room's blocks into work RAM while the old room is still on the screen, and last redraws the console's own part of the
//! plane: as a circle growing from the door (one in the back wall) or closing on it from the corners (one towards the
//! player), about a cell a frame. The camera does not move.
//!
//! So the sides are drawn from a copy of work RAM taken as the door began, and from the new room where the circle has
//! passed. Its radius is read from the console's picture in every frame. When a growing circle has left that picture it goes
//! on over the sides. Every frame is checked: each cell must be the old room's or the new one's, and the new ones must all
//! lie nearer to the door than the old ones, or all farther.

use crate::layers::{bar_rows, picture_cells, Layer, ORIGIN, PICTURE, WHOLE};
use shared::Bytes;
use widescreen::{h_scroll, plane_cell, v_scroll, Machine};

/// Cells a frame by which the new room spreads over the sides: the game's own rate at the door.
const SPREAD: f64 = 1.0;
/// Old and new cells overlap in their distance from the door by less than this.
const RAGGED: f64 = 2.0;
/// Asha's place in the room.
const ASHA: [i32; 2] = [0xa122, 0xa226];
/// The circle's centre in the room, in pixels.
const CENTRE: [i32; 2] = [0xcc4a, 0xcc4c];

/// The room it leads to, and the cell it was taken from.
pub type Key = [i32; 4];

#[derive(Clone, Copy, Debug, PartialEq)]
enum Wipe {
    /// Only the old room shows.
    None,
    Grows,
    Closes,
}

/// A part of the room: left, top, width and height in pixels.
pub type Area = [i32; 4];

pub struct Door {
    pub key: Key,
    /// Work RAM as the door began.
    pub old: Vec<u8>,
    was: [Option<Layer>; 2],
    /// The circle's centre and radius, in cells: the new room is inside a growing one and outside a closing one.
    centre: [f64; 2],
    wipe: Wipe,
    radius: f64,
    /// Asha walks again: only the sides beyond a growing circle still show the old room.
    pub resumed: bool,
    /// The layer behind is still the old room's.
    pub old_behind: bool,
    /// For a row of cells, by its low six bits: $8000 where the game has changed the priority of the old room's.
    priority: [i32; 64],
    /// The room's pixel at the top-left of the picture.
    corner: [i32; 2],
}

fn same_place(a: Option<Layer>, b: Option<Layer>) -> bool {
    a.zip(b).is_some_and(|(a, b)| (a.base, a.x, a.y) == (b.base, b.x, b.y))
}

fn differs(a: i32, b: i32) -> bool {
    (a ^ b) & PICTURE != 0
}

impl Door {
    /// The picture was wide a frame ago and Asha no longer walks: a door, when the old room is still whole in memory.
    pub fn begin(m: &Machine) -> Option<Door> {
        let was = [0, 1].map(|plane| Layer::read(m.ram, plane, false));
        if m.ram.u8(0xc716) != 0xc0 || !was[0]?.is_on(m, 0, m.ram, PICTURE) {
            return None;
        }
        let [x, y] = ASHA.map(|at| m.ram.u16(at) - ORIGIN >> 3);
        Some(Door {
            key: [m.ram.u16(0xcbb2), m.ram.u16(0xcbb4), x, y],
            old: m.ram.to_vec(),
            was,
            centre: [0.0; 2],
            wipe: Wipe::None,
            radius: 0.0,
            resumed: false,
            old_behind: false,
            priority: [0; 64],
            corner: [0; 2],
        })
    }

    fn distance(&self, x: i32, y: i32) -> f64 {
        (f64::from(x) - self.centre[0]).hypot(f64::from(y) - self.centre[1])
    }

    /// How far an area reaches from the circle's centre, in cells.
    fn reach(&self, [x, y, wide, high]: Area) -> f64 {
        let most = |from: i32, long: i32, centre: f64| {
            let ends = [from >> 3, (from + long + 7) >> 3];
            ends.map(|end| (f64::from(end) - centre).abs()).into_iter().fold(0.0, f64::max)
        };
        most(x, wide, self.centre[0]).hypot(most(y, high, self.centre[1]))
    }

    /// Asha walks again, so the console's picture is all of the new room. False when the last circle has crossed `whole`,
    /// what the bigger picture shows.
    pub fn resume(&mut self, whole: Area) -> bool {
        (self.resumed, self.old_behind) = (true, false);
        self.radius += SPREAD;
        self.wipe == Wipe::Grows && self.radius < self.reach(whole)
    }

    /// A frame in which Asha does not walk. False when the picture is not made of the two rooms only.
    pub fn follow(&mut self, m: &Machine) -> bool {
        let new = Layer::read(m.ram, 0, true);
        let (Some(new), Some(was)) = (new, self.was[0]) else { return false };
        if !same_place(Some(new), Some(was)) {
            return false;
        }
        // Where four cells meet: half a cell from the middle of each.
        self.centre = CENTRE.map(|at| f64::from(m.ram.u16(at) - ORIGIN >> 3) - 0.5);
        let (columns, rows) = picture_cells(m);
        let bar = bar_rows(m);
        self.corner = new.shown(m, 0, bar * 8);
        self.priority = [0; 64];
        // How near and how far the cells of each room lie where the rooms differ.
        let none = (f64::MAX, -1.0);
        let (mut olds, mut news) = (none, none);
        let v = v_scroll(m.vdp, 0);
        for line in (bar..rows).map(|row| row * 8) {
            let [left, top] = new.shown(m, 0, line);
            if left != self.corner[0] {
                return false;
            }
            let h = h_scroll(m.vdp, 0, line);
            let y = top + line >> 3;
            let mut known = false;
            for column in 0..columns {
                let shown = plane_cell(m.vdp, 0, column * 8 - h >> 3, line + v >> 3);
                let x = left + column * 8 >> 3;
                let (stale, fresh) = (was.entry(&self.old, x, y), new.entry(m.ram, x, y));
                let is_old = !differs(shown, stale);
                if is_old && !known {
                    self.priority[(y & 63) as usize] = (shown ^ stale) & 0x8000;
                    known = true;
                }
                if !is_old && differs(shown, fresh) {
                    return false;
                }
                if differs(stale, fresh) {
                    let far = self.distance(x, y);
                    let (near, most) = if is_old { &mut olds } else { &mut news };
                    (*near, *most) = (far.min(*near), far.max(*most));
                }
            }
        }
        // In the frame in which the status changes, the game's own record lacks the bits for a layer that repeats during the
        // picture's first lines, so the old record is asked first.
        let behind = Layer::read(m.ram, 1, true);
        self.old_behind = same_place(behind, self.was[1]) && self.was[1].is_some_and(|was| was.is_on(m, 1, &self.old, WHOLE));
        if !self.old_behind && behind.is_some_and(|behind| !behind.is_on(m, 1, m.ram, WHOLE)) {
            return false;
        }
        if olds.1 < 0.0 {
            // Nothing of the old room is left. A change seen whole at once begins at the picture's corners. While the
            // rooms do not differ yet, as the blocks are replaced in the middle of a frame, the sides stay as they were.
            match self.wipe {
                Wipe::Closes => self.radius = -1.0,
                Wipe::Grows => self.radius += SPREAD,
                Wipe::None if news.1 >= 0.0 => {
                    let [x, y] = self.corner;
                    (self.wipe, self.radius) = (Wipe::Grows, self.reach([x, y, columns * 8, rows * 8]));
                }
                Wipe::None => {}
            }
        } else if news.1 < 0.0 {
            self.wipe = Wipe::None;
        } else if olds.1 <= news.0 + RAGGED {
            (self.wipe, self.radius) = (Wipe::Closes, olds.1);
        } else if news.1 <= olds.0 + RAGGED {
            (self.wipe, self.radius) = (Wipe::Grows, news.1);
        } else {
            return false;
        }
        true
    }

    /// The circle has reached a cell past the console's picture.
    fn has_passed(&self, x: i32, y: i32) -> bool {
        match self.wipe {
            Wipe::None => false,
            Wipe::Grows => self.distance(x, y) <= self.radius,
            Wipe::Closes => self.distance(x, y) > self.radius,
        }
    }

    /// Past the wall or floor of a smaller new room, which a growing circle has reached: all is black there at once, or a
    /// strip of the old room would show behind a black gap.
    fn is_past_wall(&self, new: Option<Layer>, x: i32, y: i32) -> bool {
        let beyond = |at: i32, end: i32, centre: f64| at >= end && self.radius >= f64::from(end) - centre;
        self.wipe == Wipe::Grows
            && new.is_some_and(|new| beyond(x, new.width(), self.centre[0]) || beyond(y, new.height(), self.centre[1]))
    }

    /// A cell is past the edges of the room that shows there.
    pub fn is_outside(&self, new: Option<Layer>, x: i32, y: i32) -> bool {
        let is_new = self.has_passed(x, y.max(0)) || self.is_past_wall(new, x, y);
        if is_new { new } else { self.was[0] }.is_none_or(|room| room.is_outside(x, y))
    }

    /// A cell of plane A that is on the console's picture.
    fn on_console(&self, m: &Machine, x: i32, y: i32) -> Option<i32> {
        let (columns, rows) = picture_cells(m);
        let [left, line] = [x * 8 - self.corner[0], y * 8 - self.corner[1]];
        if self.resumed || left <= -8 || line <= -8 || left >= columns * 8 || line >= rows * 8 {
            return None;
        }
        let h = h_scroll(m.vdp, 0, line.max(0));
        Some(plane_cell(m.vdp, 0, left - h >> 3, line + v_scroll(m.vdp, 0) >> 3))
    }

    /// A cell of the room as the console shows it, or would show it past its edges.
    pub fn cell(&self, m: &Machine, new: Option<Layer>, x: i32, y: i32) -> i32 {
        let row = y.max(0);
        let shown = self.on_console(m, x, row);
        if let Some(shown) = shown.filter(|_| y >= 0) {
            return shown;
        }
        let entry = |layer: Option<Layer>, ram: &[u8]| layer.map_or(0, |layer| layer.entry(ram, x, y));
        let (fresh, stale) = (entry(new, m.ram), entry(self.was[0], &self.old));
        if fresh == stale {
            return fresh;
        }
        let is_new = shown.map_or_else(|| self.has_passed(x, row), |shown| !differs(shown, fresh));
        if is_new { fresh } else { stale ^ self.priority[(row & 63) as usize] }
    }

    /// The old room's layer behind.
    pub fn behind(&self) -> Option<Layer> {
        self.was[1]
    }
}
