// SPDX-License-Identifier: GPL-3.0-only
//! More of the part round the console's picture: both planes from the part's own screens in the cartridge, and everything
//! that stands there. The picture stops where the part does.

use crate::level::*;
use crate::sprites::{Sprites, DISPLAY, DISPLAY_Y, MADE};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::{before, is_dark, nearest, plane_cell, Change, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

const WIDTH: i32 = 320;
const LINES: i32 = 224;
/// Spells to the left of the first, hearts and lives from the second on; the score between them.
const SPELLS_END: i32 = 0xc4;
const HEARTS: i32 = 0x130;
/// The game has laid out a picture and put it by for the next interrupt; a part is about to be loaded.
const LAID: u32 = 0x86d4;
const LOADS: u32 = 0x1582;
/// Cells of plane A on the picture that may differ from the part.
const DIFFERENT: i32 = 24;

#[derive(Default)]
pub struct Level {
    sprites: Sprites,
    screens: Screens,
    size_of_picture: Change,
    /// The status display's sprites of this frame, by their place in the chip's list.
    corners: Vec<(usize, Sprite)>,
    /// The part in cells.
    size: [i32; 2],
    /// Where each plane stands, in pixels of the part.
    at: [[i32; 2]; 2],
    jumped: bool,
    known: bool,
}

impl Level {
    /// Both planes where the chip has them, the whole way along the part from the camera of this picture. False when they
    /// are nowhere near it.
    fn place(&mut self, m: &Machine) -> bool {
        let Some(size) = part_size(m.rom, m.ram) else { return false };
        if m.vdp.reg[16] != 1 || m.vdp.reg[2] != 0x30 {
            return false;
        }
        self.size = size;
        let table = i32::from(m.vdp.reg[13] & 0x3f) << 10;
        let mut near = true;
        for (plane, at) in self.at.iter_mut().enumerate() {
            let [x, y] = plane_at(m.ram, plane, self.sprites.camera);
            let h = m.vdp.vram[..].u16(table + plane as i32 * 2);
            *at = [nearest(x, -h, 512), nearest(y, i32::from(m.vdp.vsram[plane]), 256)];
            // The ground shakes by a few pixels.
            near &= (at[0] - x).abs() <= 40 && (at[1] - y).abs() <= 40;
        }
        near
    }

    /// Plane A holds the part where the camera is.
    fn matches(&mut self, m: &Machine) -> bool {
        if !self.place(m) || m.vdp.reg[11] & 7 != 0 {
            return false;
        }
        let [x, y] = self.at[0];
        let across = m.vdp.vram[..].u16(i32::from(m.vdp.reg[13] & 0x3f) << 10) & 0x3ff;
        let down = i32::from(m.vdp.vsram[0]) & 0x3ff;
        let mut differed = 0;
        for cy in (y + 7) >> 3..(y + LINES) >> 3 {
            for cx in (x + 7) >> 3..(x + WIDTH) >> 3 {
                let shown = plane_cell(m.vdp, 0, (cx * 8 - x - across) >> 3, (cy * 8 - y + down) >> 3);
                differed += i32::from(shown != self.screens.cell(m.rom, m.ram, 0, cx, cy));
            }
        }
        differed <= DIFFERENT
    }

    /// The status display's sprites, where they stand in the corners of the bigger picture. Read before the frame: by its
    /// first line the game is building the next list.
    fn display(&mut self, ram: &[u8]) {
        let margins = self.sprites.margins;
        let list = (ram.u32(MADE) & 0xffff) as i32;
        for i in 0..80 {
            let at = list + i * 8;
            let y = ram.u16(at) & 0x1ff;
            let attr = ram.u16(at + 4);
            if !DISPLAY_Y.contains(&y) || attr & 0xe000 != DISPLAY {
                break;
            }
            let x = ram.u16(at + 6) & 0x1ff;
            let moved = match x {
                _ if x < SPELLS_END => -margins.left,
                _ if x >= HEARTS => margins.right,
                _ => 0,
            };
            let sprite = Sprite { x: x - 128 + moved, y: y - 128 + margins.bottom, size: ram.u8(at + 2), attr, bank: false };
            self.corners.push((i as usize, sprite));
            if ram.u8(at + 3) & 0x7f != i + 1 {
                break;
            }
        }
    }
}

impl Scene for Level {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if !self.known {
            return None;
        }
        self.corners.clear();
        let dark = is_dark(m.vdp);
        // A loaded state may begin in the middle of a part.
        let jumped = std::mem::take(&mut self.jumped);
        self.sprites.follow(m.ram, jumped);
        // In the dark the game is about to send the part: so the size is right from the first dim picture.
        let want = if dark { part_size(m.rom, m.ram).is_some() } else { self.matches(m) };
        let wide = self.size_of_picture.step(want, dark, jumped);
        let size = part_size(m.rom, m.ram).filter(|_| wide && round.asked.beyond(WIDTH, LINES));
        let Some([across, down]) = size else {
            self.sprites.margins = Margins::default();
            return None;
        };
        let grew = self.sprites.margins == Margins::default();
        let [x, y] = self.sprites.coming(m.ram);
        let wider = (round.asked.width - WIDTH).max(0);
        let higher = (round.asked.height - LINES).max(0);
        let left = before(WIDTH, wider, across * 8, x);
        let top = before(LINES, higher, down * 8, y);
        self.sprites.margins = Margins { left, right: wider - left, top, bottom: higher - top };
        self.sprites.step(m.rom, m.ram, jumped || grew);
        if round.asked.displays_at_edges {
            self.display(m.ram);
        }
        Some(self.sprites.margins)
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if !self.place(m) {
            return false;
        }
        round.layers = self.at.map(|[x, y]| Layer::at(x, y));
        round.sprites.fill(Place::Game);
        for &(i, sprite) in &self.corners {
            round.sprites[i] = Place::Moved(sprite);
        }
        self.sprites.show(m.rom, &mut round.bank, &mut round.extras);
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = self.screens.cell(m.rom, m.ram, layer, x, y);
        }
    }

    /// Black past the ends of the part.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let [across, down] = self.size;
        for (_, cover) in (x..).zip(row).filter(|(x, _)| !(0..down).contains(&y) || !(0..across).contains(x)) {
            *cover = BLACK;
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Level { known: same_code(mem.rom()), ..Level::default() };
        watches.code(LAID);
        watches.code(LOADS);
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        if cpu.pc == LAID {
            self.sprites.laid(board.mem.rom(), &board.mem.ram[..]);
        } else {
            self.sprites.loads();
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        self.jumped |= s.reading();
    }
}
