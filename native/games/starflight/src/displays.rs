// SPDX-License-Identifier: GPL-3.0-only
//! The status displays of flight and of a planet's surface. The game draws them on plane B, over a world on plane A. Here the
//! cells that show something are joined into displays, and each display goes to the edge of the bigger picture that it is
//! nearest to.
//!
//! The game draws and clears its boxes a few cells at a time while the picture is shown. A frame may begin with a row of a box
//! half cleared, which joins two displays into one that would belong in the middle. So a new place is compared with the one
//! before, cell by cell:
//! - a display whose cells all had the place it gets now takes it at once, with any cells it has gained;
//! - otherwise a cell takes a new place when it came twice in a row; until then it keeps its place, or is not shown when it
//!   had none;
//! - a cell that is empty now keeps its place for one frame: what the game draws there later in the frame belongs there.
//!
//! After `HOLD_LIMIT` frames that differ, the new places are taken as they are.

use mdengine::renderer::{name_table_b, word, Palette, PLANE_CELLS};
use mdengine::vdp::Vdp;
use widescreen::Places;

pub const COLUMNS: usize = 40;
pub const ROWS: usize = 28;
pub const CELLS: usize = COLUMNS * ROWS;
/// A pixel of a display where the world shows. No colour of the console has this number.
pub const CLEAR: u8 = 255;
/// The size of the console's picture.
const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
/// A run of this many cells in a row is a bar, which stays in the middle across.
const BAR: usize = 36;
/// A display whose middle lies before the first of these goes to the left or the top edge, after the second to the other.
const THIRD_X: [i32; 2] = [107, 213];
const THIRD_Y: [i32; 2] = [75, 149];
const MOST_GROUPS: usize = 250;
const HOLD_LIMIT: u32 = 3;

/// How far something moves, in pixels.
type Move = [i32; 2];

/// The size of the bigger picture, the margins at its left, right, top and bottom, and what the screen cuts off of it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Frame {
    pub size: [i32; 2],
    pub before: [i32; 2],
    pub after: [i32; 2],
    pub cut: [i32; 2],
}

/// The cells joined into displays: for each cell the display's number, 0 for none, and for each number how far it moves.
/// `moves[0]` is not used.
#[derive(Clone, PartialEq, Hash)]
pub struct Groups {
    pub of: [u8; CELLS],
    pub moves: Vec<Move>,
}

impl Default for Groups {
    fn default() -> Self {
        Groups { of: [0; CELLS], moves: vec![[0; 2]] }
    }
}

impl Groups {
    fn place(&self, cell: usize) -> Option<Move> {
        (self.of[cell] != 0).then(|| self.moves[self.of[cell] as usize])
    }

    /// Makes one display of all cells with the same place. `by_shape`: only of those that were one before too.
    fn regroup(&mut self, places: &[Option<Move>], by_shape: bool) {
        let mut shapes = vec![0];
        let mut of = [0; CELLS];
        let mut moves = vec![[0; 2]];
        for (cell, place) in places.iter().enumerate() {
            let Some(place) = *place else { continue };
            let shape = if by_shape { self.of[cell] } else { 0 };
            let known = (1..moves.len()).find(|&g| moves[g] == place && shapes[g] == shape);
            let group = known.unwrap_or_else(|| {
                moves.push(place);
                shapes.push(shape);
                moves.len() - 1
            });
            if group > 255 && by_shape {
                return self.regroup(places, false);
            }
            of[cell] = group as u8;
        }
        *self = Groups { of, moves };
    }
}

fn middle(from: i32, to: i32, thirds: [i32; 2]) -> i32 {
    let at = (from + to) >> 1;
    (at > thirds[1]) as i32 - (at < thirds[0]) as i32
}

/// The smallest box round some cells, in cells: first and last column, first and last row.
#[derive(Clone, Copy)]
struct Bounds([i32; 4]);

impl Bounds {
    const NONE: Bounds = Bounds([i32::MAX, -1, i32::MAX, -1]);

    fn add(&mut self, x: usize, y: usize) {
        let (x, y) = (x as i32, y as i32);
        let [x0, x1, y0, y1] = self.0;
        self.0 = [x0.min(x), x1.max(x), y0.min(y), y1.max(y)];
    }
}

/// Finds the displays, as plane B is now, and where each goes. None when the screen is not laid out as this needs.
pub fn find(vdp: &Vdp, frame: &Frame) -> Option<Groups> {
    let reg = &vdp.reg;
    // The narrow picture, scroll by lines or columns, or the window: not seen in these scenes.
    if reg[12] & 1 == 0 || reg[11] & 7 != 0 || reg[17] & 0x9f != 0 || reg[18] & 0x9f != 0 {
        return None;
    }
    let h_scroll = word(vdp, ((reg[13] as i32 & 0x3f) << 10) + 2) & 0x3ff;
    let v_scroll = vdp.vsram[1] as i32 & 0x3ff;
    if (h_scroll | v_scroll) & 7 != 0 {
        return None;
    }
    let (plane_w, plane_h) = (PLANE_CELLS[(reg[16] & 3) as usize], PLANE_CELLS[(reg[16] >> 4 & 3) as usize]);
    let name = name_table_b(vdp);
    // A cell that shows something and is in no display yet.
    const LOOSE: u8 = 255;
    let mut of = [0; CELLS];
    for (cell, group) in of.iter_mut().enumerate() {
        let (x, y) = ((cell % COLUMNS) as i32, (cell / COLUMNS) as i32);
        let row = ((y + (v_scroll >> 3)) & (plane_h - 1)) * plane_w;
        let entry = word(vdp, name + (row + ((x - (h_scroll >> 3)) & (plane_w - 1))) * 2);
        let tile = (entry as usize & 0x7ff) << 5;
        if vdp.vram[tile..tile + 32].iter().any(|&b| b != 0) {
            *group = LOOSE;
        }
    }
    let mut groups = Groups { of, ..Groups::default() };
    let mut bounds = vec![Bounds::NONE];
    let mut bars = vec![false];
    let mut last: Option<(std::ops::Range<usize>, usize)> = None;
    for y in 0..ROWS {
        let row = &mut groups.of[y * COLUMNS..][..COLUMNS];
        let mut bar = None;
        let mut x = 0;
        while x < COLUMNS {
            let end = (x..COLUMNS).find(|&x| row[x] == 0).unwrap_or(COLUMNS);
            if end - x >= BAR {
                bar = Some(x..end);
            }
            x = end + 1;
        }
        last = bar.and_then(|bar| {
            // Rows with the same run are one bar.
            let group = last.take().filter(|(run, _)| *run == bar).map_or(bounds.len(), |(_, group)| group);
            if group > MOST_GROUPS {
                return None;
            }
            if group == bounds.len() {
                bounds.push(Bounds::NONE);
                bars.push(true);
            }
            row[bar.clone()].fill(group as u8);
            bar.clone().for_each(|x| bounds[group].add(x, y));
            Some((bar, group))
        });
    }
    let mut next = Vec::new();
    for start in 0..CELLS {
        if groups.of[start] != LOOSE {
            continue;
        }
        let group = bounds.len();
        if group > MOST_GROUPS {
            return None;
        }
        bounds.push(Bounds::NONE);
        bars.push(false);
        groups.of[start] = group as u8;
        next.push(start);
        while let Some(cell) = next.pop() {
            let (x, y) = (cell % COLUMNS, cell / COLUMNS);
            bounds[group].add(x, y);
            let beside = [
                (x > 0).then(|| cell - 1),
                (x + 1 < COLUMNS).then_some(cell + 1),
                (y > 0).then(|| cell.wrapping_sub(COLUMNS)),
                (y + 1 < ROWS).then_some(cell + COLUMNS),
            ];
            for cell in beside.into_iter().flatten() {
                if groups.of[cell] == LOOSE {
                    groups.of[cell] = group as u8;
                    next.push(cell);
                }
            }
        }
    }
    let centre = [((frame.size[0] - WIDTH) >> 1) - frame.before[0], ((frame.size[1] - HEIGHT) >> 1) - frame.before[1]];
    let to = |side: i32, axis: usize| match side {
        -1 => -frame.before[axis],
        1 => frame.after[axis],
        _ => centre[axis],
    };
    for (Bounds([x0, x1, y0, y1]), bar) in bounds.into_iter().zip(bars).skip(1) {
        let across = if bar { 0 } else { middle(x0 * 8, x1 * 8 + 8, THIRD_X) };
        groups.moves.push([to(across, 0), to(middle(y0 * 8, y1 * 8 + 8, THIRD_Y), 1)]);
    }
    Some(groups)
}

pub struct Displays {
    /// The displays of the frame being drawn. Empty when they stay where the console has them.
    pub now: Groups,
    /// The places used in the last frame, and those `find` gave then.
    shown: Vec<Option<Move>>,
    decided: Vec<Option<Move>>,
    /// The next places are taken as they are.
    fresh: bool,
    differing: u32,
}

impl Default for Displays {
    fn default() -> Self {
        Displays { now: Groups::default(), shown: vec![None; CELLS], decided: vec![None; CELLS], fresh: true, differing: 0 }
    }
}

impl Displays {
    /// A new scene, or another moment was loaded.
    pub fn forget(&mut self) {
        self.now = Groups::default();
        self.fresh = true;
    }

    /// At a picture's first line. False when the displays stay where the console has them.
    pub fn begin(&mut self, vdp: &Vdp, frame: &Frame) -> bool {
        let Some(found) = find(vdp, frame) else {
            self.forget();
            return false;
        };
        self.now = found;
        let places = self.settle();
        self.now.regroup(&places, false);
        true
    }

    fn settle(&mut self) -> Vec<Option<Move>> {
        let wanted: Vec<_> = (0..CELLS).map(|cell| self.now.place(cell)).collect();
        if self.fresh {
            (self.fresh, self.differing) = (false, 0);
            self.shown.clone_from(&wanted);
            self.decided.clone_from(&wanted);
            return wanted;
        }
        let of = &self.now.of;
        // Which displays had places already, and whether one of those differs from the new one.
        let (mut known, mut moved) = ([false; 256], [false; 256]);
        for cell in 0..CELLS {
            if of[cell] != 0 && self.shown[cell].is_some() {
                known[of[cell] as usize] = true;
                moved[of[cell] as usize] |= self.shown[cell] != wanted[cell];
            }
        }
        let mut next: Vec<_> = (0..CELLS)
            .map(|cell| {
                let group = of[cell] as usize;
                if group != 0 && (known[group] && !moved[group] || self.decided[cell] == wanted[cell]) {
                    wanted[cell]
                } else {
                    self.shown[cell].filter(|_| self.decided[cell].is_some())
                }
            })
            .collect();
        self.differing = if next == wanted { 0 } else { self.differing + 1 };
        if self.differing > HOLD_LIMIT {
            next.clone_from(&wanted);
            self.differing = 0;
        }
        self.decided = wanted;
        self.shown.clone_from(&next);
        next
    }

    /// After a picture's last line: cells that the game has filled since the first one join the display they belong to, where
    /// all its other cells have one place. A display none of whose cells had a place stays out. Then what the screen cuts off
    /// is allowed for.
    pub fn end(&mut self, vdp: &Vdp, frame: &Frame) {
        let mut kept: Vec<_> = (0..CELLS).map(|cell| self.now.place(cell)).collect();
        let found = find(vdp, frame).filter(|f| f.moves.len() > 1);
        let shapes = found.is_some() && frame.cut != [0; 2];
        if let Some(found) = found {
            let mut agreed: Vec<Option<Option<Move>>> = vec![None; found.moves.len()];
            for (cell, place) in kept.iter().enumerate().filter(|(_, p)| p.is_some()) {
                let all = &mut agreed[found.of[cell] as usize];
                *all = Some(if all.is_none() || *all == Some(*place) { *place } else { None });
            }
            for (cell, place) in kept.iter_mut().enumerate() {
                let group = found.of[cell] as usize;
                if group != 0 && place.is_none() {
                    *place = agreed[group].flatten();
                }
            }
            self.now.of = found.of;
        }
        self.now.regroup(&kept, shapes);
        if frame.cut != [0; 2] && self.now.moves.len() > 1 {
            self.keep_in(frame);
        }
    }

    /// Moves the displays inwards by what the screen cuts off, and apart where they would then overlap.
    fn keep_in(&mut self, frame: &Frame) {
        let mut parts: Vec<Part> = Vec::new();
        for cell in 0..CELLS {
            let group = self.now.of[cell] as usize;
            if group == 0 {
                continue;
            }
            let at = [(cell % COLUMNS) as i32 * 8, (cell / COLUMNS) as i32 * 8];
            let part = match parts.iter().position(|p| p.group == group) {
                Some(n) => &mut parts[n],
                None => {
                    parts.push(Part { group, cells: Vec::new(), from: [i32::MAX; 2], to: [0; 2] });
                    parts.last_mut().unwrap()
                }
            };
            part.cells.push(at);
            for n in 0..2 {
                part.from[n] = part.from[n].min(at[n]);
                part.to[n] = part.to[n].max(at[n] + 8);
            }
        }
        for part in &mut parts {
            let moves = &mut self.now.moves[part.group];
            for n in 0..2 {
                let side = middle(part.from[n], part.to[n], [THIRD_X, THIRD_Y][n]);
                let (at, size) = (frame.before[n] + moves[n] + part.from[n], part.to[n] - part.from[n]);
                let (cut, all) = (frame.cut[n], frame.size[n]);
                moves[n] += match -side * cut {
                    _ if cut == 0 => 0,
                    step if size > all - 2 * cut => step,
                    step => step.min(all - cut - at - size).max(cut - at),
                };
                let by = frame.before[n] + moves[n];
                (part.from[n], part.to[n]) = (part.from[n] + by, part.to[n] + by);
            }
            let by = [0, 1].map(|n| frame.before[n] + self.now.moves[part.group][n]);
            part.cells.iter_mut().for_each(|c| *c = [c[0] + by[0], c[1] + by[1]]);
        }
        let seen = [frame.cut, [frame.size[0] - frame.cut[0], frame.size[1] - frame.cut[1]]];
        separate(&mut parts, seen, &mut self.now.moves);
    }

    /// Copies the displays into the finished picture.
    pub fn draw(&self, held: &Held, frame: &Frame, out: &mut Out) {
        let mut places = Places::default();
        for (cell, &group) in self.now.of.iter().enumerate().filter(|(_, &g)| g != 0) {
            let (x, y) = ((cell % COLUMNS) as i32 * 8, (cell / COLUMNS) as i32 * 8);
            let by = self.now.moves[group as usize];
            let to = [frame.before[0] + x + by[0], frame.before[1] + y + by[1]];
            for row in 0..8 {
                let Some(&own) = out.rows.get((to[1] + row) as usize) else { continue };
                let theirs = held.palettes[(y + row) as usize];
                let from = &held.dots[((y + row) * WIDTH + x) as usize..][..8];
                for (column, &dot) in (to[0]..).zip(from) {
                    if dot != CLEAR && (0..frame.size[0]).contains(&column) {
                        let at = (to[1] + row) * frame.size[0] + column;
                        out.dots[at as usize] = places.find(out.palettes, own, theirs, dot);
                    }
                }
            }
        }
    }

    /// The cell of the console's picture that is shown at a pixel of the bigger one, counted from the console's corner. The
    /// pixel within the cell stays the same.
    pub fn under(&self, x: i32, y: i32) -> Option<[i32; 2]> {
        let mut last = None;
        for (cell, &group) in self.now.of.iter().enumerate().filter(|(_, &g)| g != 0) {
            let by = self.now.moves[group as usize];
            let at = [x - by[0], y - by[1]];
            if (at[0] >> 3, at[1] >> 3) == ((cell % COLUMNS) as i32, (cell / COLUMNS) as i32) {
                last = Some(at);
            }
        }
        last
    }
}

/// A display with its cells and its box, in the bigger picture.
struct Part {
    group: usize,
    cells: Vec<[i32; 2]>,
    from: [i32; 2],
    to: [i32; 2],
}

fn overlap(a: &Part, b: &Part) -> bool {
    (0..2).all(|n| a.from[n] < b.to[n] && b.from[n] < a.to[n])
}

impl Part {
    fn go(&mut self, by: Move) {
        for n in 0..2 {
            self.from[n] += by[n];
            self.to[n] += by[n];
            self.cells.iter_mut().for_each(|c| c[n] += by[n]);
        }
    }
}

/// Moves displays that overlap apart, inside what the screen shows, the smaller one first.
fn separate(parts: &mut [Part], seen: [[i32; 2]; 2], moves: &mut [Move]) {
    for _ in 0..parts.len().min(4) {
        let mut any = false;
        for a in 0..parts.len() {
            for b in a + 1..parts.len() {
                if !overlap(&parts[a], &parts[b]) {
                    continue;
                }
                let Some((by_a, by_b)) = apart(parts, a, b, seen) else { continue };
                for (n, by) in [(a, by_a), (b, by_b)] {
                    parts[n].go(by);
                    let own = &mut moves[parts[n].group];
                    *own = [own[0] + by[0], own[1] + by[1]];
                }
                any = true;
            }
        }
        if !any {
            break;
        }
    }
}

/// How far two displays have to move to be apart: the way that brings the fewest others into the way, then the shortest.
fn apart(parts: &[Part], a: usize, b: usize, seen: [[i32; 2]; 2]) -> Option<(Move, Move)> {
    let (pa, pb) = (&parts[a], &parts[b]);
    // For each axis: how far b has to go forwards, and backwards.
    let mut need = [[0; 2]; 2];
    let mut hit = false;
    for ca in &pa.cells {
        for cb in &pb.cells {
            let same = [0, 1].map(|n| ca[n] < cb[n] + 8 && cb[n] < ca[n] + 8);
            hit |= same[0] && same[1];
            for n in 0..2 {
                if same[1 - n] {
                    need[n] = [need[n][0].max(ca[n] + 8 - cb[n]), need[n][1].max(cb[n] + 8 - ca[n])];
                }
            }
        }
    }
    let smaller = pa.cells.len() < pb.cells.len();
    let mut best: Option<((usize, i32), (Move, Move))> = None;
    for (n, back) in [(0, 0), (0, 1), (1, 0), (1, 1)] {
        let need = need[n][back];
        let before = |p: &Part| (p.from[n] - seen[0][n]).max(0);
        let after = |p: &Part| (seen[1][n] - p.to[n]).max(0);
        let (room_a, room_b, sign) = if back == 0 { (before(pa), after(pb), 1) } else { (after(pa), before(pb), -1) };
        if !hit || need <= 0 || need > room_a + room_b {
            continue;
        }
        let step = if smaller { need.min(room_a) } else { (need - room_b).max(0) };
        let along = |by: i32| if n == 0 { [by, 0] } else { [0, by] };
        let (by_a, by_b) = (along(-sign * step), along(sign * (need - step)));
        let hits = |p: &Part, by: Move| {
            let others = parts.iter().enumerate().filter(|(c, _)| *c != a && *c != b);
            others.filter(|(_, c)| (0..2).all(|n| p.from[n] + by[n] < c.to[n] && c.from[n] < p.to[n] + by[n])).count()
        };
        let cost = (hits(pa, by_a) + hits(pb, by_b), need);
        if best.is_none_or(|(least, _)| cost < least) {
            best = Some((cost, (by_a, by_b)));
        }
    }
    best.map(|(_, by)| by)
}

/// The displays' pixels as the console would have shown them, and each line's palette.
pub struct Held {
    pub dots: Vec<u8>,
    pub palettes: [u8; HEIGHT as usize],
}

impl Default for Held {
    fn default() -> Self {
        Held { dots: vec![CLEAR; (WIDTH * HEIGHT) as usize], palettes: [0; HEIGHT as usize] }
    }
}

/// The picture the displays are drawn into.
pub struct Out<'a> {
    pub dots: &'a mut [u8],
    pub rows: &'a [u8],
    pub palettes: &'a mut [Palette],
}
