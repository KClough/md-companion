// SPDX-License-Identifier: GPL-3.0-only
//! Starflight's bigger picture. What the game is doing decides how much of it can be filled with something true:
//! - a planet's surface: all of it. The ground beyond the console's picture comes from the game's own terrain routine
//!   (terrain.rs), and what lies on it from the game's lists (sites.rs);
//! - flight, in a system, hyperspace, orbit or a meeting: all of it. The plane with the stars repeats;
//! - the starport's corridor: wider only. The game keeps the whole corridor in a plane of 1,024 pixels;
//! - anything else, the title, menus and rooms: the console's picture alone.
//!
//! The player's ship or vehicle is in the middle of the picture. In flight and on a surface the world is plane A, and the
//! status displays on plane B go to the edges (displays.rs), which no other game needs: so this is a picture of its own and
//! not a `widescreen::Scene`.
//!
//! The game's routine that places a sprite hides one that lies outside the console's picture: it keeps its X, and puts its Y
//! one line below the screen. The routine is watched, and the Y it was about to throw away is used in the bigger picture.

use crate::addresses::{addresses_of, Addresses};
use crate::displays::{Displays, Frame, Held, Out, CELLS, CLEAR, COLUMNS, ROWS};
use crate::sites::Things;
use crate::talk;
use crate::terrain::Terrain;
use mdengine::game::{Game, Watches};
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::renderer::{draw_plane, fill, name_table_a, name_table_b, sh_index, sprite_row, sprite_table, tile_row, tile_whole, word, Image, Renderer, NO_DOT, PAD};
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use std::hash::{DefaultHasher, Hash, Hasher};
use widescreen::{Asked, Margins, Picture, Spot, Sprite};

const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
/// Register 16 in the corridor and the starport's rooms: planes of 128 by 32 cells.
const CORRIDOR_PLANES: u8 = 0x03;
/// More of the corridor's plane would show it twice.
const CORRIDOR_WIDTH: i32 = 960;
/// Where the game draws the ship and the vehicle.
const SHIP: [i32; 2] = [197, 107];
const VEHICLE: [i32; 2] = [176, 128];
/// The picture line at which the rows above and below the console's picture are drawn, as in `widescreen::Wide`.
const MARGINS_AT: i32 = 111;

/// The test in the game's routine that places a sprite: X against $60 and $1C0, Y against $60 and $160, else Y is $161.
const PLACE_SPRITE: [u8; 32] = [
    0xb0, 0x7c, 0x00, 0x60, 0x6d, 0x16, 0xb0, 0x7c, 0x01, 0xc0, 0x6e, 0x10, 0xb2, 0x7c, 0x00, 0x60, 0x6d, 0x0a, 0xb2, 0x7c, 0x01, 0x60, 0x6e,
    0x04, 0x60, 0x00, 0x00, 0x06, 0x32, 0x3c, 0x01, 0x61,
];
/// In it, the branch taken for a sprite inside, and the instruction that gives the Y below the screen.
const INSIDE_AT: u32 = 24;
const PARK_AT: u32 = 28;
const PARKED_Y: i32 = 0x161;
const SPRITES: usize = 80;
/// A sprite whose X and Y are both below this lies far outside the picture: the game has put it away.
const PUT_AWAY_BELOW: i32 = 64;

#[derive(Clone, Copy, Debug, Default, PartialEq, Hash)]
enum Scene {
    #[default]
    Console,
    Corridor,
    Flight,
    Surface,
}

/// Where each sprite would be, by its number: the Y the game threw away.
type TrueY = [Option<i32>; SPRITES];

pub struct Space {
    a: &'static Addresses,
    asked: Asked,
    console: Renderer,
    scene: Scene,
    frame: Frame,
    terrain: Terrain,
    things: Option<Things>,
    /// Sprites the game left out.
    extras: Vec<Sprite>,
    /// The routine that places sprites, if it was found.
    place_sprite: Option<u32>,
    noted: TrueY,
    /// `noted` as it was when this frame began: the picture shows the sprites the game worked out in the frame before.
    true_y: TrueY,
    displays: Displays,
    moving: bool,
    held: Held,
    /// The sprites of a line that sit on a display.
    held_sprites: Vec<u8>,
    /// The picture with the displays in their places, while they are moved.
    whole: Vec<u8>,
    /// What the picture was drawn from beside the chip.
    from: u64,
}

impl Default for Space {
    fn default() -> Self {
        Space {
            a: &crate::addresses::REV01,
            asked: Asked::default(),
            console: Renderer::new(),
            scene: Scene::Console,
            frame: Frame { size: [WIDTH, HEIGHT], ..Frame::default() },
            terrain: Terrain::default(),
            things: None,
            extras: Vec::new(),
            place_sprite: None,
            noted: [None; SPRITES],
            true_y: [None; SPRITES],
            displays: Displays::default(),
            moving: false,
            held: Held::default(),
            held_sprites: vec![0; WIDTH as usize + 2 * PAD],
            whole: Vec::new(),
            from: 0,
        }
    }
}

impl Picture for Space {
    fn ask(&mut self, asked: Asked) {
        if asked != self.asked {
            self.asked = asked;
            self.console.set_sprite_limit(asked.sprite_limit);
            self.console.forget();
        }
    }

    fn spot(&self, x: i32, y: i32) -> Spot {
        let (x, y) = (x - self.console.left, y - self.console.top);
        match self.displays.under(x, y).filter(|_| self.moving) {
            Some([x, y]) => Spot { x, y, display: true },
            None => Spot { x, y, display: false },
        }
    }
}

impl Game for Space {
    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Space { asked: self.asked, a: addresses_of(mem.rom()), ..Space::default() };
        self.console.set_sprite_limit(self.asked.sprite_limit);
        let rom = mem.rom();
        self.things = Some(Things::new(rom, self.a));
        let code = &rom[..rom.len().min(0x20000)];
        let at = code.windows(PLACE_SPRITE.len()).step_by(2).position(|w| w == PLACE_SPRITE);
        self.place_sprite = at.map(|n| n as u32 * 2);
        for at in self.place_sprite.into_iter().flat_map(|at| [at + INSIDE_AT, at + PARK_AT]) {
            watches.code(at);
        }
        talk::power_on(rom, watches);
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        if let Some(at) = self.place_sprite.filter(|&at| cpu.pc == at + INSIDE_AT || cpu.pc == at + PARK_AT) {
            // D6 is the sprite's number, D1 its Y.
            if let Some(noted) = self.noted.get_mut(cpu.r[6] as usize & 0xffff) {
                *noted = (cpu.pc == at + PARK_AT).then_some(cpu.r[1] as i16 as i32);
            }
            return;
        }
        talk::reached(cpu, &board.mem);
    }

    fn before_frame(&mut self, vdp: &mut Vdp, mem: &Mem) {
        let (a, ram) = (self.a, &mem.ram[..]);
        let class = ram.u8(a.ram.location_class + 1);
        let surface = self.terrain.update(ram, a);
        self.true_y = self.noted;
        self.scene = match class {
            _ if surface => Scene::Surface,
            2 | 3 => Scene::Flight,
            1 if vdp.reg[16] == CORRIDOR_PLANES && in_corridor(ram, a) => Scene::Corridor,
            _ => Scene::Console,
        };
        let (width, height) = (self.asked.width.max(WIDTH), self.asked.height.max(HEIGHT));
        let (size, middle) = match self.scene {
            Scene::Console => ([WIDTH, HEIGHT], [0; 2]),
            Scene::Corridor => ([width.min(CORRIDOR_WIDTH), HEIGHT], [WIDTH / 2, HEIGHT / 2]),
            Scene::Flight => ([width, height], SHIP),
            Scene::Surface => ([width, height], VEHICLE),
        };
        let own = [WIDTH, HEIGHT];
        let before = [0, 1].map(|n| ((size[n] >> 1) - middle[n]).clamp(0, size[n] - own[n]));
        let after = [0, 1].map(|n| size[n] - own[n] - before[n]);
        let margins = Margins { left: before[0], right: after[0], top: before[1], bottom: after[1] };
        self.extras.clear();
        if let (Scene::Surface, Some(things)) = (self.scene, &self.things) {
            things.collect(ram, a, margins, &mut self.extras);
        }
        let c = &mut self.console;
        if margins != (Margins { left: c.left, right: c.right, top: c.top, bottom: c.bottom }) {
            (c.left, c.right, c.top, c.bottom) = (margins.left, margins.right, margins.top, margins.bottom);
            c.allocate();
        }
        (self.frame.before, self.frame.after) = (before, after);
    }

    fn render_line(&mut self, vdp: &mut Vdp, mem: &Mem, y: i32) {
        if y == 0 {
            self.begin(vdp);
        }
        if !self.is_big() {
            return self.console.render_line(vdp, mem, y);
        }
        let last = y == self.console.picture_height - 1;
        if !self.console.up_to_date(vdp, y) {
            if matches!(self.scene, Scene::Flight | Scene::Surface) {
                self.world_row(vdp, mem, y);
                if y == MARGINS_AT {
                    for y in (-self.console.top..0).chain(self.console.picture_height..self.console.picture_height + self.console.bottom) {
                        self.world_row(vdp, mem, y);
                    }
                }
            } else {
                self.corridor_row(vdp, y);
            }
        }
        if last && self.moving && self.console.changed {
            self.displays.end(vdp, &self.frame);
            self.whole.clone_from(&self.console.dots);
            let mut out = Out { dots: &mut self.whole, rows: &self.console.rows, palettes: &mut self.console.palettes };
            self.displays.draw(&self.held, &self.frame, &mut out);
        }
    }

    fn image(&self) -> Image<'_> {
        let image = self.console.image();
        if self.moving && self.whole.len() == image.dots.len() { Image { dots: &self.whole, ..image } } else { image }
    }

    fn keep(&mut self, s: &mut Stream) {
        // A state was loaded: what was noted of the sprites and displays belongs to another moment.
        if s.reading() {
            self.noted = [None; SPRITES];
            self.displays.forget();
            self.terrain.forget();
            self.console.forget();
        }
    }
}

impl Space {
    fn is_big(&self) -> bool {
        let c = &self.console;
        c.left | c.right | c.top | c.bottom != 0
    }

    /// At a picture's first line: its size, the places of the displays, and whether all of it has to be drawn again.
    fn begin(&mut self, vdp: &Vdp) {
        self.moving = false;
        if !self.is_big() {
            return self.displays.forget();
        }
        let size = (if vdp.h40() { 320 } else { 256 }, vdp.picture_lines);
        if size != (self.console.width, self.console.picture_height) {
            (self.console.width, self.console.picture_height) = size;
            self.console.allocate();
        }
        self.console.begin(vdp);
        self.frame.size = [self.console.out_width, self.console.out_height];
        let seen = [self.asked.seen_width, self.asked.seen_height];
        self.frame.cut = [0, 1].map(|n| if seen[n] < self.frame.size[n] { (self.frame.size[n] - seen[n] + 1) >> 1 } else { 0 });
        let world = matches!(self.scene, Scene::Flight | Scene::Surface);
        self.moving = world && self.asked.displays_at_edges && self.displays.begin(vdp, &self.frame);
        if !self.moving {
            self.displays.forget();
        }
        let mut hash = DefaultHasher::new();
        (self.scene, self.moving, self.frame.cut, self.true_y, &self.displays.now).hash(&mut hash);
        if self.scene == Scene::Surface {
            (self.terrain.world, self.terrain.scroll, self.terrain.zoomed).hash(&mut hash);
            self.extras.iter().for_each(|s| (s.x, s.y, s.attr).hash(&mut hash));
        }
        let from = hash.finish();
        if from != self.from {
            self.from = from;
            self.console.forget();
        }
    }

    /// The width the chip is producing now, at most what the picture has room for.
    fn width(&self, vdp: &Vdp) -> i32 {
        self.console.width.min(if vdp.h40() { 320 } else { 256 })
    }

    /// Row `y` of a picture whose world is plane A; it may lie above or below the console's lines. Plane B, with the
    /// displays, is kept to be put at the edges later, or stays in the middle as the console has it.
    fn world_row(&mut self, vdp: &Vdp, mem: &Mem, y: i32) {
        let (left, total, width) = (self.console.left, self.console.out_width, self.width(vdp));
        let row = self.console.top + y;
        let base = row * total;
        let inside = (0..self.console.picture_height).contains(&y);
        let holds = self.moving && (0..HEIGHT).contains(&y);
        self.console.colour_row(vdp, row);
        if holds {
            self.held.palettes[y as usize] = self.console.rows[row as usize];
        }
        if vdp.reg[1] & 0x40 == 0 {
            fill(&mut self.console.dots, base, base + total, vdp.reg[7] & 0x3f);
            if holds {
                fill(&mut self.held.dots, y * WIDTH, (y + 1) * WIDTH, CLEAR);
            }
            return;
        }
        if inside && !holds {
            // The middle is the console's picture.
            self.draw_sprites(vdp, y, left, left + width, false);
            let c = &mut self.console;
            draw_plane(vdp, &mut c.cells, left, &mut c.plane_b, y, None, name_table_b(vdp), 1, left, left + width);
            c.draw_plane_a_or_window(vdp, y, None, width, left, left + width);
            c.compose(vdp, base, left, left + width);
            if left == 0 && vdp.reg[0] & 0x20 != 0 {
                fill(&mut c.dots, base, base + 8, vdp.reg[7] & 0x3f);
            }
            for (from, to) in [(0, left), (left + width, total)] {
                self.world(vdp, mem, y, from, to);
                self.draw_sprites(vdp, y, from, to, false);
                self.over(vdp, base, from, to);
            }
            return;
        }
        if inside {
            self.world(vdp, mem, y, 0, left);
            let c = &mut self.console;
            draw_plane(vdp, &mut c.cells, left, &mut c.plane_a, y, None, name_table_a(vdp), 0, left, left + width);
            self.world(vdp, mem, y, left + width, total);
        } else {
            self.world(vdp, mem, y, 0, total);
        }
        self.draw_sprites(vdp, y, 0, total, holds);
        self.over(vdp, base, 0, total);
        if holds {
            self.hold(vdp, y, width);
        }
    }

    /// Composes the world and its sprites, without plane B.
    fn over(&mut self, vdp: &Vdp, base: i32, from: i32, to: i32) {
        if from < to {
            self.console.plane_b[from as usize + PAD..to as usize + PAD].fill(0);
            self.console.compose(vdp, base, from, to);
        }
    }

    /// Keeps line `y` of the displays: plane B, with the sprites that sit on it.
    fn hold(&mut self, vdp: &Vdp, y: i32, width: i32) {
        let c = &mut self.console;
        let columns = c.left as usize + PAD..(c.left + width) as usize + PAD;
        draw_plane(vdp, &mut c.cells, c.left, &mut c.plane_b, y, None, name_table_b(vdp), 1, c.left, c.left + width);
        let shades = vdp.reg[12] & 0x08 != 0;
        let out = &mut self.held.dots[(y * WIDTH) as usize..][..WIDTH as usize];
        let layers = self.held_sprites[PAD..].iter().zip(&c.plane_a[columns.clone()]).zip(&c.plane_b[columns]);
        for (out, ((&s, &a), &b)) in out.iter_mut().zip(layers) {
            *out = if shades {
                // Plane A's priority shades the display as on the console; its pixels are not part of it.
                u8::try_from(sh_index(s, a & 0x80, b, -1)).unwrap_or(CLEAR)
            } else {
                [s, b].into_iter().find(|d| d & 0x0f != 0).map_or(CLEAR, |d| d & 0x3f)
            };
        }
        out[width as usize..].fill(CLEAR);
    }

    /// The world around the console's picture into plane A's line, for columns `from` to `to` of row `y`.
    fn world(&mut self, vdp: &Vdp, mem: &Mem, y: i32, from: i32, to: i32) {
        if to <= from {
            return;
        }
        let c = &mut self.console;
        if self.scene != Scene::Surface {
            return draw_world_plane(vdp, c, y, from, to);
        }
        // The chip's scroll may be a frame behind the game's memory.
        let chip = [word(vdp, (vdp.reg[13] as i32 & 0x3f) << 10), vdp.vsram[0] as i32].map(|s| s & 0x1ff);
        let (t, near) = (&mut self.terrain, |d: i32| ((d + 256) & 511) - 256);
        let x0 = t.world[0] - c.left + near(t.scroll[0] - chip[0]);
        let world_y = t.world[1] + y + near(chip[1] - t.scroll[1]);
        // Whole tiles reach up to seven columns past both ends; what was there is put back afterwards.
        let ends = [from as usize, to as usize + PAD];
        let held = ends.map(|at| <[u8; PAD]>::try_from(&c.plane_a[at..at + PAD]).unwrap());
        let mut at = from - ((x0 + from) & 7);
        while at < to {
            let entry = t.cell(mem.rom(), &mem.ram[..], self.a, (x0 + at) >> 3, world_y >> 3);
            tile_whole(&mut c.plane_a, at, tile_row(&vdp.vram, entry, world_y & 7));
            at += 8;
        }
        for (at, held) in ends.into_iter().zip(held) {
            c.plane_a[at..at + PAD].copy_from_slice(&held);
        }
    }

    /// The corridor: both planes continued to the left and right.
    fn corridor_row(&mut self, vdp: &Vdp, y: i32) {
        let (left, width) = (self.console.left, self.width(vdp));
        let (row, to) = (self.console.top + y, left + width + self.console.right);
        let base = row * self.console.out_width;
        self.console.colour_row(vdp, row);
        fill(&mut self.console.dots, base + to, base + self.console.out_width, NO_DOT);
        let backdrop = vdp.reg[7] & 0x3f;
        if vdp.reg[1] & 0x40 == 0 {
            return fill(&mut self.console.dots, base, base + to, backdrop);
        }
        self.draw_sprites(vdp, y, 0, to, false);
        let c = &mut self.console;
        draw_plane(vdp, &mut c.cells, left, &mut c.plane_b, y, None, name_table_b(vdp), 1, 0, to);
        c.draw_plane_a_or_window(vdp, y, None, width, 0, to);
        c.compose(vdp, base, 0, to);
        if left == 0 && vdp.reg[0] & 0x20 != 0 {
            fill(&mut c.dots, base, base + 8, backdrop);
        }
    }

    /// The sprites of row `y`, for columns `from` to `to`: all of them, without the console's limits. `split`: one that sits
    /// on a display goes to that display's line instead.
    fn draw_sprites(&mut self, vdp: &Vdp, y: i32, from: i32, to: i32, split: bool) {
        if split {
            self.held_sprites.fill(0);
        }
        if to <= from {
            return;
        }
        self.console.sprites[from as usize + PAD..to as usize + PAD].fill(0);
        let left = self.console.left;
        let inside = (0..self.console.picture_height).contains(&y);
        let finds = self.place_sprite.is_some() && self.scene != Scene::Corridor;
        let (table, most) = (sprite_table(vdp, vdp.h40()), if vdp.h40() { 80 } else { 64 });
        let (mut index, mut seen) = (0, false);
        for _ in 0..most {
            let head = vdp.sprite_head(index);
            let at = table + index * 8;
            let chip_y = (head >> 16 & 0x1ff) as i32;
            let size = (head >> 8 & 0xff) as i32;
            // One without a known Y stays hidden.
            let top = if finds && chip_y == PARKED_Y { self.true_y[index as usize].map(|y| y - 128) } else { Some(chip_y - 128) };
            let height = (size & 3) * 8 + 8;
            if let Some(top) = top.filter(|&top| (top..top + height).contains(&y)) {
                let (attr, word_x) = (word(vdp, at + 4), word(vdp, at + 6));
                if word_x >= PUT_AWAY_BELOW || top + 128 >= PUT_AWAY_BELOW {
                    // A sprite at horizontal position 0 hides the rest of the list on this line.
                    if word_x & 0x1ff == 0 && seen && inside {
                        break;
                    }
                    seen |= word_x & 0x1ff != 0;
                    let (x, cells) = (word_x as i16 as i32 - 128, (size >> 2 & 3) + 1);
                    let middle = [(x + cells * 4) >> 3, (top + height / 2) >> 3];
                    if split && attr & 0x8000 != 0 && self.is_display(middle) {
                        sprite_row(&mut self.held_sprites, &vdp.vram, x, 0, WIDTH, y - top, size, attr, cells, 0);
                    } else {
                        sprite_row(&mut self.console.sprites, &vdp.vram, x + left, from, to, y - top, size, attr, cells, 0);
                    }
                }
            }
            index = (head & 0x7f) as i32;
            if index == 0 || index >= most {
                break;
            }
        }
        for s in self.extras.iter().filter(|s| (s.y..s.y + s.height()).contains(&y)) {
            sprite_row(&mut self.console.sprites, &vdp.vram, s.x + left, from, to, y - s.y, s.size, s.attr, s.width() >> 3, 0);
        }
    }

    fn is_display(&self, [x, y]: [i32; 2]) -> bool {
        let is_cell = (0..COLUMNS as i32).contains(&x) && (0..ROWS as i32).contains(&y);
        is_cell && self.displays.now.of[(y as usize * COLUMNS + x as usize) % CELLS] != 0
    }
}

/// Plane A, which repeats, for a row that may lie outside the console's lines.
fn draw_world_plane(vdp: &Vdp, c: &mut Renderer, y: i32, from: i32, to: i32) {
    draw_plane(vdp, &mut c.cells, c.left, &mut c.plane_a, y, None, name_table_a(vdp), 0, from, to);
}

/// Whether the starport's loop is in its corridor code. A room keeps the corridor's plane size, but fills the tiles with
/// pictures of its own. The loop calls the corridor from one place and a room from another, and the return address stays
/// near the base of the stack.
fn in_corridor(ram: &[u8], a: &Addresses) -> bool {
    let known = |at: &i32| [a.rom.corridor, a.rom.room].contains(&ram.address(*at));
    let at = (a.ram.stack_top - 16..=a.ram.stack_top).rev().step_by(2).find(known);
    at.is_some_and(|at| ram.address(at) == a.rom.corridor)
}
