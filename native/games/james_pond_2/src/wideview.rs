// SPDX-License-Identifier: GPL-3.0-only
//! Widescreen for a level: more of it on all four sides, the ground from the level's own map, which the game changes as
//! things move and break, the far background as the chip repeats it, and everything the game leaves out because its own
//! picture has no room for it. The picture stops where the level does.

use crate::level::*;
use crate::things::Things;
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::{before, Change, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

const WIDTH: i32 = 320;
const LINES: i32 = 224;
/// The camera the interrupt takes the scroll from ($6A6); the one of the next picture is copied here when it is ready.
const SCROLL_X: i32 = 0x8b5c;
const SCROLL_Y: i32 = 0x8b5e;
/// The game's sprite list on its way to the chip ($22BE); the first entry leads to the last.
const LIST: i32 = 0x88b2;
/// The status display: the player's face, energy and lives at the foot, the score at the top right ($1994).
const FOOT_Y: i32 = 0x140;
const FACE: i32 = 0x6b4;
const FACES: i32 = 4;
const SCORE_Y: i32 = 0x88;
const DIGITS: i32 = 0x780;
/// 1 from the moment a picture is complete until the game begins the next ($458, $484).
const BEGINS: u32 = 0x458;
const DONE: u32 = 0x484;
/// Cells of the picture that may differ from the map.
const DIFFERENT: i32 = 24;

pub struct Level {
    things: Things,
    /// The game has finished the picture whose things are wanted; while it has not, the last list stays.
    done: bool,
    size_of_picture: Change,
    margins: Margins,
    /// The level in cells, and where the picture is in it, in pixels.
    size: [i32; 2],
    at: [i32; 2],
    jumped: bool,
    known: bool,
}

impl Default for Level {
    fn default() -> Level {
        let (things, margins) = (Things::default(), Margins::default());
        Level { things, done: true, size_of_picture: Change::default(), margins, size: [0; 2], at: [0; 2], jumped: false, known: false }
    }
}

impl Level {
    /// The level where the interrupt shows it; false when the chip is not set up for one.
    fn place(&mut self, m: &Machine) -> bool {
        let Some([across, down]) = level_size(m.ram) else { return false };
        self.size = [across * 2, down * 2];
        let y = m.ram.s16(SCROLL_Y);
        self.at = [m.ram.s16(SCROLL_X), if turned_over(m.ram) { down * 16 - LINES - y } else { y }];
        m.vdp.reg[16] == 1 && m.vdp.reg[2] == 0x30
    }

    /// Whether plane A holds the level where the camera is.
    fn matches(&self, m: &Machine) -> bool {
        let [x, y] = self.at;
        let plane = i32::from(m.vdp.reg[2] & 0x38) << 10;
        let shown = m.ram.s16(SCROLL_Y);
        let shown = if turned_over(m.ram) { 16 - shown } else { shown };
        let mut differed = 0;
        for row in 0..28 {
            for col in 0..40 {
                let (cx, cy) = ((x + 7) / 8 + col, (y + 7) / 8 + row);
                let at = plane + (((((shown + 7) / 8 + row) & 31) * 64 + (cx & 63)) * 2);
                differed += i32::from(level_cell(m.rom, m.ram, cx, cy) != m.vdp.vram[..].u16(at));
            }
        }
        differed <= DIFFERENT
    }

    /// The layers where the chip has them.
    fn layers(&self, m: &Machine) -> [Layer; 2] {
        let scrolls = i32::from(m.vdp.reg[13] & 0x3f) << 10;
        [Layer::at(self.at[0], self.at[1]), Layer::at(-m.vdp.vram[..].u16(scrolls + 2), i32::from(m.vdp.vsram[1]))]
    }

    /// The status display to the corners of the bigger picture.
    fn display(&self, m: &Machine, round: &mut Round) {
        round.sprites.fill(Place::Game);
        if !round.asked.displays_at_edges {
            return;
        }
        let margins = self.margins;
        let last = (m.ram.u8(LIST + 3) & 0x7f).min(79);
        for i in 1..=last {
            let at = LIST + i * 8;
            let y = m.ram.u16(at) & 0x1ff;
            let tile = m.ram.u16(at + 4) & 0x7ff;
            let foot = y == FOOT_Y && (FACE..FACE + FACES * 8).contains(&tile);
            if !foot && !(y == SCORE_Y && (DIGITS..DIGITS + 20).contains(&tile)) {
                continue;
            }
            let x = (m.ram.u16(at + 6) & 0x1ff) - 128 + if foot { -margins.left } else { margins.right };
            let y = y - 128 + if foot { margins.bottom } else { -margins.top };
            let sprite = Sprite { x, y, size: m.ram.u8(at + 2), attr: m.ram.u16(at + 4), bank: false };
            round.sprites[i as usize] = Place::Moved(sprite);
        }
    }
}

impl Scene for Level {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let dark = m.vdp.reg[1] & 0x40 == 0 || m.vdp.cram.iter().all(|&colour| colour == 0);
        // In the dark the game is about to send the level: so the size is right from the first dim picture.
        let want = self.known && self.place(m) && (dark || self.matches(m));
        let jumped = std::mem::take(&mut self.jumped);
        let wide = self.size_of_picture.step(want, dark, jumped);
        if !wide || level_size(m.ram).is_none() || !round.asked.beyond(WIDTH, LINES) {
            self.things.clear();
            self.margins = Margins::default();
            return None;
        }
        let grew = self.margins == Margins::default();
        let across = (round.asked.width - WIDTH).max(0);
        let down = (round.asked.height - LINES).max(0);
        let left = before(WIDTH, across, self.size[0] * 8, self.at[0]);
        let top = before(LINES, down, self.size[1] * 8, self.at[1]);
        self.margins = Margins { left, right: across - left, top, bottom: down - top };
        if self.done || jumped || grew {
            self.things.list(m.rom, m.ram, self.margins);
        }
        Some(self.margins)
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.sprites.fill(Place::Game);
        let scrolls = i32::from(m.vdp.reg[13] & 0x3f) << 10;
        let shown = m.ram.s16(SCROLL_Y);
        let shown = if turned_over(m.ram) { 16 - shown } else { shown };
        // The interrupt has set the scroll by the first line.
        let set = (m.vdp.vram[..].u16(scrolls) + self.at[0]) & 0x1ff == 0 && (i32::from(m.vdp.vsram[0]) - shown) & 0xff == 0;
        if level_size(m.ram).is_none() || !set {
            return false;
        }
        round.layers = self.layers(m);
        self.display(m, round);
        self.things.show(m.rom, &mut round.bank, &mut round.extras);
        true
    }

    /// The background is one plane that repeats, as the console itself shows it when it scrolls.
    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let [across, down] = self.size;
        let back = i32::from(m.vdp.reg[4] & 7) << 13;
        for (x, cell) in (x..).zip(row) {
            *cell = if layer != 0 {
                m.vdp.vram[..].u16(back + ((y & 31) * 64 + (x & 63)) * 2)
            } else if (0..across).contains(&x) && (0..down).contains(&y) {
                level_cell(m.rom, m.ram, x, y)
            } else {
                0
            };
        }
    }

    /// Black past the ends of the level.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let [across, down] = self.size;
        for (_, cover) in (x..).zip(row).filter(|(x, _)| !(0..down).contains(&y) || !(0..across).contains(x)) {
            *cover = BLACK;
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Level { known: same_code(mem.rom()), ..Level::default() };
        watches.code(BEGINS);
        watches.code(DONE);
    }

    fn reached(&mut self, cpu: &M68k, _board: &Board) {
        self.done = cpu.pc == DONE;
    }

    fn keep(&mut self, s: &mut Stream) {
        self.jumped |= s.reading();
    }
}
