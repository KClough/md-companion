// SPDX-License-Identifier: GPL-3.0-only
//! More of the maze on all four sides, from the whole of it in work RAM, with the enemies and things the game left out
//! because they lie outside its own picture. At an end of the maze the console's picture stands nearer that side, so that
//! no black shows.

use crate::level::{camera_at, holds_maze, known_cartridge, maze_entry, maze_size, shown_at, HEIGHT, WIDTH};
use crate::{display, sprites};
use mdengine::game::Watches;
use mdengine::genesis::Mem;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::{is_dark, Change, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

/// Not 0 while a finished picture waits for the vertical interrupt ($2E8).
const WAITING: i32 = 0xf82a;

#[derive(Default)]
pub struct Maze {
    /// The cartridge holds the code the addresses are of.
    known: bool,
    size: Change,
    margins: Margins,
    far: Vec<Sprite>,
    /// Play has gone on from the last frame: no other moment was loaded.
    running: bool,
}

impl Scene for Maze {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if !self.known {
            return None;
        }
        let jumped = !std::mem::replace(&mut self.running, true);
        let off = m.vdp.reg[1] & 0x40 == 0;
        // A picture that waits is shown by the interrupt that begins this frame, with its own camera and list of sprites.
        // The first of a round is made with the display and the interrupts off: its camera is known, and the chip has it
        // before the first line.
        let comes = off || m.ram.u8(WAITING) != 0;
        let [x, y] = if comes { camera_at(m.ram) } else { shown_at(m.vdp) };
        let wide = self.size.step(holds_maze(m.vdp, m.ram, [x, y]), is_dark(m.vdp), jumped);
        if !wide || !round.asked.beyond(WIDTH, HEIGHT) {
            (self.margins, self.far) = (Margins::default(), Vec::new());
            return None;
        }
        if comes || jumped {
            let across = (round.asked.width - WIDTH).max(0);
            let down = (round.asked.height - HEIGHT).max(0);
            let [width, height] = maze_size(m.ram);
            let left = widescreen::before(WIDTH, across, width, x);
            let top = widescreen::before(HEIGHT, down, height, y);
            self.margins = Margins { left, right: across - left, top, bottom: down - top };
            sprites::collect(m.rom, m.ram, self.margins, &mut self.far);
        }
        round.primary = 1;
        Some(self.margins)
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        let at = shown_at(m.vdp);
        round.layers = [Layer::at(at[0], at[1]); 2];
        round.sprites.fill(Place::Game);
        round.extras.clear();
        round.overlay.clear();
        round.boxes.clear();
        if !holds_maze(m.vdp, m.ram, at) {
            return false;
        }
        round.extras.extend_from_slice(&self.far);
        if round.asked.displays_at_edges {
            display::place(&m.vdp.vram[..], round);
        }
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        // Plane A has the status display alone.
        if layer == 1 {
            for (x, cell) in (x..).zip(row) {
                *cell = maze_entry(m.ram, x, y);
            }
        }
    }

    /// Black past the ends of the maze.
    fn cover(&mut self, m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let [width, height] = maze_size(m.ram);
        for (x, cell) in (x..).zip(row) {
            if x < 0 || y < 0 || x * 8 >= width || y * 8 >= height {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, _watches: &mut Watches) {
        *self = Maze { known: known_cartridge(mem.rom()), ..Maze::default() };
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.running = false;
        }
    }
}
