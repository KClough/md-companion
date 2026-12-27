// SPDX-License-Identifier: GPL-3.0-only
//! The mark of the Tweak "Jump shadow": where the ground straight under Nigel is while he is in the air. It lies on top of
//! the finished picture, whatever its size, in dots of the game.

use crate::status::jump_shadow;
use crate::wideview::Room;
use mdengine::game::{Game, Watches};
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::renderer::{Image, Palette};
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use widescreen::{Asked, Picture, Spot, Wide};

/// Where the Tweak writes its choice.
const CHOICE: std::ops::Range<usize> = 0x1c8..0x1ca;
const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;

#[derive(Clone, Copy, Debug, PartialEq)]
enum Look {
    Diamond,
    Shadow,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Mark {
    look: Look,
    /// On the console's picture.
    x: i32,
    y: i32,
}

#[derive(Default)]
pub struct Marked {
    game: Wide<Room>,
    mark: Option<Mark>,
    /// The picture with the mark on it; without dots while there is none.
    dots: Vec<u8>,
    rows: Vec<u8>,
    palettes: Vec<Palette>,
    changed: bool,
}

impl Marked {
    /// Copies the finished picture and draws the mark on it. A mark off the picture is not drawn.
    fn draw(&mut self) {
        let was = std::mem::take(&mut self.dots);
        self.changed = !was.is_empty();
        let Some(Mark { look, x, y }) = self.mark else { return };
        let image = self.game.image();
        let (width, height) = (image.width as i32, image.height as i32);
        let (x, y) = (x + ((width - WIDTH) >> 1), y + ((height - HEIGHT) >> 1));
        if !(0..width).contains(&x) || !(0..height).contains(&y) || image.second.len() == image.dots.len() {
            return;
        }
        self.dots = was;
        self.dots.clear();
        self.dots.extend_from_slice(image.dots);
        self.rows = image.rows.to_vec();
        self.palettes = image.palettes.to_vec();
        self.changed = true;
        for row in (-4..=4).filter(|row| (0..height).contains(&(y + row))) {
            // A palette for this row alone, with the mark's colours in its last entries.
            if self.palettes.len() == 256 {
                return;
            }
            let at = (y + row) as usize;
            let mut palette = self.palettes[self.rows[at] as usize];
            let mut free = 255;
            for column in (-8..=8).filter(|column| (0..width).contains(&(x + column))) {
                let dot = &mut self.dots[at * width as usize + (x + column) as usize];
                let under = palette[*dot as usize];
                let Some(colour) = look.over(column, row, under) else { continue };
                palette[free] = colour;
                *dot = free as u8;
                free -= 1;
            }
            self.rows[at] = self.palettes.len() as u8;
            self.palettes.push(palette);
        }
    }
}

impl Look {
    /// The colour at a dot this far from the middle, over what is there; None where the mark does not reach. The colours
    /// of `Palette` have a byte for each of red, green and blue.
    fn over(self, x: i32, y: i32, under: u32) -> Option<u32> {
        match self {
            Look::Diamond => match x.abs() + y.abs() {
                0..=3 => Some(u32::from_le_bytes([0x5c, 0xe1, 0xff, 0xff])),
                4 => Some(u32::from_le_bytes([0, 0, 0, 0xff])),
                _ => None,
            },
            // A flat oval, see-through. Its middle is between two dots.
            Look::Shadow => {
                let (x, y) = (f64::from(x) + 0.5, f64::from(y) + 0.5);
                (x * x / 64.0 + y * y / 16.0 <= 1.0).then_some(under >> 1 & 0x007f_7f7f | under & 0xff00_0000)
            }
        }
    }
}

impl Game for Marked {
    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.game.power_on(mem, watches);
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.game.reached(cpu, board);
    }

    /// The picture a frame shows was drawn from memory as the frame before left it, and so is the mark's place.
    fn before_frame(&mut self, vdp: &mut Vdp, mem: &Mem) {
        let look = match mem.rom().get(CHOICE) {
            Some(b"JD") => Some(Look::Diamond),
            Some(b"JS") => Some(Look::Shadow),
            _ => None,
        };
        self.mark = look.and_then(|look| jump_shadow(&mem.ram[..]).map(|(x, y)| Mark { look, x, y }));
        self.game.before_frame(vdp, mem);
    }

    fn render_line(&mut self, vdp: &mut Vdp, mem: &Mem, y: i32) {
        self.game.render_line(vdp, mem, y);
        if y == vdp.picture_lines - 1 && (self.mark.is_some() || !self.dots.is_empty() || self.changed) {
            self.draw();
        }
    }

    fn image(&self) -> Image<'_> {
        let own = self.game.image();
        let changed = own.changed || self.changed;
        if self.dots.is_empty() {
            return Image { changed, ..own };
        }
        Image { dots: &self.dots, rows: &self.rows, palettes: &self.palettes, changed, ..own }
    }

    fn keep(&mut self, s: &mut Stream) {
        self.game.keep(s);
    }
}

impl Picture for Marked {
    fn ask(&mut self, asked: Asked) {
        self.game.ask(asked);
    }

    fn spot(&self, x: i32, y: i32) -> Spot {
        self.game.spot(x, y)
    }
}
