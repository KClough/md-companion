// SPDX-License-Identifier: GPL-3.0-only
//! The game's own pictures, read from the cartridge for the pages: the planets and the star, the starport, the ships from
//! above, the emblems of the starport's doors, the Science officer's pictures of other ships, and which globe each planet of
//! each star has.

use crate::addresses::{addresses_of, header_revision};
use crate::point::Point;
use crate::stars::Star;
use mdpages::ui::Colour;
use shared::Bytes;
use std::collections::HashMap;

const GLOBES: i32 = 0x0dde84;
const GLOBE_BYTES: i32 = 0x800;
const GLOBE_COUNT: i32 = 7;
const GLOBE_COLOURS: i32 = 0x0e1684;
/// The globe of the starport.
pub const STARPORT: u8 = 6;
const SENSOR_SHIPS: i32 = 0x0ecb04;
const SENSOR_COUNT: i32 = 24;
/// The game builds these colours from several places; read on its own sensor screen.
const SENSOR_INK: [u32; 16] = [
    0, 0x2222cc, 0xcccccc, 0x000000, 0xcc0000, 0xcccc00, 0xcc8800, 0x222222, 0x4422cc, 0x4466cc, 0x4488cc, 0xaaaaaa, 0x444444, 0x666666,
    0x888888, 0xcccccc,
];
/// Five pictures from right to up.
const OWN_SHIP: i32 = 0x07b42e;
const OWN_FRAMES: i32 = 5;
const STARPORT_COLOURS: i32 = 0x0136a2;
/// Each door's emblem: its left and right halves, and how far apart the game draws them.
const EMBLEMS: [(&str, i32, i32, usize); 4] =
    [("operations", 0x0880c2, 0x088182, 13), ("personnel", 0x0883c2, 0x088482, 10), ("shipyard", 0x088242, 0x088302, 14), ("trade", 0x088542, 0x088602, 15)];
/// Three pictures to a race: up, up and right, right. The last race is a ship not identified yet.
const ALIENS: i32 = 0x0e70e4;
const ALIEN_RACES: i32 = 15;
const ALIEN_FRAMES: i32 = 3;
const ALIEN_COLOURS: i32 = 0x0ecae4;
/// What stands on a surface, by its kind: ruins, a pyramid, an artefact, a lost piece of gear.
const SITES: i32 = 0x09ab84;
const SITE_COLOURS: i32 = 0x005616;
/// The kind of each star's planets, and a record for each kind that begins with its globe and colours.
const PLANET_KINDS: i32 = 0x074da4;
const KIND_RECORDS: i32 = 0x0749f2;
const KIND_RECORD: i32 = 15;
const ORBITS: i32 = 8;

type Palette = [Colour; 16];

/// A planet's globe: its shape, 1 to 6, and its colours, 0 to 15. The star's has shape 0.
pub type Globe = (u8, u8);

pub struct Picture {
    pub width: usize,
    pub height: usize,
    dots: Vec<u8>,
    /// Left, top, width and height of what is drawn in it.
    pub shown: [f32; 4],
}

impl Picture {
    fn empty(width: usize, height: usize) -> Picture {
        Picture { width, height, dots: vec![0; width * height], shown: [0.0, 0.0, width as f32, height as f32] }
    }

    /// Tiles laid column by column, as a sprite's are.
    fn tiles(&mut self, rom: &[u8], from: i32, [columns, rows]: [usize; 2], [left, top]: [usize; 2]) {
        for tile in 0..columns * rows {
            let (x0, y0) = (left + tile / rows * 8, top + tile % rows * 8);
            for dot in 0..64 {
                let byte = rom.u8(from + (tile * 32 + dot / 2) as i32) as u8;
                let colour = if dot % 2 == 1 { byte & 15 } else { byte >> 4 };
                if colour != 0 {
                    self.dots[(y0 + dot / 8) * self.width + x0 + dot % 8] = colour;
                }
            }
        }
    }

    fn done(mut self) -> Picture {
        let used = |n: &(usize, &u8)| *n.1 != 0;
        let all = || self.dots.iter().enumerate().filter(used).map(|(at, _)| [at % self.width, at / self.width]);
        let side = |n: usize| (all().map(|p| p[n]).min().unwrap_or(0), all().map(|p| p[n] + 1).max().unwrap_or(1));
        let ((x0, x1), (y0, y1)) = (side(0), side(1));
        self.shown = [x0, y0, x1 - x0, y1 - y0].map(|n| n as f32);
        self
    }

    fn square(rom: &[u8], from: i32, tiles: usize) -> Picture {
        let mut out = Picture::empty(tiles * 8, tiles * 8);
        out.tiles(rom, from, [tiles, tiles], [0, 0]);
        out.done()
    }

    /// The colour number used most.
    fn common(&self) -> usize {
        let mut count = [0; 16];
        self.dots.iter().filter(|&&c| c != 0).for_each(|&c| count[c as usize] += 1);
        (0..16).rev().max_by_key(|&n| count[n]).unwrap_or(0)
    }

    pub fn colour(&self, palette: &Palette, x: usize, y: usize) -> Colour {
        palette[self.dots[y * self.width + x] as usize]
    }
}

pub struct Art {
    pub globes: Vec<Picture>,
    pub sensors: Vec<Picture>,
    own: Vec<Picture>,
    aliens: Vec<Picture>,
    pub sites: Vec<Picture>,
    pub emblems: Vec<(&'static str, Picture)>,
    pub globe_ink: Vec<Palette>,
    pub sensor_ink: Palette,
    pub port_ink: Palette,
    pub alien_ink: Palette,
    pub site_ink: Palette,
    /// The globes of each star's planets, in the order of the game's own table, whose first planet is record 1.
    pub systems: HashMap<Point, Vec<Globe>>,
}

fn plain(rgb: u32) -> Colour {
    [(rgb >> 16) as u8, (rgb >> 8) as u8, rgb as u8, 255]
}

fn palette(rom: &[u8], from: i32, own: &[u32]) -> Palette {
    let level = |c: i32, shift: i32| (c >> shift & 7) as u8 * 34;
    std::array::from_fn(|n| match n {
        0 => [0; 4],
        _ if n <= own.len() => plain(own[n - 1]),
        _ => {
            let c = rom.u16(from + n as i32 * 2);
            [level(c, 1), level(c, 5), level(c, 9), 255]
        }
    })
}

impl Art {
    /// None for a cartridge whose addresses are not known.
    pub fn read(rom: &[u8], stars: &[Star]) -> Option<Art> {
        header_revision(rom)?;
        let a = addresses_of(rom);
        let at = |address: i32| a.code(address);
        let globes = (0..GLOBE_COUNT).map(|n| {
            let mut out = Picture::empty(64, 64);
            for quarter in 0..4 {
                let from = at(GLOBES) + n * GLOBE_BYTES + quarter as i32 * 512;
                out.tiles(rom, from, [4, 4], [(quarter & 1) * 32, (quarter >> 1) * 32]);
            }
            out.done()
        });
        let sensors = (0..SENSOR_COUNT).map(|n| {
            let mut out = Picture::empty(64, 32);
            out.tiles(rom, at(SENSOR_SHIPS) + n * 1024, [8, 4], [0, 0]);
            out
        });
        let emblems = EMBLEMS.iter().map(|&(id, left, right, apart)| {
            let mut out = Picture::empty(16 + apart, 24);
            out.tiles(rom, at(left), [2, 3], [0, 0]);
            out.tiles(rom, at(right), [2, 3], [apart, 0]);
            (id, out)
        });
        let kinds = |star: &Star| {
            let kind = |orbit: i32| rom.u8(at(PLANET_KINDS) + star.index * ORBITS + orbit);
            let record = |kind: i32| at(KIND_RECORDS) + kind * KIND_RECORD;
            let planets = (0..ORBITS).map(kind).filter(|&k| k != 0).map(|k| (rom.u8(record(k)) as u8, rom.u8(record(k) + 1) as u8));
            (star.place(), planets.collect())
        };
        Some(Art {
            globes: globes.collect(),
            sensors: sensors.collect(),
            own: (0..OWN_FRAMES).map(|n| Picture::square(rom, at(OWN_SHIP) + n * 512, 4)).collect(),
            aliens: (0..ALIEN_RACES * ALIEN_FRAMES).map(|n| Picture::square(rom, at(ALIENS) + n * 512, 4)).collect(),
            sites: (0..4).map(|n| Picture::square(rom, at(SITES) + n * 128, 2)).collect(),
            emblems: emblems.collect(),
            globe_ink: (0..16).map(|n| palette(rom, at(GLOBE_COLOURS) + n * 32, &[])).collect(),
            sensor_ink: palette(rom, 0, &SENSOR_INK[1..]),
            port_ink: palette(rom, at(STARPORT_COLOURS), &[]),
            // The game sets the first colours of these two apart from the rest.
            alien_ink: palette(rom, at(ALIEN_COLOURS), &[0xaa0000, 0xcc2200, 0x000000]),
            site_ink: palette(rom, at(SITE_COLOURS), &[0x2222cc, 0xcccccc, 0x222222]),
            systems: stars.iter().map(kinds).collect(),
        })
    }

    /// The commonest colour of a globe, for the light round it.
    pub fn tint(&self, (shape, colour): Globe) -> Colour {
        let globe = self.globes.get(shape as usize).map_or(0, Picture::common);
        self.globe_ink.get(colour as usize).map_or([0; 4], |ink| ink[globe])
    }
}

/// A picture of a ship and whether it is mirrored across and down.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Turned {
    pub frame: usize,
    pub mirrored: [bool; 2],
}

impl Turned {
    /// Our own ship on one of sixteen headings, 0 up and 4 right.
    pub fn own(step: usize) -> Turned {
        let (frame, mirrored) = match (20 - step % 16) % 16 {
            up @ 0..=4 => (up, [false, false]),
            up @ 5..=8 => (8 - up, [true, false]),
            up @ 9..=12 => (up - 8, [true, true]),
            up => (16 - up, [false, true]),
        };
        Turned { frame, mirrored }
    }

    /// Another race's on one of eight headings, 0 up and 2 right.
    pub fn alien(step: usize) -> Turned {
        let (frame, mirrored) = match step % 8 {
            n @ 0..=2 => (n, [false, false]),
            n @ 3..=4 => (4 - n, [false, true]),
            n @ 5..=6 => (n - 4, [true, true]),
            _ => (1, [true, false]),
        };
        Turned { frame, mirrored }
    }

    fn colour(self, picture: &Picture, palette: &Palette, x: usize, y: usize) -> Colour {
        let flip = |on: bool, n: usize, long: usize| if on { long - 1 - n } else { n };
        picture.colour(palette, flip(self.mirrored[0], x, picture.width), flip(self.mirrored[1], y, picture.height))
    }
}

impl Art {
    pub fn own_dot(&self, step: usize, x: usize, y: usize) -> Colour {
        let turned = Turned::own(step);
        turned.colour(&self.own[turned.frame], &self.port_ink, x, y)
    }

    pub fn alien_dot(&self, race: usize, step: usize, x: usize, y: usize) -> Colour {
        let turned = Turned::alien(step);
        let race = race.min(ALIEN_RACES as usize - 1);
        turned.colour(&self.aliens[race * ALIEN_FRAMES as usize + turned.frame], &self.alien_ink, x, y)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ships_are_turned_by_mirroring() {
        let of = |t: Turned| (t.frame, t.mirrored);
        assert_eq!([of(Turned::own(4)), of(Turned::own(0)), of(Turned::own(12))], [(0, [false, false]), (4, [false, false]), (0, [true, false])]);
        assert_eq!(of(Turned::own(8)), (4, [true, true]));
        assert_eq!([of(Turned::alien(0)), of(Turned::alien(2)), of(Turned::alien(4)), of(Turned::alien(6))],
            [(0, [false, false]), (2, [false, false]), (0, [false, true]), (2, [true, true])]);
    }
}
