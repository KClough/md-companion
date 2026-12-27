// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen picture: around the console's own, the rest of the maze.
//!
//! In play both planes read one table of 64 by 64 cells at $E000, which holds the whole maze, painted when the maze
//! is made and again square by square as it changes. So the surroundings are the game's own cells. The maze has no edge
//! on the screen: the table repeats, and the game itself shows the first column again past the last one. The floor's
//! pattern is picked by a word the game steps as it paints, so it cannot be rebuilt from the layout.
//!
//! What stands in the maze outside the console's picture is read from the object records, which the game finds
//! through a grid of pointers, one long for each square ($1D6E2).

use crate::maze::{self, CAMERA_ACTUAL_X, CAMERA_Y, MODE, PANEL_WIDTH, PIXELS, SIDE, SQUARE};
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{h_scroll, is_dark, plane_row, v_scroll, Grow, Layer, Machine, Margins, Mark, MarkKind, Round, Scene, Sprite};

const SCREEN_W: i32 = 320;
const SCREEN_H: i32 = 224;
const GRID: i32 = 0xc246;
/// The words from which the sprite builder ($1BA06) takes a sprite's place off the camera's.
const ANCHOR: [i32; 2] = [4, 8];
/// The counts and lists of the records, as pointers to record + 6, that the game puts into its own sprite table.
const DRAWN: [[i32; 2]; 2] = [[0xeb74, 0xeb78], [0xeb76, 0xed78]];

/// The chip in the 320-wide mode with 64 by 64 planes, one scroll value, and both planes at $E000.
fn play_layout(vdp: &Vdp) -> bool {
    let r = &vdp.reg;
    r[12] & 0x81 == 0x81 && r[16] == 0x11 && r[11] & 7 == 0 && r[2] & 0x38 == 0x38 && r[4] & 7 == 7
}

/// Whether a maze is in play, not the title, a menu or the attract maze.
pub fn in_maze(vdp: &Vdp, ram: &[u8]) -> bool {
    ram.u8(MODE) != 0 && play_layout(vdp)
}

/// The maze pixel at the top left of the console's picture across: the chip's own scroll of plane B.
fn camera_x(vdp: &Vdp) -> i32 {
    -h_scroll(vdp, 1, 0) & (PIXELS - 1)
}

/// The records in the game's own sprite list.
fn drawn_by_game(ram: &[u8]) -> Vec<i32> {
    let listed = |[count, list]: [i32; 2]| {
        (0..ram.u16(count).min(80)).map(move |i| ram.u32(list + i * 4)).filter(|p| p >> 16 == 0xff).map(|p| (p & 0xffff) as i32 - 6)
    };
    DRAWN.into_iter().flat_map(listed).collect()
}

/// The sprites outside what the console shows of its own picture, `shown` columns wide, as far as `margins` reach.
fn far_sprites(ram: &[u8], shown: i32, margins: Margins, out: &mut Vec<Sprite>) {
    let camera = [ram.u16(CAMERA_ACTUAL_X), ram.u16(CAMERA_Y)];
    let drawn = drawn_by_game(ram);
    let Margins { left, right, top, bottom } = margins;
    // A record stands on its square, give or take its own offsets: one square of slack.
    let columns = (camera[0] - left).div_euclid(SQUARE) - 1..=(camera[0] + SCREEN_W + right).div_euclid(SQUARE) + 1;
    let rows = (camera[1] - top).div_euclid(SQUARE) - 1..=(camera[1] + SCREEN_H + bottom).div_euclid(SQUARE) + 1;
    for row in rows {
        for col in columns.clone() {
            let pointer = ram.u32(GRID + (row & (SIDE - 1)) * 128 + (col & (SIDE - 1)) * 4);
            let at = (pointer & 0xffff) as i32;
            if pointer >> 16 != 0xff || ram.u16(at) == 0 {
                continue;
            }
            let (size, attr) = (ram.u8(at + 8), ram.u16(at + 10));
            if attr & 0x7ff == 0 {
                continue;
            }
            let mut sprite = Sprite { x: 0, y: 0, size, attr, bank: false };
            // Where the record stands, moved by whole mazes to the copy of its square looked at.
            let place = |axis: usize, square: i32| {
                let word = axis as i32 * 2;
                let own = ram.s16(at + 2 + word) + ram.s16(at + 0x0e + word) - camera[axis] - ANCHOR[axis];
                let turns = (f64::from(square * SQUARE - camera[axis] - own) / f64::from(PIXELS) + 0.5).floor();
                own + PIXELS * turns as i32
            };
            (sprite.x, sprite.y) = (place(0, col), place(1, row));
            let (x, y, w, h) = (sprite.x, sprite.y, sprite.width(), sprite.height());
            let own = x >= 0 && y >= 0 && x + w <= shown && y + h <= SCREEN_H;
            let beyond = x + w <= -left || x >= SCREEN_W + right || y + h <= -top || y >= SCREEN_H + bottom;
            // The game's own list reaches this far past the picture.
            let listed = drawn.contains(&at) && (-128..384).contains(&x) && (-128..384).contains(&y);
            if !own && !beyond && !listed && out.len() < 400 {
                out.push(sprite);
            }
        }
    }
}

#[derive(Default)]
pub struct Maze {
    /// The size grows at a dark picture, or after a second of play.
    grow: Grow<60>,
}

impl Scene for Maze {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let play = in_maze(m.vdp, m.ram) && round.asked.beyond(SCREEN_W, SCREEN_H);
        let on = self.grow.step(play, is_dark(m.vdp), || true);
        round.extras.clear();
        round.right_panel = 0;
        if !on {
            return None;
        }
        round.layers = [0, 1].map(|plane| Layer::at(-h_scroll(m.vdp, plane, 0) & (PIXELS - 1), v_scroll(m.vdp, plane) & (PIXELS - 1)));
        if round.asked.displays_at_edges {
            round.right_panel = PANEL_WIDTH;
        }
        let margins = round.asked.centred(SCREEN_W, SCREEN_H);
        far_sprites(m.ram, SCREEN_W - round.right_panel, margins, &mut round.extras);
        Some(margins)
    }

    fn ready(&mut self, _m: &Machine, _round: &mut Round) -> bool {
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        plane_row(m.vdp, layer, x, y, row);
    }

    /// The nearest exit and the nearest key of the first player.
    fn marks(&self, m: &Machine) -> Vec<Mark> {
        let Some(at) = in_maze(m.vdp, m.ram).then(|| maze::record(m.ram, 0)).flatten() else { return Vec::new() };
        let player = [m.ram.u16(at + 2), m.ram.u16(at + 4)];
        let origin = [camera_x(m.vdp), m.ram.u16(CAMERA_Y)];
        [(maze::EXIT, MarkKind::Exit), (maze::KEY, MarkKind::Key)]
            .into_iter()
            .filter_map(|(wanted, kind)| {
                let far = |p: &[i32; 2]| (i64::from(p[0] - player[0])).pow(2) + (i64::from(p[1] - player[1])).pow(2);
                let [x, y] = maze::all(m.ram, wanted).map(|p| p.map(|v| v * SQUARE)).min_by_key(far)?;
                Some(Mark { x: x - origin[0], y: y - origin[1], kind })
            })
            .collect()
    }
}
