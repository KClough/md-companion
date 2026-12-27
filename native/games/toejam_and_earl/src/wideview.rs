// SPDX-License-Identifier: GPL-3.0-only
//! ToeJam & Earl's widescreen: on an island in single-screen play, the island goes on around the console's picture,
//! with the sky or the clouds behind it, the people and things on it, and the status bar split into the two corners.
//!
//! The map is read from work RAM and drawn with the game's tables of 16 by 8 tiles a square (ROM $001612 and $001670,
//! US revision 00). Past the map's edge is what the game's own row writer puts there ($00183E, $00188A): the sea on
//! levels 1 and 26, nothing elsewhere.

use crate::far;
use crate::level::{CAMERA_X, CAMERA_Y, MAP_BYTES, MAP_COLS, MAP_ROWS, P1_MAP, P1_MAP_LEVEL, SPLIT_SCREEN};
use mdengine::genesis::Mem;
use mdengine::game::Watches;
use shared::Bytes;
use widescreen::{is_dark, plane_cell, plane_row, Change, Corners, Layer, Machine, Margins, Panel, Place, Round, Scene, Sprite, To};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
/// The status bar, whose last lines the game leaves empty, and the column that splits it so that the icon of player 1
/// stays whole.
const BAR: Panel = Panel { lines: 40, bottom: true, to: To::Corners(Corners { split: 168, below: 0, blank: 8, ends: widescreen::Ends::None }) };
/// The sprites of the status bar.
const BAR_SPRITES: core::ops::Range<usize> = 11..23;
const NOWHERE: Place = Place::Round(Sprite { x: 0, y: 0x4000, size: 0, attr: 0, bank: false });
/// Rows of cells of the playfield above the status bar.
const FIELD_ROWS: i32 = 23;
const GROUND_TILES: i32 = 0x09_849c;
const ROAD_TILES: i32 = 0x09_fe9c;
const SEA_TILE: i32 = 0x52;
/// An empty cell as the game writes it: tile 0, in front.
const EMPTY_CELL: i32 = 0x8000;
/// Cells that may differ from plane A, and map squares that may: a hidden path appears square by square.
const DIFFERENT_CELLS: usize = 24;
const CHANGING_SQUARES: usize = 2;

/// The name-table entry of plane A for cell `x`, `y` of a level's map.
fn entry(rom: &[u8], map: &[u8], level: i32, x: i32, y: i32) -> i32 {
    let (column, row) = ((x >> 4) - 1, (y >> 3) - 1);
    let word = if (0..MAP_COLS).contains(&column) && (0..MAP_ROWS).contains(&row) {
        map.u16((row * MAP_COLS + column) * 2)
    } else if level == 1 || level == 26 {
        SEA_TILE
    } else {
        return EMPTY_CELL;
    };
    let (x, y) = (x & 15, y & 7);
    let cell = |table: i32, shape: i32, x: i32| rom.u16(table + (shape << 8) + (y << 5) + (x << 1));
    // Bits 8 to 12: a road over the ground, mirrored with bit 12. Bits 0 to 7: the ground, mirrored with bit 7.
    let road = word >> 8 & 0x1f;
    let mut found = 0;
    if road & 0x10 != 0 {
        if road & 0x0f != 0 {
            found = cell(ROAD_TILES, (road & 0x0f) - 1, 15 - x);
            if found != 0 {
                found ^= 0x0800;
            }
        }
    } else if road != 0 {
        found = cell(ROAD_TILES, road - 1, x);
    }
    if found == 0 {
        found = if word & 0x80 != 0 { cell(GROUND_TILES, word & 0x7f, 15 - x) ^ 0x0800 } else { cell(GROUND_TILES, word & 0xff, x) };
    }
    found | 0x8000
}

/// The chip is set for an island in single-screen play: 320 wide, planes of 64 by 32 cells, the status bar's window.
fn play_layout(m: &Machine) -> bool {
    let reg = &m.vdp.reg;
    reg[12] & 1 != 0 && reg[16] == 0x01 && reg[11] & 7 == 0 && reg[17] == 0 && reg[18] == 0x97
}

fn in_play(m: &Machine) -> bool {
    (1..=26).contains(&m.ram.u8(P1_MAP_LEVEL)) && m.ram.u8(SPLIT_SCREEN) == 0 && play_layout(m)
}

fn camera(m: &Machine) -> (i32, i32) {
    (m.ram.u16(CAMERA_X), m.ram.u16(CAMERA_Y))
}

/// Plane A shows the level map at the camera, but for a square or two that the game is still drawing.
fn shows_map(m: &Machine) -> bool {
    let (vdp, level, map) = (m.vdp, m.ram.u8(P1_MAP_LEVEL), &m.ram[P1_MAP as usize..][..MAP_BYTES]);
    let (cam_x, cam_y) = camera(m);
    let scroll = vdp.vram.u16((vdp.reg[13] as i32 & 0x3f) << 10);
    let plane = (-scroll >> 3 & 63, vdp.vsram[0] as i32 >> 3 & 31);
    let mut different = 0;
    let mut squares = Vec::new();
    for y in 0..FIELD_ROWS {
        for x in 0..SCREEN_WIDTH / 8 {
            let world = ((cam_x >> 3) + x, (cam_y >> 3) + y);
            if plane_cell(vdp, 0, plane.0 + x, plane.1 + y) != entry(m.rom, map, level, world.0, world.1) {
                different += 1;
                let square = (world.1 >> 3, world.0 >> 4);
                if !squares.contains(&square) {
                    squares.push(square);
                    if squares.len() > CHANGING_SQUARES && different > DIFFERENT_CELLS {
                        return false;
                    }
                }
            }
        }
    }
    different <= DIFFERENT_CELLS || squares.len() <= CHANGING_SQUARES
}

#[derive(Default)]
pub struct Island {
    size: Change,
    level: i32,
    /// The map as the picture's first line found it.
    map: Vec<u8>,
}

impl Scene for Island {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let asked = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT);
        let want = asked && in_play(m) && shows_map(m);
        let on = self.size.step(want, is_dark(m.vdp), !asked);
        round.extras.clear();
        on.then(|| round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT))
    }

    /// The game moves its camera, its things and the chip's scroll in the vertical blank before this.
    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.panel = (round.asked.displays_at_edges && play_layout(m)).then_some(BAR);
        round.extras.clear();
        if !self.size.on || is_dark(m.vdp) || !in_play(m) || !shows_map(m) {
            return false;
        }
        self.level = m.ram.u8(P1_MAP_LEVEL);
        self.map.clear();
        self.map.extend_from_slice(&m.ram[P1_MAP as usize..][..MAP_BYTES]);
        let at = camera(m);
        // Plane B, 64 by 32 cells of sky or clouds, repeats.
        round.layers = [Layer::at(at.0, at.1), Layer::at(0, 0)];
        let listed = far::sprite_list(m.vdp, &mut round.extras);
        far::take(m, round, self.level, at, &listed);
        for (n, place) in round.sprites.iter_mut().enumerate() {
            *place = if BAR_SPRITES.contains(&n) || !listed[n] { NOWHERE } else { Place::Game };
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 0 {
            (x..).zip(row).for_each(|(x, cell)| *cell = entry(m.rom, &self.map, self.level, x, y));
        } else {
            plane_row(m.vdp, 1, x, y, row);
        }
    }

    fn power_on(&mut self, _mem: &Mem, _watches: &mut Watches) {
        *self = Island::default();
    }
}
