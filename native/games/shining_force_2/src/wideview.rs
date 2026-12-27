// SPDX-License-Identifier: GPL-3.0-only
//! A picture bigger than the console's 256 by 224 in Shining Force II's towns, fields and battles.
//!
//! The whole current map lies unpacked in work RAM: a layout of 64 x 64 block numbers, and the blocks' 3 x 3 cells. Its
//! planes are exactly as wide as the screen, so they hold nothing beyond the console's picture. Each plane shows the layout
//! at its own place: one holds the map, the other the roofs, elsewhere in the same layout, or a background. Text boxes,
//! menus and the squares a unit can reach are drawn into plane A over whatever it holds. Units are sprites, and the game
//! leaves out every unit outside the console's picture.
//!
//! The layout, the blocks, the camera and the units are copied before every frame: that is what the vertical interrupt at
//! the frame's start sends to the chip, so the copy and the picture belong together. At the first line the copy is compared
//! with what plane B holds; if they do not agree, the area around the console's picture is black for that frame.
//!
//! The side view of an attack, the title and the starting menus are fixed compositions and keep the console's size. The size
//! changes on a black screen. Nothing is shown past the part of the map the camera is confined to: other rooms lie right
//! beside it in the layout.
//!
//! In a battle the game shows two small windows, of the ground and of a unit, which move to the picture's edges.

use crate::ear::{self, changed_words, Event, REPLACED_WORDS};
use crate::mapcopy::{map_plane, BLOCK_BYTES, LAYOUT_BYTES};
use crate::ram::{self, BLOCK_PIXELS, GRID_SIZE, MAP_BLOCKS, NO_BATTLE};
use crate::seen::{Rect, HIDDEN_COLUMNS, SEEN_SCENES};
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{h_scroll, is_dark, nearest, plane_cell, v_scroll, Change, Layer, Machine, Margins, Moves, Place, Round, Scene, Sprite, BLACK};

const SCREEN_WIDTH: i32 = 256;
const SCREEN_HEIGHT: i32 = 224;
/// The unit table without its last record, which has a routine of its own.
const UNITS: i32 = 47;
/// The game's own scroll variables and the values in its scroll buffers, X then Y, for plane A and for plane B. The sprite
/// routine shifts every unit by their difference, so that units stay on the map when the screen shakes.
const SCROLL: [(i32, i32); 2] = [(0xa804, 0xa808), (0xa806, 0xa80a)];
const BUFFER: [(i32, i32); 2] = [(0xd100, 0xd500), (0xd102, 0xd502)];
/// The blink counter, its reload value and its threshold: units with the blink flag are hidden while counter - threshold is
/// 0 or more.
const BLINK_COUNT: i32 = 0xaf69;
const BLINK_RELOAD: i32 = 0xaf6a;
const BLINK_LIMIT: i32 = 0xaf6b;
/// Units on a layer above this one are drawn in front of high-priority tiles.
const FRONT_LAYER: i32 = 0xb13f;

/// Offsets in a unit's record.
const X: i32 = 0x00;
const Y: i32 = 0x02;
const FACING: i32 = 0x10;
const LAYER: i32 = 0x11;
const SLOT: i32 = 0x12;
const FLAGS: i32 = 0x1d;
const ANIMATION: i32 = 0x1e;
/// A unit that is not on the map is kept at this position or beyond.
const OFF_MAP_UNITS: i32 = 0x6000;

/// The game's sprite routine, as read at $004C68. For each unit:
///   x, y on screen = (position - view + 15) >> 4, the view being that of the plane with the map;
///   left out when x or y is below -24 or above 256;
///   the sprite is 24 x 24, drawn 16 rows above y, from sprite number 16 + the unit's number;
///   its tiles are 18 per unit from tile $380 (two poses of nine), chosen by the unit's slot byte;
///   the second pose while the animation counter is 15 or more (it counts 0 to 30);
///   palette line 2; flipped down when the low two bits of the flags are 2; mirrored for the facings the table at $004E16
///   marks 0; in front when its layer is above the byte at $FFB13F.
const SPRITE_ROUTINE: [u8; 16] = [0x4a, 0x38, 0xaf, 0x69, 0x66, 0x06, 0x11, 0xf8, 0xaf, 0x6a, 0xaf, 0x69, 0x53, 0x38, 0xaf, 0x69];
const SPRITE_ROUTINE_AT: usize = 0x004c68;
/// The bounds test inside it: compare with -24 and 256.
const CULL_TEST: [u8; 6] = [0x0c, 0x40, 0xff, 0xe8, 0x6d, 0x00];
const CULL_TEST_AT: usize = 0x004cea;
const DRAWN: std::ops::RangeInclusive<i32> = -24..=256;
const FACING_TABLE: i32 = 0x004e16;
const FIRST_UNIT_SPRITE: usize = 16;
const UNIT_TILES: i32 = 0x380;
const TILES_PER_POSE: i32 = 9;
/// The chip's size byte for 3 x 3 cells.
const UNIT_SIZE: i32 = 0x0a;
/// The sprite's top is this far above the unit's y.
const UNIT_RISE: i32 = 16;
/// The Y the routine gives a unit it leaves out.
const PARKED_Y: i32 = 1;

/// The planes show the copy when no more than this many of the 800-odd cells on screen differ (a strip being redrawn while
/// scrolling).
const MISMATCH_LIMIT: i32 = 64;
/// The windows' height in pixels.
const WINDOW: i32 = 40;

/// An entry as the game draws it on a square that can be reached: the same tile on palette line 1.
fn marked(entry: i32) -> i32 {
    entry & 0x9fff | 0x2000
}

/// The map and the units as they stood before one frame.
struct Copy {
    valid: bool,
    layout: Vec<u8>,
    blocks: Vec<u8>,
    units: Vec<u8>,
    /// In a battle: what each square costs the unit being moved, $FF where it cannot go, 48 x 48.
    cost: Vec<u8>,
    map: i32,
    battle: i32,
    /// The plane with the map.
    primary: usize,
    /// For each plane the pixel of the layout at the top-left of the console's picture.
    origin: [(i32, i32); 2],
    /// The part of the map the camera can show, in pixels: from (x0, y0) up to (x1, y1).
    clip: [i32; 4],
    /// What the sprite routine subtracts from a unit's position.
    view: (i32, i32),
    blinked_out: bool,
    front_layer: i32,
    /// Frames since power-on: moves the poses of units the game is not animating.
    frame: u64,
    /// The planes were found to show the squares the cost grid marks.
    range_shown: bool,
}

impl Default for Copy {
    fn default() -> Self {
        Copy {
            valid: false,
            layout: vec![0; LAYOUT_BYTES],
            blocks: vec![0; BLOCK_BYTES],
            units: vec![0; (UNITS * ram::ENTITY_SIZE) as usize],
            cost: vec![0; (GRID_SIZE * GRID_SIZE) as usize],
            map: 0,
            battle: NO_BATTLE,
            primary: 1,
            origin: [(0, 0); 2],
            clip: [0; 4],
            view: (0, 0),
            blinked_out: false,
            front_layer: 0,
            frame: 0,
            range_shown: false,
        }
    }
}

impl Copy {
    /// `map` is the number of the map the layout belongs to, which the game changes some frames before the layout.
    fn take(&mut self, ram: &[u8], frame: u64, map: i32) {
        let part = |to: &mut Vec<u8>, from: i32| {
            let length = to.len();
            to.copy_from_slice(&ram[from as usize..][..length]);
        };
        part(&mut self.layout, ram::LAYOUT);
        part(&mut self.blocks, ram::BLOCKS);
        part(&mut self.units, ram::ENTITIES);
        part(&mut self.cost, ram::MOVE_COST);
        (self.map, self.battle, self.frame) = (map, ram.u8(ram::BATTLE), frame);
        let primary = map_plane(ram);
        self.primary = primary;
        // Pixel (x, y) of the screen shows pixel (view / 16 + x, view / 16 + y + 8) of the layout.
        self.origin = [ram::VIEW_A, ram::VIEW_B].map(|at| (ram.u16(at) >> 4, (ram.u16(at + 2) >> 4) + ram::SCREEN_TOP));
        // The camera is kept inside the squares from the least X and Y to the greatest. Of those the console never shows
        // the outermost 8 pixels. What it shows now is inside by definition: a scripted scene may move the camera further.
        let bound = |n: i32, more: i32| (ram.u16(ram::AREA_BOUNDS + n * 2) >> 4) + more;
        let (x, y) = self.origin[primary];
        self.clip = [
            bound(0, 8).min(x + HIDDEN_COLUMNS),
            bound(1, 8).min(y),
            bound(2, 16).max(x + SCREEN_WIDTH),
            bound(3, 16).max(y + SCREEN_HEIGHT),
        ];
        // The map plane's view, moved by any difference between the scroll variable and the scroll buffer, less 15 so that
        // the shift rounds up.
        let ((scroll_x, scroll_y), (buffer_x, buffer_y)) = (SCROLL[primary], BUFFER[primary]);
        let view = if primary == 0 { ram::VIEW_A } else { ram::VIEW_B };
        self.view = (
            ((ram.s16(scroll_x) - ram.s16(buffer_x)) << 4) + ram.u16(view) - 15,
            ((ram.s16(buffer_y) - ram.s16(scroll_y)) << 4) + ram.u16(view + 2) - 15,
        );
        // The routine first steps the blink counter, then compares.
        let count = match ram.u8(BLINK_COUNT) {
            0 => ram.u8(BLINK_RELOAD),
            count => count,
        };
        self.blinked_out = (count - 1 - ram.u8(BLINK_LIMIT)) as i8 >= 0;
        self.front_layer = ram.u8(FRONT_LAYER) as i8 as i32;
        (self.range_shown, self.valid) = (false, true);
    }

    fn reachable(&self, x: i32, y: i32) -> bool {
        (0..GRID_SIZE).contains(&x) && (0..GRID_SIZE).contains(&y) && self.cost[(y * GRID_SIZE + x) as usize] != 0xff
    }

    /// The entry of a cell of the layout, 0 outside it.
    fn cell(&self, x: i32, y: i32) -> i32 {
        if x < 0 || y < 0 || x >= MAP_BLOCKS * 3 || y >= MAP_BLOCKS * 3 {
            return 0;
        }
        let block = self.layout.u16((y / 3 * MAP_BLOCKS + x / 3) * 2) & 0x3ff;
        self.blocks.u16(block * 18 + (y % 3 * 3 + x % 3) * 2)
    }

    /// Where the game's routine puts a unit that is on the map.
    fn unit(&self, n: i32) -> Option<(i32, i32)> {
        let at = n * ram::ENTITY_SIZE;
        let (x, y) = (self.units.u16(at + X), self.units.u16(at + Y));
        let shift = |place: i32, view: i32| (place - view) as i16 as i32 >> 4;
        (x < OFF_MAP_UNITS && y < OFF_MAP_UNITS).then(|| (shift(x, self.view.0), shift(y, self.view.1)))
    }

    /// Whether any of it is inside the console's picture.
    fn has_on_screen(&self, n: i32) -> bool {
        let side = HIDDEN_COLUMNS - BLOCK_PIXELS + 1..SCREEN_WIDTH;
        self.unit(n).is_some_and(|(x, y)| side.contains(&x) && (1 - BLOCK_PIXELS..SCREEN_HEIGHT).contains(&(y - UNIT_RISE)))
    }

    /// A unit the game leaves out because it lies outside the console's picture, as its routine would draw it.
    fn left_out(&self, rom: &[u8], n: i32) -> Option<Sprite> {
        let units = &self.units[..];
        let at = n * ram::ENTITY_SIZE;
        let (x, y) = self.unit(n)?;
        let flags = units.u8(at + FLAGS);
        if DRAWN.contains(&x) && DRAWN.contains(&y) || flags & 0x80 != 0 && self.blinked_out {
            return None;
        }
        // The game does not step the animation of a unit it leaves out, so it is moved on by the frames that have passed. $FF
        // stands still in the first pose.
        let (step, period) = if flags & 0x10 != 0 { (3, 11) } else { (1, 31) };
        let animation = match units.u8(at + ANIMATION) {
            0xff => 0,
            start => (start / step + (self.frame % period as u64) as i32) % period * step,
        };
        let pose = if animation >= 15 { TILES_PER_POSE } else { 0 };
        let mut attr = (UNIT_TILES + pose + units.u8(at + SLOT) * 2 * TILES_PER_POSE) & 0x7ff | 0x4000;
        let signed = |field: i32| units.u8(at + field) as i8 as i32;
        for (bit, on) in [
            (0x1000, flags & 3 == 2),
            (0x0800, rom.u8(FACING_TABLE + signed(FACING)) == 0),
            (0x8000, self.front_layer < signed(LAYER)),
        ] {
            attr |= if on { bit } else { 0 };
        }
        Some(Sprite { x, y: y - UNIT_RISE, size: UNIT_SIZE, attr, bank: false })
    }

    /// Where a plane's layout is on the picture the chip shows.
    fn placed(&self, vdp: &Vdp, plane: usize) -> (i32, i32) {
        let cells = |bits: u8| [256, 512, 256, 1024][bits as usize & 3];
        let (x, y) = self.origin[plane];
        let size = vdp.reg[16];
        (nearest(x, -h_scroll(vdp, plane, 0), cells(size)), nearest(y, v_scroll(vdp, plane), cells(size >> 4)))
    }

    /// Whether plane B shows the copy. Boxes and menus are drawn on plane A only.
    fn shown(&self, vdp: &Vdp) -> bool {
        // A chip that scrolls by lines or columns does not show a map.
        if !self.valid || vdp.reg[11] & 7 != 0 {
            return false;
        }
        let (left, top) = self.placed(vdp, 1);
        let mut wrong = 0;
        for y in (top + 7) >> 3..(top + SCREEN_HEIGHT) >> 3 {
            for x in (left + HIDDEN_COLUMNS + 7) >> 3..(left + SCREEN_WIDTH) >> 3 {
                wrong += (on_plane(vdp, 1, (left, top), x, y) != self.cell(x, y)) as i32;
            }
            if wrong > MISMATCH_LIMIT {
                return false;
            }
        }
        true
    }
}

/// What a plane holds for a cell of its layout, which lies at `placed`.
fn on_plane(vdp: &Vdp, plane: usize, placed: (i32, i32), x: i32, y: i32) -> i32 {
    let across = x * 8 - placed.0 - h_scroll(vdp, plane, 0);
    let down = y * 8 - placed.1 + v_scroll(vdp, plane);
    plane_cell(vdp, plane, across >> 3, down >> 3)
}

/// The number of the map whose layout is in memory. The game writes a new map's number while the old map is still on screen
/// and fades out, so it is taken up only on a dark screen, or when the layout itself was replaced.
struct MapNumber(Option<i32>);

impl MapNumber {
    fn step(&mut self, ram: &[u8], dark: bool, last: Option<&[u8]>) -> i32 {
        let now = ram.u8(ram::MAP);
        let replaced = |last: &[u8]| changed_words(ram, last, REPLACED_WORDS + 1) > REPLACED_WORDS;
        match self.0 {
            Some(map) if map == now || !dark && !last.is_none_or(replaced) => map,
            _ => *self.0.insert(now),
        }
    }
}

pub struct Field {
    /// The size, and whether nothing was on screen before this frame, so that it may change at once.
    size: Change,
    jumped: bool,
    kind: &'static str,
    number: MapNumber,
    /// The copy the picture is drawn from, and the one taken before the frame under way, which is `pending` until it was
    /// compared with the planes.
    drawn: Copy,
    taken: Copy,
    pending: bool,
    settled: bool,
    range_was_shown: bool,
    range_held: i32,
    /// The squares last reported to the pages.
    reported: Option<(i32, Rect)>,
    /// The units that the console's picture has shown, and the map and battle they belong to.
    met: (i32, i32, [bool; UNITS as usize]),
}

impl Default for Field {
    fn default() -> Self {
        Field {
            size: Change::default(),
            jumped: true,
            kind: "unknown",
            number: MapNumber(None),
            drawn: Copy::default(),
            taken: Copy::default(),
            pending: false,
            settled: false,
            range_was_shown: false,
            range_held: 0,
            reported: None,
            met: (0, NO_BATTLE, [false; UNITS as usize]),
        }
    }
}

impl Field {
    /// Decides what the frame is drawn from: the new copy when the planes show it; else the one in use while they still show
    /// that (the game replaces the map in memory a few frames before the old picture has faded out); else nothing.
    fn settle(&mut self, m: &Machine) -> bool {
        if !std::mem::take(&mut self.pending) {
            return self.settled;
        }
        self.settled = self.taken.shown(m.vdp);
        if self.settled {
            std::mem::swap(&mut self.taken, &mut self.drawn);
            self.taken.valid = false;
            self.find_range(m.vdp);
            if !is_dark(m.vdp) {
                self.meet();
            }
        } else {
            self.settled = self.drawn.shown(m.vdp);
        }
        self.settled
    }

    /// The game marks the squares a unit can reach, or a target can be picked from, by redrawing them on plane A in another
    /// palette line, inside the console's picture only. The cost grid has the squares, but it is also used while nothing is
    /// marked, as when an enemy works out its move. So the planes decide: the marking is on when every square of the
    /// console's picture that the grid marks is drawn marked, and no other. Squares under a box are skipped.
    fn find_range(&mut self, vdp: &Vdp) {
        let copy = &mut self.drawn;
        if copy.battle == NO_BATTLE || copy.primary != 0 {
            self.range_was_shown = false;
            return;
        }
        let placed = copy.placed(vdp, 0);
        let (left, top) = copy.origin[0];
        let up = |at: i32| (at + BLOCK_PIXELS - 1).div_euclid(BLOCK_PIXELS);
        // One square in from the picture's edges, which are redrawn while scrolling.
        let columns = up(left + HIDDEN_COLUMNS) + 1..=(left + SCREEN_WIDTH) / BLOCK_PIXELS - 2;
        let rows = up(top) + 1..=(top + SCREEN_HEIGHT) / BLOCK_PIXELS - 2;
        let (mut on, mut changed, mut disagree) = (0, 0, 0);
        for (x, y) in rows.flat_map(|y| columns.clone().map(move |x| (x, y))) {
            let (mut same, mut as_marked, mut boxed) = (true, true, false);
            for (cx, cy) in (0..9).map(|t| (x * 3 + t % 3, y * 3 + t / 3)) {
                let (own, got) = (copy.cell(cx, cy), on_plane(vdp, 0, placed, cx, cy));
                same &= got == own;
                boxed |= got != own && got & 0x8000 != 0;
                as_marked &= got == marked(own);
            }
            match (boxed, copy.reachable(x, y)) {
                (true, _) => {}
                (_, true) if as_marked => {
                    on += 1;
                    changed += !same as i32;
                }
                (_, true) => disagree += 1,
                (_, false) => disagree += !same as i32,
            }
        }
        let sure = on >= 2 && changed >= 1 && disagree == 0;
        // The game redraws the squares over a frame or two while the camera moves: the last answer stands for up to three
        // frames in which some are marked and some disagree.
        if sure {
            self.range_held = 0;
        }
        let held = !sure && self.range_was_shown && changed >= 1 && {
            self.range_held += 1;
            self.range_held <= 3
        };
        copy.range_shown = sure || held;
        self.range_was_shown = copy.range_shown;
    }

    fn meet(&mut self) {
        let copy = &self.drawn;
        if (self.met.0, self.met.1) != (copy.map, copy.battle) {
            self.met = (copy.map, copy.battle, [false; UNITS as usize]);
        }
        (0..).zip(&mut self.met.2).for_each(|(n, met)| *met |= copy.has_on_screen(n));
    }

    /// The squares inside the picture, which the pages count as seen: of the bigger one only while it hides nothing.
    fn report(&mut self, round: &Round) {
        let copy = &self.drawn;
        let console = Margins { left: -HIDDEN_COLUMNS, ..Margins::default() };
        let Margins { left, right, top, bottom } = if round.hides_unseen { console } else { round.margins };
        let (x, y) = copy.origin[copy.primary];
        let [x0, y0, x1, y1] = copy.clip;
        let square = |at: i32| at.div_euclid(BLOCK_PIXELS).clamp(0, MAP_BLOCKS - 1);
        let (x0, y0) = (x0.max(x - left), y0.max(y - top));
        let (x1, y1) = (x1.min(x + SCREEN_WIDTH + right), y1.min(y + SCREEN_HEIGHT + bottom));
        if copy.battle != NO_BATTLE || x1 <= x0 || y1 <= y0 {
            return;
        }
        let now = (copy.map, Rect { x0: square(x0), y0: square(y0), x1: square(x1 - 1), y1: square(y1 - 1) });
        if self.reported.replace(now) != Some(now) {
            ear::note(Event::Squares(now.0, now.1));
        }
    }
}

/// The windows of the battle map. Only a whole frame with a figure, a percentage or a health bar in it counts.
fn windows(copy: &Copy, vdp: &Vdp, round: &Round) -> Vec<Moves> {
    let mut found = Vec::new();
    let (left, top) = copy.origin[0];
    if (left | top) & 7 != 0 {
        return found;
    }
    let placed = copy.placed(vdp, 0);
    let cell = |x: i32, y: i32| on_plane(vdp, 0, placed, (left >> 3) + x, (top >> 3) + y);
    let whole = (round.margins.left + SCREEN_WIDTH + round.margins.right, round.margins.top + SCREEN_HEIGHT + round.margins.bottom);
    // Rounded as the console's own distances are, in proportion.
    let scaled = |n: i32, whole: i32, own: i32| (2 * n * whole + own) / (2 * own);
    for y in [1, 22] {
        let mut x = 1;
        while x < 31 {
            let start = x;
            x += 1;
            if cell(start, y) != 0xc060 || cell(start, y + 4) != 0xd060 {
                continue;
            }
            let mut end = start + 1;
            while end < 31 && cell(end, y) == 0xc061 && cell(end, y + 4) == 0xd061 {
                end += 1;
            }
            if cell(end, y) != 0xc860 || cell(end, y + 4) != 0xd860 {
                continue;
            }
            let columns = end - start + 1;
            let bar = matches!(cell(start + 3, y + 2), 0xc001 | 0xc00b);
            let ground = columns == 8 && cell(end - 1, y + 3) == 0xc025;
            let unit = columns >= 15 && bar;
            // An enemy's: its name, HP with the bar, and MP, in a closed frame.
            let enemy = columns == 11
                && bar
                && [(1, 2, 0xc048), (2, 2, 0xc050), (1, 3, 0xc04d), (2, 3, 0xc050)].iter().all(|&(dx, dy, tile)| cell(start + dx, y + dy) == tile)
                && (1..=3).all(|row| cell(start, y + row) == 0xc070 && cell(end, y + row) == 0xc870);
            if !(ground || unit || enemy) {
                continue;
            }
            x = end + 1;
            let (x, y, width) = (start * 8, y * 8, columns * 8);
            let on_left = x + width / 2 < SCREEN_WIDTH / 2;
            let gap = scaled(if on_left { x } else { SCREEN_WIDTH - x - width }, whole.0, SCREEN_WIDTH) + round.cut.0;
            let from_edge = scaled(8, whole.1, SCREEN_HEIGHT) + round.cut.1;
            let to = (
                if on_left { gap } else { whole.0 - gap - width },
                if y < SCREEN_HEIGHT / 2 { from_edge } else { whole.1 - from_edge - WINDOW },
            );
            found.push(Moves { x, y, width, height: WINDOW, to });
        }
    }
    found
}

impl Scene for Field {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let (ram, dark) = (m.ram, is_dark(m.vdp));
        if self.jumped {
            self.pending = false;
            (self.drawn.valid, self.taken.valid) = (false, false);
            self.number = MapNumber(None);
        }
        // The frame before, if it was the console's picture alone.
        self.settle(m);
        let (scene, frame, fresh) = ear::scene();
        if fresh {
            // The side view of an attack scrolls by lines, and its messages run outside its own code, sometimes for seconds.
            let map = SEEN_SCENES.contains(&scene.kind);
            self.kind = if map && m.vdp.reg[11] & 7 != 0 { "fixed" } else { scene.kind };
        }
        let on_map = SEEN_SCENES.contains(&self.kind);
        let passing = matches!(self.kind, "transition" | "unknown" | "");
        let wide = self.size.step(if passing { self.size.on } else { on_map }, dark, self.jumped);
        self.jumped &= !fresh;
        let last = self.drawn.valid.then_some(&self.drawn.layout[..]);
        let map = self.number.step(ram, dark, last);
        // The side view keeps other things at the same addresses, and a map being loaded is half there.
        if on_map {
            self.taken.take(ram, frame, map);
        } else {
            self.taken.valid = false;
        }
        self.pending = true;
        round.boxes.clear();
        (round.hidden_left, round.parked) = (HIDDEN_COLUMNS, Some(PARKED_Y));
        wide.then(|| round.asked.centred(if m.vdp.h40() { 320 } else { SCREEN_WIDTH }, SCREEN_HEIGHT))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if !self.settle(m) {
            return false;
        }
        let copy = &self.drawn;
        round.primary = copy.primary;
        round.layers = copy.origin.map(|(x, y)| Layer::at(x, y));
        let rom = m.rom;
        let has = |at: usize, bytes: &[u8]| rom.get(at..at + bytes.len()) == Some(bytes);
        let units_known = has(SPRITE_ROUTINE_AT, &SPRITE_ROUTINE) && has(CULL_TEST_AT, &CULL_TEST);
        for n in (0..UNITS).filter(|_| units_known) {
            let known = !round.hides_unseen || self.met.2[n as usize];
            round.sprites[FIRST_UNIT_SPRITE + n as usize] = copy.left_out(rom, n).filter(|_| known).map_or(Place::Game, Place::Round);
        }
        if copy.battle != NO_BATTLE && round.asked.displays_at_edges && !m.vdp.h40() {
            round.boxes = windows(copy, m.vdp, round);
        }
        if !is_dark(m.vdp) {
            self.report(round);
        }
        true
    }

    fn cells(&mut self, _m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let copy = &self.drawn;
        for (x, cell) in (x..).zip(row) {
            *cell = copy.cell(x, y);
            if layer == 0 && copy.range_shown && x >= 0 && y >= 0 && copy.reachable(x / 3, y / 3) {
                *cell = marked(*cell);
            }
        }
    }

    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let [x0, y0, x1, y1] = self.drawn.clip;
        let on_row = (y0..y1).contains(&(y * 8));
        for (x, cell) in (x..).zip(row) {
            if !on_row || !(x0..x1).contains(&(x * 8)) {
                *cell = BLACK;
            }
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        self.jumped |= s.reading();
    }
}
