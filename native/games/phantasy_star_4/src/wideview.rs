// SPDX-License-Identifier: GPL-3.0-only
//! A picture bigger than the console's 320 by 224 in Phantasy Star IV's towns and fields, with the
//! game unchanged.
//!
//! The planes hold only what lies round the camera, but the game keeps the whole current map in work
//! RAM. Before every frame the map and the cameras are read: that is what the vertical interrupt at
//! the start of the frame sends to the chip, so they and the picture belong together. The console's
//! own picture stays in the middle, boxes and menus included, and what lies round it is drawn from the
//! map, with the sprites there. Beyond the map's edge the picture is black.
//!
//! At a frame's first line the map is compared with what plane B holds. If they do not agree the
//! surroundings are black for that frame. In battles, the title, scenes and full-screen menus the picture
//! is the console's own size, so that it can be shown larger.

pub mod map;
mod objects;

use map::GameMap;
use mdengine::game::Game;
use mdengine::genesis::Mem;
use mdengine::renderer::{
    fill, h_scroll_row, name_table_b, sprite_row, sprite_table, tile_row, tile_whole, word, Image, Renderer, NO_DOT, PLANE_CELLS,
};
use mdengine::vdp::Vdp;
use objects::{Entry, ObjectSprites};
use widescreen::{Seen, Unseen};

const LINES: i32 = 224;

/// The planes show the map when no more than this many of the 1,120 cells on screen differ.
const MISMATCH_LIMIT: i32 = 24;
/// A change between the two kinds of picture waits for a dark screen, but not longer than this many frames.
const HOLD_FRAMES: i32 = 45;
/// The surroundings stay at most this many frames while a battle's opening effect is drawn over the map.
const HELD_FRAMES: i32 = 150;
/// The biggest block of plane B, in cells, that a picture drawn over the map may cover with the surroundings kept.
const PICTURE_COLUMNS: i32 = 24;
const PICTURE_ROWS: i32 = 16;
/// The rows above and below the console's picture are drawn in mid-picture, with the palette of the map.
const MARGIN_ROWS_AT_LINE: i32 = 111;
/// A sprite placed in this top-left corner of sprite space is one the game put away.
const PUT_AWAY_BELOW: i32 = 64;

pub struct WideView {
    /// Draws the console's picture in the middle of its own, and holds the line buffers and colours for all of it.
    console: Renderer,
    /// The size asked for. The picture has it on a map, and the console's own size elsewhere.
    asked: (i32, i32),
    /// True while what lies round the console's picture is black already.
    black_round: bool,

    map: Box<GameMap>,
    objects: Box<ObjectSprites>,
    /// True when the last frame drawn showed the map in memory.
    matched: bool,
    held_frames: i32,
    /// True while the bigger picture is wanted, and the frames a change has waited.
    wide: bool,
    waited: i32,
    /// True when the frame under way takes its surroundings from the map.
    map_drawn: bool,
    /// What the last frame's surroundings were drawn from at its first line: the chip's state, and the map's.
    sources: Option<(u32, [u8; 19], u32)>,
    /// The surroundings of the frame under way have the same sources as the last frame's.
    round_same: bool,
    /// Per layer: the world pixel at the top-left of the console's picture in the frame under way.
    map_x: [i32; 2],
    map_y: [i32; 2],

    /// The chip's sprites that reach outside the console's picture, from the one walk of its list a frame.
    chip_sprites: [Entry; 80],
    chip_count: usize,
    /// Per line of the console's picture: how many of them count, where a masking sprite hides the rest.
    chip_limit: [u8; LINES as usize],
    unseen: Unseen,
}

fn reg(vdp: &Vdp, n: usize) -> i32 {
    vdp.reg[n] as i32
}

fn vscroll(vdp: &Vdp, layer: usize) -> i32 {
    vdp.vsram[layer] as i32 & 0x3ff
}

fn display_on(vdp: &Vdp) -> bool {
    reg(vdp, 1) & 0x40 != 0
}

/// Width and height of the planes in pixels.
fn plane_size(vdp: &Vdp) -> (i32, i32) {
    let size = reg(vdp, 16);
    (PLANE_CELLS[(size & 3) as usize] * 8, PLANE_CELLS[(size >> 4 & 3) as usize] * 8)
}

fn is_dark(vdp: &Vdp) -> bool {
    !display_on(vdp) || (0..64).all(|i| vdp.cram[i] & 0x0eee == 0)
}

impl WideView {
    pub fn new() -> WideView {
        let mut view = WideView {
            console: Renderer::new(),
            asked: (320, LINES),
            black_round: true,
            map: Box::new(GameMap::new()),
            objects: Box::new(ObjectSprites::new()),
            matched: false,
            held_frames: 0,
            // So that a view switched on in the middle of a map shows it at once.
            wide: true,
            waited: 0,
            map_drawn: false,
            sources: None,
            round_same: false,
            map_x: [0; 2],
            map_y: [0; 2],
            chip_sprites: [Entry::NONE; 80],
            chip_count: 0,
            chip_limit: [0; LINES as usize],
            unseen: Unseen::default(),
        };
        view.set_size(480, 270);
        view
    }

    /// Forgets what was seen; the picture stays as it was asked for.
    pub fn power_on(&mut self) {
        let before = core::mem::replace(self, WideView::new());
        (self.console, self.asked) = (before.console, before.asked);
        self.fit();
    }

    /// Where the console's own picture begins.
    pub fn corner(&self) -> [i32; 2] {
        [self.console.left, self.console.top]
    }

    /// See `widescreen::Picture::hide_unseen`.
    pub fn hide_unseen(&mut self, seen: Option<Seen>) {
        if self.unseen.set(seen) {
            self.sources = None;
        }
    }

    pub fn set_sprite_limit(&mut self, on: bool) {
        self.console.set_sprite_limit(on);
    }

    /// How large the picture is on a map: never less than the console's own.
    pub fn set_size(&mut self, width: i32, height: i32) {
        self.asked = (width.max(320), height.max(LINES));
        self.fit();
    }

    /// Gives the picture the size for what is shown.
    fn fit(&mut self) {
        let r = &mut self.console;
        let size = if self.wide { self.asked } else { (r.width, LINES) };
        if size != (r.out_width, r.out_height) || r.left + r.width + r.right != r.out_width {
            (r.out_width, r.out_height) = size;
            self.lay_out();
        }
    }

    /// The map shown is an open field, which is too big for the work RAM.
    pub fn on_world_map(&self) -> bool {
        self.wide && self.map.valid && self.map.layers[0].is_band()
    }

    /// The console's picture in the middle, with margins that make up the difference.
    fn lay_out(&mut self) {
        let r = &mut self.console;
        r.left = (r.out_width - r.width) / 2;
        r.right = r.out_width - r.width - r.left;
        r.top = (r.out_height - LINES) / 2;
        r.bottom = r.out_height - LINES - r.top;
        r.allocate();
        self.black_round = true;
        self.sources = None;
    }

    /// Whether the frame's surroundings may be drawn from the map: when plane B shows it; or shows it with the chunk
    /// definitions trusted last (a box is open); or, while a battle is starting, when memory still holds exactly the
    /// map that last fitted.
    fn settle(&mut self, vdp: &Vdp) -> bool {
        if !self.map.valid {
            return false;
        }
        let mut ok = false;
        if self.map.has_fresh {
            ok = self.plane_fits(vdp, true);
            if ok {
                self.map.trust_fresh();
            } else if !self.map.have_trusted() {
                return false;
            }
        }
        ok = ok || self.plane_fits(vdp, false);
        if !ok && self.map.battle_starting && self.held_frames < HELD_FRAMES && self.map.same_as_fitted() {
            self.held_frames += 1;
            return true;
        }
        ok = ok || self.picture_over_map(vdp);
        if ok {
            self.held_frames = 0;
            self.map.fitted();
        }
        ok
    }

    /// Where each layer really is in the picture the chip is about to draw: the camera, moved by however much
    /// the chip's scroll differs from the scroll that goes with it (minus the camera across, the camera down).
    /// With scroll per line, as for picture line `line`.
    fn place_map(&mut self, vdp: &Vdp, line: i32) {
        let (size_x, size_y) = plane_size(vdp);
        let table = ((reg(vdp, 13) & 0x3f) << 10) + h_scroll_row(reg(vdp, 11) & 3, line) * 4;
        for (layer, l) in self.map.layers.iter().enumerate() {
            let dx = (-l.camera_x & 0x3ff) - (word(vdp, table + layer as i32 * 2) & 0x3ff);
            let dy = vscroll(vdp, layer) - (l.camera_y & 0x3ff);
            self.map_x[layer] = l.camera_x + ((dx + (size_x >> 1)) & (size_x - 1)) - (size_x >> 1);
            self.map_y[layer] = l.camera_y + ((dy + (size_y >> 1)) & (size_y - 1)) - (size_y >> 1);
        }
    }

    /// What plane B holds for a cell of the background's world, as the layers were last placed.
    fn plane_b_word<'a>(&self, vdp: &'a Vdp) -> impl Fn(i32, i32) -> i32 + 'a {
        let (size_x, size_y) = plane_size(vdp);
        let x = self.map_x[1] + (word(vdp, ((reg(vdp, 13) & 0x3f) << 10) + 2) & 0x3ff);
        let y = self.map_y[1] - vscroll(vdp, 1);
        let table = name_table_b(vdp);
        move |cell_x, cell_y| {
            let px = (cell_x * 8 - x) & (size_x - 1);
            let py = (cell_y * 8 - y) & (size_y - 1);
            word(vdp, table + (((py >> 3) * (size_x >> 3) + (px >> 3)) << 1))
        }
    }

    /// True when plane B, in the cells wholly inside the console's picture, holds what the map says is there: by the
    /// chunk definitions in work RAM now (`fresh`), or by the trusted ones.
    fn plane_fits(&mut self, vdp: &Vdp, fresh: bool) -> bool {
        if reg(vdp, 11) & 7 != 0 {
            return false; // scroll per line or column: not a plain scrolled map
        }
        self.place_map(vdp, 0);
        let plane = self.plane_b_word(vdp);
        let (x, y) = (self.map_x[1], self.map_y[1]);
        let mut bad = 0;
        for cy in (y + 7) >> 3..(y + LINES) >> 3 {
            for cx in (x + 7) >> 3..(x + self.console.width) >> 3 {
                let cell = if fresh { self.map.fresh_cell(cx, cy) } else { self.map.row(1, cy)(cx) };
                if plane(cx, cy) != cell {
                    bad += 1;
                    if bad > MISMATCH_LIMIT {
                        return false;
                    }
                }
            }
        }
        true
    }

    /// True when every cell of plane B that differs from the map lies in one small block, most of which differs, and
    /// which touches no edge of the picture: a picture in a frame drawn over a map still on screen (a talk's comic
    /// pictures). The rest of the plane still shows the map, so the surroundings stay.
    fn picture_over_map(&mut self, vdp: &Vdp) -> bool {
        if reg(vdp, 11) & 7 != 0 {
            return false;
        }
        let plane = self.plane_b_word(vdp);
        let l = &self.map.layers[1];
        let (cx0, cx1) = ((l.camera_x + 7) >> 3, (l.camera_x + self.console.width) >> 3);
        let (cy0, cy1) = ((l.camera_y + 7) >> 3, (l.camera_y + LINES) >> 3);
        let mut bad = 0;
        let (mut x0, mut x1, mut y0, mut y1) = (cx1, cx0 - 1, cy1, cy0 - 1);
        for cy in cy0..cy1 {
            for cx in cx0..cx1 {
                if plane(cx, cy) == self.map.row(1, cy)(cx) {
                    continue;
                }
                bad += 1;
                x0 = x0.min(cx);
                x1 = x1.max(cx);
                y0 = y0.min(cy);
                y1 = y1.max(cy);
                if x1 - x0 >= PICTURE_COLUMNS || y1 - y0 >= PICTURE_ROWS {
                    return false;
                }
            }
        }
        if bad <= MISMATCH_LIMIT {
            return bad > 0;
        }
        if x0 == cx0 || x1 == cx1 - 1 || y0 == cy0 || y1 == cy1 - 1 {
            return false;
        }
        bad * 4 >= (x1 - x0 + 1) * (y1 - y0 + 1) * 3
    }

    /// The chip's sprite list, once a frame: what reaches outside the console's picture, at the whole signed position
    /// the game wrote, so that a sprite beyond the console's edge stays where it is.
    fn walk_sprites(&mut self, vdp: &Vdp) {
        let width = self.console.width;
        let h40 = width == 320;
        let table = sprite_table(vdp, h40);
        let max_sprites = if h40 { 80 } else { 64 };
        let mut seen = [false; LINES as usize];
        self.chip_limit = [u8::MAX; LINES as usize];
        self.chip_count = 0;
        let mut index = 0;
        for _ in 0..max_sprites {
            let head = vdp.sprite_head(index);
            let y = (head >> 16 & 0x1ff) as i32 - 128;
            let size = (head >> 8 & 0xff) as i32;
            let at = table + index * 8;
            let word_x = word(vdp, at + 6);
            // One the game put away must not come back into view.
            if word_x >= PUT_AWAY_BELOW || y + 128 >= PUT_AWAY_BELOW {
                // A sprite at horizontal position 0 hides the rest of the list on a line where another came before it.
                let end = y + (size & 3) * 8 + 8;
                for line in y.max(0)..end.min(LINES) {
                    let line = line as usize;
                    if word_x & 0x1ff != 0 {
                        seen[line] = true;
                    } else if seen[line] {
                        self.chip_limit[line] = self.chip_limit[line].min(self.chip_count as u8);
                    }
                }
                let e = Entry { x: word_x as i16 as i32 - 128, y, size, attr: word(vdp, at + 4) };
                if e.shows(&self.console) {
                    self.chip_sprites[self.chip_count] = e;
                    self.chip_count += 1;
                }
            }
            index = (head & 0x7f) as i32;
            if index == 0 || index >= max_sprites {
                break;
            }
        }
    }

    /// The sprites round the console's picture on row `y`: the chip's own, and behind them the ones the game left out.
    fn draw_sprites(&mut self, vdp: &Vdp, y: i32) {
        let (left, width) = (self.console.left, self.console.out_width);
        let line = &mut self.console.sprites;
        line.fill(0);
        let limit = self.chip_limit.get(y as usize).map_or(self.chip_count, |&n| self.chip_count.min(n as usize));
        for e in self.chip_sprites[..limit].iter().chain(self.objects.entries()) {
            let row = y - e.y;
            if row >= 0 && row < (e.size & 3) * 8 + 8 {
                let cells = (e.size >> 2 & 3) + 1;
                sprite_row(line, &vdp.vram, e.x + left, 0, width, row, e.size, e.attr, cells, 0);
            }
        }
    }

    /// One layer of the map into its line buffer, for output columns `from` to `to` of row `y`.
    fn map_layer(&mut self, vdp: &Vdp, layer: usize, y: i32, from: i32, to: i32) {
        let world_y = self.map_y[layer] + y;
        let ox = self.map_x[layer] - self.console.left; // the world pixel at output column 0
        let line = if layer == 0 { &mut self.console.plane_a } else { &mut self.console.plane_b };
        let mut entry = self.map.row(layer, world_y >> 3);
        for i in (from - (ox + from & 7)..to).step_by(8) {
            tile_whole(line, i, tile_row(&vdp.vram, entry(ox + i >> 3), world_y & 7));
        }
    }

    /// Output columns `from` to `to` of row `y` (which may lie above or below the console's lines) from the map: both
    /// layers and the line's sprites in the console's priority order, black beyond the map's edge.
    fn map_span(&mut self, vdp: &Vdp, y: i32, from: i32, to: i32) {
        let base = (self.console.top + y) * self.console.out_width;
        if !display_on(vdp) {
            fill(&mut self.console.dots, base + from, base + to, vdp.reg[7] & 0x3f);
            return;
        }
        let ground = &self.map.layers[0];
        let start = self.console.left - self.map_x[0]; // the output column of the map's left edge
        let world_y = self.map_y[0] + y;
        let lo = start.clamp(from, to);
        let mut hi = (start + ground.columns as i32 * 32).clamp(lo, to);
        if world_y < 0 || world_y >= ground.rows as i32 * 32 {
            hi = lo;
        }
        fill(&mut self.console.dots, base + from, base + lo, NO_DOT);
        fill(&mut self.console.dots, base + hi, base + to, NO_DOT);
        self.map_layer(vdp, 0, y, lo, hi);
        self.map_layer(vdp, 1, y, lo, hi);
        self.console.compose(vdp, base, lo, hi);
        if self.unseen.hides {
            for i in (lo - ((lo - start) & 7)..hi).step_by(8) {
                if self.unseen.hidden((i - start) >> 3, world_y >> 3) {
                    fill(&mut self.console.dots, base + i.max(lo), base + (i + 8).min(hi), NO_DOT);
                }
            }
        }
    }

    /// Rows above or below the console's picture, all from the map.
    fn margin_rows(&mut self, vdp: &Vdp, from: i32, to: i32) {
        for y in from..to {
            self.console.colour_row(vdp, self.console.top + y);
            self.draw_sprites(vdp, y);
            self.map_span(vdp, y, 0, self.console.out_width);
        }
    }

    /// At a frame's first line: decides whether its surroundings are drawn from the map.
    fn begin(&mut self, vdp: &Vdp) {
        let width = if vdp.h40() { 320 } else { 256 };
        if width != self.console.width {
            self.console.width = width;
            self.fit();
        }
        self.console.begin(vdp);
        let sources = Some((vdp.version, vdp.picture_registers(), self.map.version));
        // A map held for a battle's opening is held for a time only.
        let same = self.sources == sources && self.held_frames == 0;
        self.sources = sources;
        if !same {
            self.matched = self.settle(vdp);
        }
        let was_drawn = self.map_drawn;
        // Scroll per column is not a plain scrolled map.
        self.map_drawn = self.wide && self.matched && reg(vdp, 11) & 4 == 0;
        if self.map_drawn != was_drawn {
            self.console.forget();
        }
        self.round_same = same && was_drawn && self.objects.same;
        if self.map_drawn {
            if !self.round_same {
                self.place_map(vdp, 0);
                self.walk_sprites(vdp);
            }
            self.black_round = false;
        } else if !self.black_round {
            self.console.clear();
            self.black_round = true;
        }
    }
}

impl Game for WideView {
    /// Called before every frame that will be shown. A frame that is not shown needs nothing.
    fn before_frame(&mut self, vdp: &mut Vdp, mem: &Mem) {
        self.map.take(mem.rom(), &mem.ram);
        self.objects.take(mem.rom(), &mem.ram, &self.console);
        let dark = is_dark(vdp);
        // On a lit screen a picture that no longer fits the map only turns the surroundings black.
        let want = self.map.valid && (self.matched || (!dark && self.wide));
        if want == self.wide {
            self.waited = 0;
        } else {
            self.waited += 1;
            if dark || self.waited > HOLD_FRAMES {
                self.wide = want;
                self.waited = 0;
            }
        }
        // Asked each time, because a loaded state brings its own `wide`.
        self.fit();
    }

    fn render_line(&mut self, vdp: &mut Vdp, _mem: &Mem, y: i32) {
        let vdp = &*vdp;
        if y == 0 {
            self.begin(vdp);
        }
        let Renderer { left, width, top, bottom, out_width, .. } = self.console;
        let right = left + width;
        let same = self.console.up_to_date(vdp, y);
        if !same {
            self.console.console_row(vdp, y, top + y, left, right, false, !self.map_drawn);
        }
        if !self.map_drawn || same && self.round_same {
            return;
        }
        self.console.changed = true;
        let per_line = reg(vdp, 11) & 3 != 0;
        if per_line {
            self.place_map(vdp, y);
        }
        self.draw_sprites(vdp, y);
        self.map_span(vdp, y, 0, left);
        self.map_span(vdp, y, right, out_width);
        if y == MARGIN_ROWS_AT_LINE {
            if per_line {
                self.place_map(vdp, 0);
            }
            self.margin_rows(vdp, -top, 0);
            if per_line {
                self.place_map(vdp, LINES - 1);
            }
            self.margin_rows(vdp, LINES, LINES + bottom);
        }
    }

    fn image(&self) -> Image<'_> {
        self.console.image()
    }
}

mdengine::keep!(WideView: map, objects, matched, held_frames, wide, waited);
