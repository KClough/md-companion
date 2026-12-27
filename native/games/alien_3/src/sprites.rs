// SPDX-License-Identifier: GPL-3.0-only
//! Actors around the console's picture: those the game leaves out of its sprites, and those it has not made yet.

use crate::level::{actors, Level, RIPLEY};
use shared::Bytes;
use widescreen::Sprite;

/// The most pieces shown around the picture.
const MOST: usize = 128;
/// The most pieces of one frame, against a damaged list.
const PIECES: i32 = 72;

/// Where a frame's pieces go.
struct Out<'a> {
    rom: &'a [u8],
    ram: &'a [u8],
    level: &'a Level,
    /// The picture's sides, from the console's corner.
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
    all: Vec<Sprite>,
}

impl Out<'_> {
    /// Keeps a piece that reaches outside the console's picture and into the bigger one.
    fn add(&mut self, s: Sprite) {
        let (right, bottom) = (s.x + s.width(), s.y + s.height());
        let seen = s.x < self.right && s.y < self.bottom && right > self.left && bottom > self.top;
        let inside = s.x >= 0 && s.y >= 0 && right <= 320 && bottom <= 224;
        if self.all.len() < MOST && seen && !inside {
            self.all.push(s);
        }
    }

    fn offset(&self, frame: i32) -> i32 {
        let table = self.level.at.frames;
        table.wrapping_add(self.rom.address(table + 4 * frame))
    }

    fn there(&self, at: i32, bytes: i32) -> bool {
        at >= 0 && at as i64 + bytes as i64 <= self.rom.len() as i64
    }

    /// The pieces of a frame, as $12D4C and $12D9A read them. A negative header ($12C5C) lists ordinary frames at offsets
    /// that add up; each starts with its own tile and adds up its own pieces' offsets.
    fn frame(&mut self, id: i32, mut x: i32, mut y: i32, colour: i32) {
        let at = self.offset(id);
        if !self.there(at, 4) {
            return;
        }
        if self.rom.s16(at) >= 0 {
            return self.ordinary(id, at, x, y, colour);
        }
        for p in (at + 2..).step_by(6).take_while(|&p| p + 6 <= self.rom.len() as i32) {
            let part = self.rom.s16(p);
            if part < 0 {
                break;
            }
            x += self.rom.s16(p + 2);
            y += self.rom.s16(p + 4);
            let at = self.offset(part);
            if !self.there(at, 4) || self.rom.s16(at) < 0 {
                break;
            }
            self.ordinary(part, at, x, y, colour);
        }
    }

    /// Each frame names its first tile in work RAM, even where several use the same place in video memory.
    fn ordinary(&mut self, id: i32, at: i32, mut x: i32, mut y: i32, colour: i32) {
        let first = self.ram.u16(self.level.at.tiles + id * 2) | colour;
        let count = self.rom.u8(at + 3) + 1;
        if first == 0 || count > PIECES || !self.there(at, 4 + 8 * count) {
            return;
        }
        for p in (at + 4..).step_by(8).take(count as usize) {
            x += self.rom.s16(p);
            y += self.rom.s16(p + 2);
            self.add(Sprite { x, y, size: self.rom.u8(p + 4), attr: (first + self.rom.u16(p + 6)) & 0xffff, bank: false });
        }
    }
}

/// The frame an actor will have when the game makes it, and where, in pixels of the level.
#[derive(Debug, PartialEq)]
struct Pose {
    id: i32,
    x: i32,
    y: i32,
}

/// An actor that still waits as its code at place `n` of the block flags, as $CDFE sorts them. Before the camera and the
/// late levels' four pixels at $12D16.
fn resting(r: &[u8], l: &Level, n: i32, kind: i32) -> Option<Pose> {
    let (x, y) = (n / l.height * 16, n % l.height * 16);
    let [player, player_y] = RIPLEY.map(|at| r.s16(at));
    let code = |n: i32| l.flag(r, n) & 31;
    let solid = |code: i32| (1..=9).contains(&code);
    let pose = |id, x, y| Some(Pose { id, x, y });
    if kind == 30 {
        // $CE3E only makes these inside a passage. $14606 tests the square to the right for a ladder, then faces Ripley on
        // that axis.
        return match (l.layer, code(n + l.height)) {
            (0, _) => None,
            (_, 7) => pose(if y + 4 < player_y { 0x1c } else { 0x18 }, x + 8, y - 28),
            _ => pose(if x + 8 < player { 8 } else { 12 }, x - 24, y - 28),
        };
    }
    if l.layer != 0 {
        return None;
    }
    let awake = r.u16(0x334a) != 0;
    match kind {
        // $CF7C, $1A4C0
        18 => pose(0xc4, x - 8, y - 24),
        // $17908 and $17264 hide the two ambushes until Ripley enters one of the rectangles tested by $11F5C, in this order.
        20 => {
            let (dx, dy) = (player - (x - 24), player_y - y);
            if !awake || !(112..=224).contains(&dy) || !(-64..=96).contains(&dx) {
                return None;
            }
            // $1799C and $17A30 check the landing square before yielding. When it is already solid the ground routine
            // supplies the pose.
            let id = if solid(code(n + 4)) {
                if dx < 0 { 4 } else { 0 }
            } else if dx >= 32 {
                0x36
            } else {
                0x37
            };
            pose(id, x - 24, y)
        }
        21 => {
            let (dx, dy) = (player - x, player_y - (y - 16));
            let near = awake && (-64..=32).contains(&dy) && (-128..=160).contains(&dx);
            near.then_some(Pose { id: if dx <= 16 { 0x2e } else { 0x28 }, x, y: y - 16 })
        }
        // $D040, $183F0
        22 => pose(if player < x { 4 } else { 0 }, x, y - 48),
        // $D0BC, $17FEE
        23 => pose(if player < x { 12 } else { 8 }, x, y - 24),
        // $D08A, $17A98. $11F9A treats placement codes as empty.
        24 => {
            if !solid(code(n - l.height - 1)) {
                return pose(if x - 16 < player { 12 } else { 8 }, x - 16, y - 24);
            }
            // Both branches at $17BAA and $17BDE give the first hanging frame +4. Only later ticks can turn it the other way.
            let top = y + if (9..=12).contains(&l.number) { 0 } else { 8 };
            let drops = awake && (x - 112..=x - 16).contains(&player) && (0..=128).contains(&(player_y - top));
            pose(if drops { 0x38 } else { 0x14 }, x - 16, top)
        }
        // $D118 and $D142 use opposite variants at $14CC6.
        26 => pose(0x94, x, y),
        27 => pose(0x8d, x, y),
        // $D16C, $21D0C
        28 => pose(0x61, x, y - 24),
        // $CE68, $14DF6
        29 => pose(0x156, x - 1, y - 4),
        _ => None,
    }
}

/// What to show around the console's picture, which has its corner at (`cx`, `cy`) of the level.
pub fn beyond(rom: &[u8], ram: &[u8], level: &Level, [cx, cy]: [i32; 2], width: i32, height: i32) -> Vec<Sprite> {
    let (left, top) = (-((width - 320) >> 1), -((height - 224) >> 1));
    let (right, bottom) = (width + left, height + top);
    let mut out = Out { rom, ram, level, left, top, right, bottom, all: Vec::new() };
    let shift = if level.number >= 17 { 4 } else { 0 };
    // The chip already has the pieces of nearby actors, including any that straddle the edge. Repeat only the normal frames
    // left out at $12D18.
    for a in actors(level).filter(|a| ram.u16(a + 2) & 0x1051 == 1) {
        let (x, y) = (ram.s16(a + 4) - cx, ram.s16(a + 8) - cy - shift);
        if !(-63..320).contains(&x) || !(-127..224).contains(&y) {
            out.frame(ram.u16(a + 42) + ram.u16(a + 44), x, y, (ram.u8(a + 1) & 8) << 10);
        }
    }
    // Until an actor is made the grid still holds its code. The game clears it at $CDEA, so the live actor takes over
    // without a second copy.
    let span = |from: i32, long: i32, after: i32, most: i32| ((from - 64) >> 4).max(0)..(((from + long + after) >> 4) + 1).min(most);
    for x in span(cx + left, width, 64, level.width) {
        for y in span(cy + top, height, 80, level.height) {
            let n = x * level.height + y;
            let tag = level.flag(ram, n);
            if tag & 32 != level.layer {
                continue;
            }
            let (px, py) = (x * 16 - cx, y * 16 - cy - shift);
            match tag & 31 {
                // $CF60 and $1B728: the prisoner's animation follows bits 3 and 4 of the level's tick.
                11 => out.frame(0x4f + (ram.u8(0x801) >> 3 & 3), px, py - 52, 0),
                // $CED0 and $1AFB0
                kind @ 12..=17 => out.frame(0xca + kind - 12, px, py - 8, 0),
                kind @ 18.. => {
                    if let Some(pose) = resting(ram, level, n, kind) {
                        out.frame(pose.id, pose.x - cx, pose.y - cy - shift, 0);
                    }
                }
                _ => {}
            }
        }
    }
    out.all
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::level::tests::level;

    #[test]
    fn an_ambush_stays_hidden_until_ripley_is_near() {
        let (mut ram, level) = level();
        let n = 10 * 30 + 4;
        assert_eq!(resting(&ram, &level, n, 20), None);
        ram[0x334b] = 1;
        ram[0x334d] = 200;
        ram[0x3351] = 200;
        assert_eq!(resting(&ram, &level, n, 20), Some(Pose { id: 0x36, x: 136, y: 64 }));
        // Ground four squares below.
        ram[level.at.flags as usize + n as usize + 4] = 1;
        assert_eq!(resting(&ram, &level, n, 20), Some(Pose { id: 0, x: 136, y: 64 }));
    }

    #[test]
    fn only_what_reaches_outside_the_picture_is_added() {
        let (ram, level) = level();
        let mut out = Out { rom: &[], ram: &ram, level: &level, left: -80, top: 0, right: 400, bottom: 224, all: Vec::new() };
        for x in [-90, -10, 100, 318, 401] {
            out.add(Sprite { x, y: 50, ..Sprite::default() });
        }
        assert_eq!(out.all.iter().map(|s| s.x).collect::<Vec<_>>(), [-10, 318]);
    }
}
