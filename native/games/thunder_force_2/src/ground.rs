// SPDX-License-Identifier: GPL-3.0-only
//! The top view's ground enemies that the game has not woken yet, for the margins.
//!
//! Each top view has a list of up to 256 ground enemies at $FFB000, 8 bytes each: x and y in cells of 8 pixels in plane B's
//! world (2,048 by 2,048 pixels, going round), kind (0: none), strength, two bytes for its shots, a spare, and the number
//! of its record while it is awake (0: not awake). Every turn $3AC0 wakes those within 48 pixels left of and above the
//! console's picture, 16 right of it or just under it. It puts away those that leave, and shot ones stay in the list as a
//! wreck. None of them ever moves.
//!
//! A kind's record at $010260 (16 bytes) gives its sprites, tile word and size. Its routine, at $010110, may choose another
//! tile word: kind 2, a turret that opens and shuts, by the turn counter and its strength; kind 9 by the direction to the
//! ship. So for one that waits, both the place and the picture are the ones it has the moment it wakes.
//!
//! Nothing is woken, and flying enemies are not here: the game makes them at the picture's edge.

use shared::Bytes;
use widescreen::Sprite;

const LIST: usize = 0xb000;
const ENTRIES: usize = 256;
const KINDS: i32 = 0x10260;
/// Kinds 1 to 9 are enemies, 14 to 18 wrecks. 10 to 13 have no sprites, and 19 is an explosion, which never waits.
const LAST_KIND: i32 = 18;
const TURRET: i32 = 2;
const AIMING: i32 = 9;
const TURRET_POSES: i32 = 0x10b46;
const AIMING_POSES: i32 = 0x10c0c;
const AIM_TABLE: i32 = 0x1093c;
/// The ship's place in the picture, always the same in the top view.
const SHIP: [i32; 2] = [0x94, 0x5c];
/// Counts the game's turns.
const TURN: i32 = 0x9800;
/// Plane B's camera.
const CAMERA: [i32; 2] = [0x99a2, 0x99a4];
/// The middle of the console's picture.
const MIDDLE: [i32; 2] = [160, 112];

/// The copy of a place in the world, 2,048 pixels round, that is nearest to the middle of the picture.
fn near(place: i32, middle: i32) -> i32 {
    ((place - middle + 1024) & 2047) - 1024 + middle
}

/// The game's own direction, 0 to 15, from a place to the ship ($0108A2).
fn direction(rom: &[u8], dx: i32, dy: i32) -> i32 {
    let quadrant = (dx < 0) as i32 | ((dy < 0) as i32) << 1;
    let (run, rise) = (dx.abs() * 3, dy.abs() * 400);
    let steep = if quadrant < 2 { 4 } else { 12 };
    if run == 0 {
        return steep;
    }
    // Where the quotient does not fit, the processor leaves the number as it was.
    let slope = if rise / run > 0xffff { rise & 0xffff } else { rise / run };
    let step = [0x13, 0x42, 0x95, 0x1f6].iter().position(|&most| slope <= most);
    step.map_or(steep, |step| rom.u8(AIM_TABLE + quadrant * 4 + step as i32))
}

/// The enemies of one moment, with the tile word of each that waits, and 0 for the others.
struct Moment {
    list: [u8; ENTRIES * 8],
    tiles: [i32; ENTRIES],
}

pub struct Ground {
    /// As they were when the game built its latest sprites, and as they were for those now on show.
    built: Box<Moment>,
    shown: Box<Moment>,
    /// Plane B's camera at the latest build.
    camera: [i32; 2],
}

impl Default for Ground {
    fn default() -> Self {
        let nothing = || Box::new(Moment { list: [0; ENTRIES * 8], tiles: [0; ENTRIES] });
        Ground { built: nothing(), shown: nothing(), camera: [0; 2] }
    }
}

impl Ground {
    /// The game starts to build a turn's sprites.
    pub fn build(&mut self, rom: &[u8], ram: &[u8]) {
        let Moment { list, tiles } = &mut *self.built;
        list.copy_from_slice(&ram[LIST..][..ENTRIES * 8]);
        // The game chose the pictures the turn before.
        let camera = std::mem::replace(&mut self.camera, CAMERA.map(|at| ram.u16(at)));
        for (enemy, tile) in list.chunks_exact(8).zip(tiles) {
            let waits = (1..=LAST_KIND).contains(&enemy.u8(2)) && enemy[7] == 0;
            *tile = if waits { tile_of(rom, enemy, ram.u16(TURN), camera) } else { 0 };
        }
    }

    /// Those sprites go to the chip: the game may build the next ones before this picture is drawn.
    pub fn send(&mut self) {
        std::mem::swap(&mut self.built, &mut self.shown);
    }

    /// Nothing waits until the game builds its next list.
    pub fn clear(&mut self) {
        self.built.tiles.fill(0);
        self.shown.tiles.fill(0);
    }

    /// Adds the waiting enemies that touch a picture reaching `beyond` pixels past the console's, sideways and up and down.
    /// `origin` is plane B's place in this frame.
    pub fn waiting(&self, rom: &[u8], origin: [i32; 2], beyond: [i32; 2], extras: &mut Vec<Sprite>) {
        let Moment { list, tiles } = &*self.shown;
        for (enemy, &tile) in list.chunks_exact(8).zip(tiles).filter(|(_, &tile)| tile != 0) {
            let kind = KINDS + enemy.u8(2) * 16;
            let (wide, tall) = (rom.u8(kind + 4), rom.u8(kind + 5));
            let [x, y] = [0, 1].map(|n| near(enemy.u8(n) * 8 - origin[n as usize], MIDDLE[n as usize]));
            let across = x < 320 + beyond[0] && x + wide * 8 > -beyond[0];
            if !across || y >= 224 + beyond[1] || y + tall * 8 <= -beyond[1] {
                continue;
            }
            // Pieces of 4 by 4 cells, row by row, each with the tiles after the last one's ($00524E).
            let mut attr = tile;
            for (cy, cx) in (0..tall).step_by(4).flat_map(|cy| (0..wide).step_by(4).map(move |cx| (cy, cx))) {
                let (w, h) = ((wide - cx).min(4), (tall - cy).min(4));
                extras.push(Sprite { x: x + cx * 8, y: y + cy * 8, size: (w - 1) << 2 | (h - 1), attr, bank: false });
                attr += w * h;
            }
        }
    }
}

/// The tile word an enemy would have if it were awake.
fn tile_of(rom: &[u8], enemy: &[u8], turn: i32, camera: [i32; 2]) -> i32 {
    let kind = KINDS + enemy.u8(2) * 16;
    match enemy.u8(2) {
        TURRET => {
            let count = (enemy.u8(3) & 7) * 16 + turn - 1;
            rom.u16(kind + 2) + rom.u8(TURRET_POSES + (count >> 3 & 15))
        }
        AIMING => {
            let [dx, dy] = [0, 1].map(|n| {
                let own = rom.u8(kind + 6 + n) as i8 as i32;
                let n = n as usize;
                SHIP[n] - near(enemy.u8(n as i32) * 8 - camera[n], MIDDLE[n]) - own
            });
            rom.u16(AIMING_POSES + ((direction(rom, dx, dy) + 1 & 15) >> 1) * 2)
        }
        _ => rom.u16(kind + 2),
    }
}
