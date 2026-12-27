// SPDX-License-Identifier: GPL-3.0-only
//! What waits in the area, for the picture beside the console's.
//!
//! The game fills its list of objects from a grid of placements, one column or row of 128 pixels at a time (the pass at
//! $19B78, after the sprites of the frame are built), so a wide picture reaches placements it has not made yet. For each of
//! those a copy of work RAM gets that one object, made as the pass makes it, and the game's own object loop and sprite
//! builder ($95D4) run on it. The copy of the cartridge differs in two ways: its builder drops no sprite, and its loop
//! leaves out Donald and the screen's own object.
//!
//! Such a thing is drawn only when two things are certain. The game will make it wholly outside the console's picture: a
//! placement can be listed in another square than the one it lies in, so that it comes from behind Donald or out of the air
//! once he has passed. And it is at rest: its picture stays the same from the second frame on, or drifts by a pixel at a
//! time as a slow walker's does. What flies, rolls, swings or rises stays out until the game has made it. The picture drawn
//! is the one at rest, because an object's very first is often half built.

use crate::wideview::{CAMERA_X, CAMERA_Y, SHAKE_X, SHAKE_Y};
use shared::twin::Twin;
use shared::Bytes;
use std::collections::HashMap;
use widescreen::Sprite;

pub const SPAWN: u32 = 0x1_9b78;
/// The object loop followed by the sprite builder, and the builder alone, with its start for one object (A0 the record).
const LOOP: u32 = 0x95d4;
pub const BUILD: u32 = 0x99a0;
const BUILD_ONE: u32 = 0x9a26;
/// The code that stands there.
const KNOWN: [(i32, i32); 3] = [(SPAWN as i32, 0x7800), (0x1_9ca0, 0x08ea), (BUILD as i32, 0x45f8)];
const CHANGES: [(usize, &[u8]); 4] = [
    // The object at $A300, the screen's own, is not run, nor is Donald.
    (0x95ea, &[0x4e, 0x71]),
    (0x960a, &[0x60]),
    // No sprite is dropped for its y or its x: `moveq #0,d5` and `rts`.
    (0x9bb8, &[0x7a, 0x00, 0x4e, 0x75]),
    (0x9bce, &[0x7a, 0x00, 0x4e, 0x75]),
];

/// 64 bytes each; Donald's is the last.
const RECORDS: i32 = 0x9000;
const DONALD: i32 = 0xa2c0;
const RECORDS_END: i32 = 0xa340;
/// The sprite list and how many are in it. The first four hide the lines of the status bar.
const LIST: i32 = 0xf300;
const COUNT: i32 = 0xee40;
const MASKS: i32 = 4;
/// For the stack of the copies: the game's own reaches down to $FEE8 in play.
const STACK: i32 = 0xfee0;
/// More instructions than any first frame takes (about 2,000), and than a full list takes to build.
const LOOP_STEPS: usize = 20000;
const BUILD_STEPS: usize = 90000;
/// Frames a thing must be at rest to be drawn, and how many of them are run in one frame of play.
const STILL: i32 = 24;
const A_TIME: i32 = 8;
/// The furthest that a slow walker's sprites drift in those frames.
const DRIFT: i32 = 10;
/// Pictures are made ready from so far outside the picture, beyond an object's own reach.
const LEAD: i32 = 192;
/// An object's sprites reach up to this far from its place.
const REACH: i32 = 64;
/// The furthest the camera moves in one frame, rounded up.
const STEP: i32 = 16;

/// What stands in the area now: the areas of one place have other placements at the same addresses.
const PLACE: i32 = 0x8f34;
const GRID_COLUMNS: i32 = 0x8002;
const GRID_ROWS: i32 = 0x8003;
const GRID: i32 = 0x8004;
const GRID_END: i32 = 0x8500;
/// The camera with which the pass ran last.
const PASSED_X: i32 = 0x852c;
const PASSED_Y: i32 = 0x8528;
const DIFFICULTY: i32 = 0xff0d;

/// The sprites of one object.
#[derive(Clone)]
struct Group {
    record: i32,
    sprites: Vec<Sprite>,
}

/// Whether two sprites are the same, no further than `most` from each other.
fn near(a: &Sprite, b: &Sprite, most: i32) -> bool {
    (a.x - b.x).abs() <= most && (a.y - b.y).abs() <= most && a.size == b.size && a.attr == b.attr
}

fn alike(a: &[Group], b: &[Group], most: i32) -> bool {
    let same = |a: &Group, b: &Group| {
        a.record == b.record && a.sprites.len() == b.sprites.len() && a.sprites.iter().zip(&b.sprites).all(|(a, b)| near(a, b, most))
    };
    a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(a, b))
}

/// Left, top, right, bottom.
type Box4 = [i32; 4];

fn meet(a: &Box4, b: &Box4) -> bool {
    a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
}

/// The picture of a placement at rest.
#[derive(Clone)]
struct Shape {
    /// What it was made from: the object's kind, the area, and its place there.
    from: (i32, u32, i32, i32),
    /// Frames run so far. The picture is known when they reach `STILL`.
    frames: i32,
    /// False when the thing was not at rest, or its picture could not be made. It is never drawn then.
    still: bool,
    /// In the list of things the game draws before all others (bit 7 of the record's $0C).
    front: bool,
    outline: Box4,
    /// Placed in the area. The second is true for a part that comes a frame after the object.
    sprites: Vec<(Sprite, bool)>,
}

/// A picture being made.
struct Job {
    p: i32,
    first: Vec<Group>,
    camera: (i32, i32),
    /// The sprites of the second frame, and of the last one run.
    rest: Vec<Group>,
    last: Vec<Group>,
}

struct Shapes {
    twin: Twin,
    shapes: HashMap<i32, Shape>,
    job: Option<Job>,
    /// The job's work RAM between its frames.
    work: Box<[u8; 0x10000]>,
}

fn put(ram: &mut [u8], at: i32, word: i32) {
    ram[at as usize..][..2].copy_from_slice(&(word as u16).to_be_bytes());
}

impl Shapes {
    fn new(rom: &[u8]) -> Option<Shapes> {
        if KNOWN.iter().any(|&(at, word)| rom.u16(at) != word) {
            return None;
        }
        let mut rom = rom.to_vec();
        for (at, bytes) in CHANGES {
            rom[at..at + bytes.len()].copy_from_slice(bytes);
        }
        Some(Shapes { twin: Twin::new(rom), shapes: HashMap::new(), job: None, work: Box::new([0; 0x10000]) })
    }

    /// Runs the routine at `pc` to its return at address 0: its sprites by object, or None when it did not finish.
    fn call(&mut self, pc: u32, steps: usize) -> Option<Vec<Group>> {
        self.twin.ram_mut()[STACK as usize..][..4].fill(0);
        let mut r = self.twin.cpu.r;
        r[15] = 0xffff_0000 | STACK as u32;
        self.twin.start(pc, r);
        let mut groups: Vec<Group> = Vec::new();
        let mut first = MASKS;
        let mut close = |groups: &mut Vec<Group>, ram: &[u8]| {
            let Some(last) = groups.last_mut() else { return };
            for at in (first..ram.u8(COUNT)).map(|n| LIST + n * 8) {
                let (x, y) = (ram.s16(at + 6) - 128, ram.u16(at) - 128);
                last.sprites.push(Sprite { x, y, size: ram.u8(at + 2) & 15, attr: ram.u16(at + 4), bank: false });
            }
            first = first.max(ram.u8(COUNT));
        };
        let done = self.twin.run(0, steps, |cpu, ram| {
            if cpu.pc == BUILD_ONE {
                close(&mut groups, &ram[..]);
                groups.push(Group { record: cpu.r[8] as i32 & 0xffff, sprites: Vec::new() });
            }
        });
        close(&mut groups, &self.twin.ram()[..]);
        done.then_some(groups)
    }

    /// An area was loaded, and a door in it may have changed since.
    fn forget(&mut self) {
        self.shapes.clear();
        self.job = None;
    }

    /// Makes the placement at `p` alone and runs its first frame.
    fn begin(&mut self, live: &[u8], p: i32, column: i32, y: i32) -> Option<Job> {
        let ram = &mut self.twin.ram_mut()[..];
        ram.copy_from_slice(live);
        ram[RECORDS as usize..DONALD as usize].fill(0);
        ram[SHAKE_X as usize..][..4].fill(0);
        let (from, record) = (p as usize, RECORDS as usize);
        ram[from + 3] |= 1;
        ram[record + 1] = ram[from + 1];
        ram[record + 0x36] = ram[from + 2];
        put(ram, RECORDS + 0x2e, p + 3);
        ram.copy_within(from + 5..from + 7, record + 0x14);
        ram.copy_within(from + 7..from + 9, record + 0x10);
        // The camera as the pass would find it: an object further out is taken away at once ($9A9A).
        let across = (column - 3).max(0) * 128;
        let camera = ram.u16(CAMERA_Y);
        let down = if (camera - 64..=camera + 383).contains(&y) { camera } else { (y - 128).max(0) };
        put(ram, CAMERA_X, across);
        put(ram, CAMERA_Y, down);
        let first = self.call(LOOP, LOOP_STEPS);
        self.work.copy_from_slice(self.twin.ram());
        Some(Job { p, first: first?, camera: (across, down), rest: Vec::new(), last: Vec::new() })
    }

    /// Runs the job's next frames. Its shape is done when it was at rest for all of them, or was not.
    fn go(&mut self, frames: i32) {
        let Some(mut job) = self.job.take() else { return };
        let p = job.p;
        let Some(mut shape) = self.shapes.remove(&p) else { return };
        let mut done = None;
        self.twin.ram_mut().copy_from_slice(&self.work[..]);
        for _ in 0..frames {
            if shape.frames >= STILL {
                break;
            }
            let groups = self.call(LOOP, LOOP_STEPS).filter(|g| shape.frames == 1 || alike(g, &job.last, 1) && alike(g, &job.rest, DRIFT));
            let Some(groups) = groups else {
                done = Some(false);
                break;
            };
            job.last = groups;
            shape.frames += 1;
            if shape.frames == 2 {
                job.rest.clone_from(&job.last);
                if !self.picture(&job, &mut shape) {
                    done = Some(false);
                    break;
                }
            }
        }
        if shape.frames >= STILL {
            done = Some(true);
        }
        match done {
            Some(still) => (shape.still, shape.frames) = (still, STILL),
            None => {
                self.work.copy_from_slice(self.twin.ram());
                self.job = Some(job);
            }
        }
        self.shapes.insert(p, shape);
    }

    /// The shape's sprites from the second frame. False when there are none, or they are placed on the screen and not in
    /// the area.
    fn picture(&self, job: &Job, shape: &mut Shape) -> bool {
        for group in &job.rest {
            let flags = self.twin.ram()[..].u8(group.record + 0x0c);
            if flags & 8 != 0 {
                return false;
            }
            shape.front |= flags & 0x80 != 0;
            let before: Vec<Group> = job.first.iter().filter(|g| g.record == group.record).cloned().collect();
            // A walker is drawn where it starts from.
            let from = if alike(&before, std::slice::from_ref(group), 1) { &before[0] } else { group };
            for s in &from.sprites {
                // Parts that the object makes itself, or sets right, come a frame after it.
                let late = !before.iter().any(|g| g.sprites.contains(s));
                let s = Sprite { x: s.x + job.camera.0, y: s.y + job.camera.1, ..*s };
                let [left, top, right, bottom] = shape.outline;
                shape.outline = [left.min(s.x), top.min(s.y), right.max(s.x + s.width()), bottom.max(s.y + s.height())];
                shape.sprites.push((s, late));
            }
        }
        !shape.sprites.is_empty()
    }

    /// The picture of the placement at `p`, or None while it is not known. With `now` it is made at once, otherwise a few
    /// frames at a time, one placement after the other (`step`).
    fn shape(&mut self, live: &[u8], p: i32, column: i32, now: bool) -> Option<&Shape> {
        let from = (live.u16(p + 1), live.u32(PLACE), live.u16(p + 7), live.u16(p + 5));
        let known = self.shapes.get(&p).filter(|s| s.from == from).map(|s| s.frames);
        if known != Some(STILL) {
            let its = known.is_some() && self.job.as_ref().is_some_and(|job| job.p == p);
            if !its || known == Some(0) {
                if self.job.is_some() && !now {
                    return None;
                }
                if let Some(other) = self.job.take() {
                    // It starts again later.
                    self.shapes.remove(&other.p);
                }
                self.job = self.begin(live, p, column, from.3);
                let done = self.job.is_none();
                let shape = Shape {
                    from,
                    frames: if done { STILL } else { 1 },
                    still: false,
                    front: false,
                    outline: [0xffff, 0xffff, -1, -1],
                    sprites: Vec::new(),
                };
                self.shapes.insert(p, shape);
            }
            if now {
                self.go(STILL);
            }
        }
        self.shapes.get(&p).filter(|s| s.frames >= STILL)
    }

    /// The sprites that the builder dropped in the frame `live` was left at, from its own list of objects. None at all when
    /// the ones it kept do not come out as the game's own count of them.
    fn dropped(&mut self, live: &[u8], out: &mut Vec<Sprite>, most: usize) {
        let ram = &mut self.twin.ram_mut()[..];
        ram.copy_from_slice(live);
        // The pictures as they were drawn: the builder must not step them on again.
        for at in (RECORDS..RECORDS_END).step_by(64) {
            ram[at as usize + 0x0d] |= 2;
        }
        let all = self.call(BUILD, BUILD_STEPS).unwrap_or_default();
        let inside = |s: &Sprite| (-32..320).contains(&s.x) && (-32..224).contains(&s.y);
        let (kept, far): (Vec<Sprite>, Vec<Sprite>) = all.into_iter().flat_map(|g| g.sprites).partition(inside);
        if kept.len() as i32 + MASKS == live.u8(COUNT) {
            out.extend(far.into_iter().take(most));
        }
    }
}

/// A placement near the picture: its address, its square of the grid, and its place on the console's picture.
#[derive(Clone, Copy)]
struct Near {
    p: i32,
    column: i32,
    row: i32,
    x: i32,
    y: i32,
}

/// The size of the picture, counted evenly round the 320 by 224 on which the game places its sprites.
pub type Size = (i32, i32);

/// The corner of the console's picture in the area, a shake with it.
fn corner(ram: &[u8]) -> (i32, i32) {
    (ram.u16(CAMERA_X) - ram.s16(SHAKE_X), ram.u16(CAMERA_Y) - ram.s16(SHAKE_Y))
}

fn all_near(ram: &[u8], size: Size, lead: i32) -> Vec<Near> {
    let (columns, rows) = (ram.u8(GRID_COLUMNS), ram.u8(GRID_ROWS));
    let index = 0x8000 + ram.u16(0x8000);
    let mut all = Vec::new();
    if index < GRID + rows * columns || index >= GRID_END {
        return all;
    }
    let (left, top) = corner(ram);
    let out = |size: i32, own: i32| ((size - own + 1) >> 1) + REACH + lead;
    let (out_x, out_y) = (out(size.0, 320), out(size.1, 224));
    let squares = |from: i32, own: i32, out: i32, count: i32| ((from - out) >> 7).max(0)..=((from + own + out) >> 7).min(count - 1);
    for column in squares(left, 320, out_x, columns) {
        for row in squares(top, 224, out_y, rows) {
            let id = ram.u8(GRID + row * columns + column);
            let group = index + ram.u16(index + 2 * (id - 1));
            let end = group + 1 + (ram.u8(group) + 1) * 9;
            if id == 0 || end > GRID_END {
                continue;
            }
            for p in (group + 1..end).step_by(9) {
                let (x, y) = (ram.u16(p + 7) - left, ram.u16(p + 5) - top);
                if (1 - out_x..320 + out_x).contains(&x) && (1 - out_y..224 + out_y).contains(&y) {
                    all.push(Near { p, column, row, x, y });
                }
            }
        }
    }
    all
}

/// Whether the game will make this placement's object wholly outside the console's picture and within its own bounds
/// ($9A9A), by the camera's place when its square comes up. Moving right, column n is filled as the camera reaches 128 times
/// (n - 3); moving left, as it goes below 128 times (n + 1); up and down the same. `passed` is the square of the camera when
/// the pass ran last.
fn comes_from_outside(shape: &Shape, square: (i32, i32), passed: (i32, i32)) -> bool {
    let comes = |at: i32, passed: i32, place: i32, from: i32, to: i32, own: i32| {
        if at > passed + 3 {
            let camera = (at - 3) * 128;
            from - camera >= own + STEP && place - camera < 512
        } else if at < passed {
            let camera = (at + 1) * 128;
            to <= camera && place - camera >= -128
        } else {
            true
        }
    };
    let ([left, top, right, bottom], (_, _, x, y)) = (shape.outline, shape.from);
    comes(square.0, passed.0, x, left, right, 320) && comes(square.1, passed.1, y, top, bottom, 224)
}

/// What of the area is still to come.
#[derive(Default)]
pub struct Waiting {
    shapes: Option<Shapes>,
    /// Placements that are not drawn although they wait: beaten or walked off while they were in the picture. They stay out
    /// until their place has left it.
    pub hidden: Vec<i32>,
    /// Those drawn a frame ago.
    just_made: Vec<i32>,
}

impl Waiting {
    /// Whether the cartridge has the routines.
    pub fn power_on(&mut self, rom: &[u8]) -> bool {
        *self = Waiting { shapes: Shapes::new(rom), ..Waiting::default() };
        self.shapes.is_some()
    }

    /// Another moment, or another area.
    pub fn clear(&mut self) {
        self.hidden.clear();
        self.just_made.clear();
    }

    pub fn forget(&mut self) {
        self.clear();
        self.shapes.iter_mut().for_each(Shapes::forget);
    }

    /// For a moment whose past is not known: what waits behind Donald was met on his way here and is gone; what waits before
    /// him is still to come.
    pub fn hide_behind(&mut self, ram: &[u8], size: Size, faces_right: bool) {
        self.hidden.extend(all_near(ram, size, 0).iter().filter(|near| (near.x < 160) == faces_right).map(|near| near.p));
    }

    pub fn dropped(&mut self, ram: &[u8], out: &mut Vec<Sprite>, most: usize) {
        if let Some(shapes) = &mut self.shapes {
            shapes.dropped(ram, out, most);
        }
    }

    /// Adds the pictures of the placements still to come that reach into the picture; what the game draws in front of
    /// everything goes first. With `spread` they are made ready a little in each frame, from well outside the picture;
    /// without it at once.
    pub fn add(&mut self, ram: &[u8], size: Size, out: &mut Vec<Sprite>, most: usize, spread: bool) {
        let Some(shapes) = &mut self.shapes else { return };
        let (left, top) = corner(ram);
        let (beside, above) = ((size.0 - 319) >> 1, (size.1 - 223) >> 1);
        // In the four columns and rows that the pass has filled an empty place is an enemy beaten or an item taken.
        let passed = (ram.u16(PASSED_X) >> 7, ram.u16(PASSED_Y) >> 7);
        let mut still = Vec::new();
        let mut drawn: Vec<(i32, Shape, bool)> = Vec::new();
        // Outlines of what is left out although it may stand in front of something else.
        let mut missing: Vec<Box4> = Vec::new();
        if spread {
            shapes.go(A_TIME);
        }
        for Near { p, column, row, x, y } in all_near(ram, size, if spread { LEAD } else { 0 }) {
            let near = (x - 160).abs() < 160 + beside + REACH && (y - 112).abs() < 112 + above + REACH;
            let live = ram.u8(p + 3) & 1 != 0;
            let late = live && self.just_made.contains(&p);
            let kept = live || self.hidden.contains(&p);
            if kept && near {
                still.push(p);
            }
            let filled = (passed.0..passed.0 + 4).contains(&column) && (passed.1..passed.1 + 4).contains(&row);
            if (kept || filled) && !late {
                continue;
            }
            // $19C80: not in this difficulty, or an item of which none is left.
            let flags = ram.u8(p);
            if flags >> (ram.u8(DIFFICULTY) & 31) & 1 != 0 || flags & 0x20 != 0 && ram.u8(p + 4) == 0 {
                continue;
            }
            let shape = shapes.shape(ram, p, column, !spread);
            if !near {
                continue;
            }
            match shape {
                Some(s) if s.still && (late || comes_from_outside(s, (column, row), passed)) => drawn.push((p, s.clone(), late)),
                Some(s) if s.front => missing.push(s.outline),
                Some(_) => {}
                None => missing.push([x + left - 32, y + top - 48, x + left + 32, y + top + 16]),
            }
        }
        let own = out.len();
        for front in [true, false] {
            for (_, shape, late) in drawn.iter().filter(|(_, shape, _)| shape.front == front) {
                // What the game hides behind a thing that is left out is left out with it.
                if !front && !late && missing.iter().any(|m| meet(&shape.outline, m)) {
                    continue;
                }
                for (s, _) in shape.sprites.iter().filter(|(_, comes_late)| !late || *comes_late) {
                    let (x, y) = (s.x - left, s.y - top);
                    let seen = (1 - beside - 32..320 + beside).contains(&x) && (1 - above - 32..224 + above).contains(&y);
                    let inside = (0..=320 - 32).contains(&x) && (0..=224 - 32).contains(&y);
                    if seen && !inside && out.len() < most {
                        out.push(Sprite { x, y, ..*s });
                    }
                }
            }
            if front {
                // The game's own list has the things in front first, so this one has too.
                out.rotate_left(own);
            }
        }
        self.hidden = still;
        self.just_made = drawn.iter().filter(|(_, _, late)| !late).map(|(p, ..)| *p).collect();
    }
}
