// SPDX-License-Identifier: GPL-3.0-only
//! The live radar, in the manner of the game's own on its pause screen: a turning sweep over a dark green grid round the
//! mech, or the whole mission map in the same colours with every mark lit.

use super::map::{self, arrow, outline, place};
use crate::panels::{Map, Structure};
use mdpages::map::{At, Point};
use mdpages::ui::{Colour, Land, Pen};
use std::f32::consts::{FRAC_PI_2, FRAC_PI_3, TAU};

pub const LEGEND: &str = "Red enemies & turrets, cyan pick-ups, orange targets (dashed ring: now), blue arrow you";
/// The radar's reach, in map blocks.
const RANGE: f32 = 24.0;
/// Seconds of one clockwise turn of the sweep.
const TURN: f64 = 2.5;
const OUTSIDE: Colour = [0x04, 0x08, 0x05, 255];
const GROUND: Colour = [0x05, 0x10, 0x08, 255];
const WALL: Colour = [0x0e, 0x3d, 0x1a, 255];
const ENEMY: Colour = [0xff, 0x3b, 0x30, 255];
const AIRCRAFT: Colour = [0xff, 0x6e, 0x30, 255];
const PICKUP: Colour = [0x3f, 0xe0, 0xff, 255];
const RING: Colour = [0x26, 0xb8, 0x48, 255];
const BRIGHT: Colour = [0x48, 0xff, 0x68, 255];

/// The colour with this much of it, 0 to 1.
fn faint([r, g, b, _]: Colour, share: f32) -> Colour {
    [r, g, b, (share.clamp(0.0, 1.0) * 255.0) as u8]
}

/// The sweep's angle, clockwise from north, at `now` seconds.
pub fn sweep_at(now: f64) -> f32 {
    (now.rem_euclid(TURN) / TURN) as f32 * TAU
}

/// Brightest as the sweep crosses, fading over a third of a turn but always readable.
fn glow(angle: f32, sweep: f32) -> f32 {
    let lag = (sweep - angle).rem_euclid(TAU);
    let tail = TAU / 3.0;
    if lag >= tail {
        0.55
    } else {
        0.55 + 0.45 * (1.0 - lag / tail)
    }
}

pub fn land(v: &Map) -> Option<Land> {
    map::picture(v, [GROUND, GROUND, [0x08, 0x22, 0x10, 255], WALL])
}

/// A contact seen from the mech: blocks right and down, the angle from north, and whether the radar reaches it.
struct Seen {
    x: f32,
    y: f32,
    angle: f32,
    far: f32,
}

fn centre(v: &Map) -> Option<[f32; 2]> {
    let at = v.at.map(|a| [a.x as f32 + 0.5, a.y as f32 + 0.5]);
    v.mech.map(|m| [m.x as f32, m.y as f32]).or(at)
}

fn seen([cx, cy]: [f32; 2], x: f64, y: f64) -> Seen {
    let (x, y) = (x as f32 - cx, y as f32 - cy);
    Seen { x, y, angle: x.atan2(-y).rem_euclid(TAU), far: x.hypot(y) }
}

fn enemies(n: usize) -> String {
    format!("{n} enem{}", if n == 1 { "y" } else { "ies" })
}

/// Enemies, pick-ups and targets no farther than `range` blocks.
fn counted(v: &Map, range: f32) -> (usize, usize, usize) {
    let Some(from) = centre(v) else { return (0, 0, 0) };
    let near = |x, y| seen(from, x, y).far <= range;
    let marks = |pickup: bool| {
        v.marks.iter().filter(|m| m.kind != "wreck" && (m.kind == "pickup") == pickup && near(m.x, m.y)).count()
    };
    let targets = v.structures.iter().filter(|s| s.kind == "target" && near(s.x, s.y)).count();
    (marks(false), marks(true), targets)
}

fn words(first: String, pickups: usize, targets: usize) -> String {
    let s = |n| if n == 1 { "" } else { "s" };
    let mut line = first;
    if pickups > 0 {
        line += &format!(", {pickups} pick-up{}", s(pickups));
    }
    if targets > 0 {
        line += &format!(", {targets} target{}", s(targets));
    }
    line
}

pub fn count(v: &Map) -> String {
    let (hostile, pickups, targets) = counted(v, RANGE);
    words(format!("{} in range", enemies(hostile)), pickups, targets)
}

pub fn whole_count(v: &Map) -> String {
    let (hostile, pickups, targets) = counted(v, f32::INFINITY);
    words(enemies(hostile), pickups, targets)
}

fn diamond(pen: &mut Pen, [x, y]: Point, r: f32, colour: Colour, thick: f32) {
    let shape = [[x, y - r], [x + r, y], [x, y + r], [x - r, y]];
    pen.polygon(&shape, colour);
    outline(pen, &shape, thick, [0x18, 0x04, 0x04, 255]);
}

/// The corners of a target's bracket and the square in it.
fn bracket(pen: &mut Pen, [x, y]: Point, h: f32, thick: f32, edge: Colour, middle: Colour) {
    let c = h * 0.45;
    for (dx, dy) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
        let corner = [x + dx * h, y + dy * h];
        pen.line(corner, [corner[0] - dx * c, corner[1]], thick, edge);
        pen.line(corner, [corner[0], corner[1] - dy * c], thick, edge);
    }
    pen.fill(x - h * 0.35, y - h * 0.35, h * 0.7, h * 0.7, middle);
}

/// A dashed ring round the targets of the objective now, at these places.
fn ring(pen: &mut Pen, targets: &[Point], unit: f32, dpr: f32, within: impl Fn(Point) -> bool) {
    if targets.is_empty() {
        return;
    }
    let n = targets.len() as f32;
    let [x, y] = [0, 1].map(|i| targets.iter().map(|t| t[i]).sum::<f32>() / n);
    let spread = targets.iter().map(|t| (t[0] - x).hypot(t[1] - y)).fold(0.0, f32::max);
    let radius = (unit * 2.4).max(spread + unit * 1.8);
    let step = (3.0 * dpr).max(3.0) / radius;
    let mut angle = 0.0;
    while angle < TAU {
        let [from, to] = [angle, angle + step].map(|a| [x + a.cos() * radius, y + a.sin() * radius]);
        if within(from) && within(to) {
            pen.line(from, to, (1.5 * dpr).max(1.5), ENEMY);
        }
        angle += step * 2.0;
    }
}

fn mech(pen: &mut Pen, at: Point, unit: f32, facing: i32, dpr: f32) {
    let shape = arrow(at, unit * 1.5, facing);
    pen.polygon(&shape, [0x3b, 0x9e, 0xff, 255]);
    outline(pen, &shape, (1.2 * dpr).max(1.2), [0xd8, 0xec, 0xff, 255]);
}

/// The turning radar, as large as the drawing is high or wide.
pub fn turning(pen: &mut Pen, v: &Map, sweep: f32, dpr: f32) {
    let Some(from) = centre(v) else { return };
    let side = pen.width.min(pen.height);
    let (cx, cy) = (pen.width / 2.0, pen.height / 2.0);
    let radius = (side / 2.0 - (8.0 * dpr).max(side * 0.045)).max(16.0);
    let block = radius / RANGE;
    // A place this many blocks from the mech.
    let to = |x: f32, y: f32| [cx + x * block, cy + y * block];
    let towards = |angle: f32, r: f32| [cx + angle.sin() * r, cy - angle.cos() * r];
    let within = |[x, y]: Point| (x - cx).hypot(y - cy) <= radius;
    pen.fill(cx - side / 2.0, cy - side / 2.0, side, side, OUTSIDE);
    pen.circle(cx, cy, radius, 0.0, GROUND);

    for (i, _) in v.squares.bytes().enumerate().filter(|s| s.1 == b'3') {
        let (column, row) = ((i as i32 % v.width) as f32, (i as i32 / v.width) as f32);
        let [x, y] = to(column - from[0], row - from[1]);
        if within([x + block / 2.0, y + block / 2.0]) {
            pen.fill(x, y, block.ceil(), block.ceil(), [0x0d, 0x38, 0x18, 255]);
        }
    }
    // A grid every 4 blocks of the world, so that it moves as the mech walks.
    for (axis, at) in from.into_iter().enumerate() {
        let mut line = ((at - RANGE) / 4.0).ceil() * 4.0;
        while line <= at + RANGE {
            let off = (line - at) * block;
            let half = (radius * radius - off * off).max(0.0).sqrt();
            let ends = [-half, half].map(|along| if axis == 0 { [cx + off, cy + along] } else { [cx + along, cy + off] });
            pen.line(ends[0], ends[1], (dpr * 0.75).max(1.0), [18, 108, 36, 115]);
            line += 4.0;
        }
    }
    for share in [1.0 / 3.0, 2.0 / 3.0] {
        pen.circle(cx, cy, radius * share, dpr.max(1.0), [38, 168, 64, 102]);
    }
    pen.line([cx - radius, cy], [cx + radius, cy], dpr.max(1.0), [38, 168, 64, 64]);
    pen.line([cx, cy - radius], [cx, cy + radius], dpr.max(1.0), [38, 168, 64, 64]);

    for i in 0..12 {
        let part = FRAC_PI_3 / 12.0;
        let [a, b] = [i + 1, i].map(|n| towards(sweep - part * n as f32, radius));
        pen.polygon(&[[cx, cy], a, b], faint([48, 255, 88, 255], 0.24 * (1.0 - i as f32 / 12.0)));
    }
    pen.line([cx, cy], towards(sweep, radius), (1.5 * dpr).max(1.5), BRIGHT);

    let unit = (3.5 * dpr).max(radius * 0.032);
    let near: Vec<(&Structure, Seen)> = v.structures.iter().map(|s| (s, seen(from, s.x, s.y))).collect();
    for (_, s) in near.iter().filter(|(s, at)| s.kind == "building" && at.far <= RANGE) {
        let ([x, y], h) = (to(s.x, s.y), unit * 0.65);
        pen.edge(x - h, y - h, h * 2.0, h * 2.0, dpr.max(1.0), faint([44, 196, 76, 255], 0.45 * glow(s.angle, sweep)));
    }
    let targets = || near.iter().filter(|(s, at)| s.kind == "target" && at.far <= RANGE);
    let now: Vec<Point> = targets().filter(|(s, _)| s.now == Some(true)).map(|(_, at)| to(at.x, at.y)).collect();
    ring(pen, &now, unit, dpr, within);
    for (s, at) in targets() {
        let g = glow(at.angle, sweep);
        let (edge, middle) = if s.now == Some(true) {
            (faint([255, 168, 36, 255], g), faint([255, 159, 26, 255], 0.85 * g))
        } else {
            (faint([80, 220, 100, 255], 0.8 * g), faint([64, 210, 90, 255], 0.55 * g))
        };
        bracket(pen, to(at.x, at.y), unit * 0.95, (1.4 * dpr).max(1.5), edge, middle);
    }
    let contacts = || v.marks.iter().filter(|m| m.kind != "wreck").map(|m| (m.kind, seen(from, m.x, m.y))).filter(|c| c.1.far <= RANGE);
    for (_, at) in contacts().filter(|c| c.0 == "pickup") {
        let [x, y] = to(at.x, at.y);
        pen.circle(x, y, unit * 0.72 + dpr / 2.0, 0.0, [0x04, 0x14, 0x18, 255]);
        pen.circle(x, y, unit * 0.72 - dpr / 2.0, 0.0, faint(PICKUP, glow(at.angle, sweep)));
    }
    for (kind, at) in contacts().filter(|c| c.0 != "pickup") {
        let g = glow(at.angle, sweep);
        let [x, y] = to(at.x, at.y);
        let (r, colour) = if kind == "aircraft" { (unit * 1.1, AIRCRAFT) } else { (unit * 0.95, ENEMY) };
        if g > 0.75 {
            pen.circle(x, y, r * 1.6, 0.0, faint(ENEMY, (g - 0.75) * 1.4));
        }
        diamond(pen, [x, y], r, faint(colour, g), dpr.max(1.0));
    }
    mech(pen, [cx, cy], unit, v.facing, dpr);

    pen.circle(cx, cy, radius, (2.0 * dpr).max(2.0), RING);
    let tick = (4.0 * dpr).max(radius * 0.045);
    for i in 0..4 {
        let angle = i as f32 * FRAC_PI_2;
        pen.line(towards(angle, radius - tick * 0.5), towards(angle, radius + tick * 0.5), (1.5 * dpr).max(1.5), BRIGHT);
    }
    // The nearest target of the objective now that lies beyond the radar: an arrow on its rim.
    let beyond = near.iter().filter(|(s, at)| s.kind == "target" && s.now == Some(true) && at.far > RANGE);
    if let Some((_, at)) = beyond.min_by(|a, b| a.1.far.total_cmp(&b.1.far)) {
        let tip = towards(at.angle, radius + tick * 0.4);
        let [a, b] = [-0.08, 0.08].map(|off| towards(at.angle + off, radius - tick * 1.1));
        pen.polygon(&[tip, a, b], [0xff, 0x45, 0x3a, 255]);
        outline(pen, &[tip, a, b], dpr.max(1.0), [0x18, 0x04, 0x04, 255]);
    }
}

/// The marks over the whole map, all lit.
pub fn marks(pen: &mut Pen, at: &At, v: &Map, dpr: f32) {
    let cell = map::BLOCK as f32 * at.scale[0];
    let unit = (3.0 * dpr).max(cell * 0.95);
    let [left, top] = at.to([0.0, 0.0]);
    let [right, bottom] = at.to(place(f64::from(v.width), f64::from(v.height)));
    for line in (8..v.width).step_by(8) {
        let [x, _] = at.to(place(f64::from(line), 0.0));
        pen.line([x, top], [x, bottom], (dpr * 0.75).max(1.0), [18, 108, 36, 115]);
    }
    for line in (8..v.height).step_by(8) {
        let [_, y] = at.to(place(0.0, f64::from(line)));
        pen.line([left, y], [right, y], (dpr * 0.75).max(1.0), [18, 108, 36, 115]);
    }
    let spot = |x, y| at.to(place(x, y));
    for s in v.structures.iter().filter(|s| s.kind == "building") {
        let ([x, y], h) = (spot(s.x, s.y), unit * 0.6);
        pen.edge(x - h, y - h, h * 2.0, h * 2.0, dpr.max(1.0), [44, 196, 76, 140]);
    }
    let targets = || v.structures.iter().filter(|s| s.kind == "target");
    let now: Vec<Point> = targets().filter(|s| s.now == Some(true)).map(|s| spot(s.x, s.y)).collect();
    ring(pen, &now, unit, dpr, |_| true);
    for s in targets() {
        let (edge, middle) = if s.now == Some(true) {
            ([0xff, 0xa8, 0x24, 255], [0xff, 0x9f, 0x1a, 255])
        } else {
            ([0x50, 0xdc, 0x64, 255], [64, 210, 90, 179])
        };
        bracket(pen, spot(s.x, s.y), unit * 0.9, (1.3 * dpr).max(1.5), edge, middle);
    }
    for m in v.marks.iter().filter(|m| m.kind == "pickup") {
        let [x, y] = spot(m.x, m.y);
        pen.circle(x, y, unit * 0.72, 0.0, PICKUP);
    }
    for m in v.marks.iter().filter(|m| m.kind != "pickup" && m.kind != "wreck") {
        let (r, colour) = if m.kind == "aircraft" { (unit * 1.1, AIRCRAFT) } else { (unit * 0.95, ENEMY) };
        diamond(pen, spot(m.x, m.y), r, colour, dpr.max(1.0));
    }
    if let Some([x, y]) = centre(v) {
        let here = spot(f64::from(x), f64::from(y));
        pen.circle(here[0], here[1], unit * 2.2, dpr.max(1.0), faint(BRIGHT, 0.55));
        mech(pen, here, unit, v.facing, dpr);
    }
    outline(pen, &[[left, top], [right, top], [right, bottom], [left, bottom]], (2.0 * dpr).max(2.0), RING);
}
