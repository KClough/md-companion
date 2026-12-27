// SPDX-License-Identifier: GPL-3.0-only
//! The mission map, one square a block: the ground and buildings, with what stands and moves there drawn over them.

use crate::panels::{Map, Structure};
use mdpages::map::{At, Point};
use mdpages::ui::{Colour, Land, Pen};

pub const LEGEND: &str = "Orange targets (number: objective; bright: now), white buildings, tan gate and lone trees, red enemies, cyan pick-ups, yellow arrow you, grey X wrecks, dark X structures down";
/// Pixels of the map's picture along a block's side.
pub const BLOCK: usize = 8;
const GROUND: [Colour; 4] = [[0x0b, 0x0d, 0x12, 255], [0x3f, 0x6b, 0x34, 255], [0x8a, 0x7a, 0x52, 255], [0x9a, 0xa0, 0xa8, 255]];
const BUILDING: Colour = [0xee, 0xf1, 0xf6, 255];
const TARGET: Colour = [0xff, 0x9f, 0x1a, 255];
const OTHER: Colour = [0xc9, 0xa6, 0x6b, 255];
const TARGET_LATER: Colour = [0xa8, 0x6a, 0x2a, 255];
const FALLEN: Colour = [0x3a, 0x3d, 0x44, 255];
const DARK: Colour = [0x0b, 0x0d, 0x12, 255];
const WRECK: Colour = [0xc8, 0xcc, 0xd4, 255];
const ENEMY: Colour = [0xff, 0x3b, 0x30, 255];
const PICKUP: Colour = [0x3f, 0xe0, 0xff, 255];
const MECH: Colour = [0xff, 0xd4, 0x00, 255];
const WHITE: Colour = [255; 4];

/// A picture of the squares, each digit in its colour.
pub fn picture(v: &Map, colours: [Colour; 4]) -> Option<Land> {
    let grid = v.squares.bytes().map(|b| u16::from(b - b'0')).collect();
    let tiles = colours.iter().flat_map(|&c| [c; BLOCK * BLOCK]).collect();
    Land::new(v.width as usize, grid, tiles)
}

pub fn land(v: &Map) -> Option<Land> {
    picture(v, GROUND)
}

/// The line under the tabs: the enemies placed and destroyed, and the structures.
pub fn count(v: &Map) -> String {
    let live = v.marks.iter().filter(|m| m.kind == "enemy").count();
    let gone = v.marks.iter().filter(|m| m.kind == "wreck").count();
    let mut line = format!("{live} enem{} placed", if live == 1 { "y" } else { "ies" });
    if gone > 0 {
        line += &format!(", {gone} destroyed");
    }
    let of = |kind| v.structures.iter().filter(|s| s.kind == kind).count();
    let (buildings, targets) = (of("building"), of("target"));
    if buildings == 0 && targets == 0 && v.down == 0 {
        return line;
    }
    let s = |n| if n == 1 { "" } else { "s" };
    line += &format!("; {buildings} building{}", s(buildings));
    if targets > 0 {
        line += &format!(" and {targets} target{}", s(targets));
    }
    line += " standing";
    if v.down > 0 {
        line += &format!(", {} down", v.down);
    }
    line
}

/// Where a place in blocks falls in the map's picture.
pub fn place(x: f64, y: f64) -> Point {
    [x as f32 * BLOCK as f32, y as f32 * BLOCK as f32]
}

/// The mech's arrow, its point the way it faces (0 up, clockwise in eighths): the four corners.
pub fn arrow([x, y]: Point, size: f32, facing: i32) -> [Point; 4] {
    let (sin, cos) = (facing as f32 * std::f32::consts::FRAC_PI_4).sin_cos();
    [[0.0, -1.0], [0.75, 0.8], [0.0, 0.4], [-0.75, 0.8]]
        .map(|[dx, dy]| [x + (dx * cos - dy * sin) * size, y + (dx * sin + dy * cos) * size])
}

/// The corners joined up.
pub fn outline(pen: &mut Pen, corners: &[Point], thick: f32, colour: Colour) {
    for (i, &from) in corners.iter().enumerate() {
        pen.line(from, corners[(i + 1) % corners.len()], thick, colour);
    }
}

fn cross(pen: &mut Pen, [x, y]: Point, half: f32, thick: f32, colour: Colour) {
    pen.line([x - half, y - half], [x + half, y + half], thick, colour);
    pen.line([x + half, y - half], [x - half, y + half], thick, colour);
}

fn structure(pen: &mut Pen, at: &At, s: &Structure, r: f32) {
    let (half, colour) = match s.kind {
        "target" => (r * 0.9, if s.objective.is_some() && s.now != Some(true) { TARGET_LATER } else { TARGET }),
        "building" => (r * 0.65, BUILDING),
        _ => (r * 0.35, OTHER),
    };
    let [x, y] = at.to(place(s.x, s.y));
    let edge = (r / 4.0).round().max(1.0);
    pen.fill(x - half, y - half, half * 2.0, half * 2.0, colour);
    pen.edge(x - half, y - half, half * 2.0, half * 2.0, edge, DARK);
    if let Some(objective) = s.objective.filter(|_| half >= 5.0) {
        let (words, size) = (objective.to_string(), half * 1.5);
        let wide = pen.width_of(&words, size);
        pen.text(&words, x - wide / 2.0, y + size * 0.36, size, DARK);
    }
}

/// What lies over the map. `least` is the smallest half-width of a mark, in dots of the screen.
pub fn marks(pen: &mut Pen, at: &At, v: &Map, least: f32) {
    let cell = BLOCK as f32 * at.scale[0];
    let r = least.max(cell * 1.1);
    let edge = (r / 4.0).round().max(1.0);
    for f in &v.fallen {
        cross(pen, at.to(place(f.x, f.y)), r * 0.45, edge * 1.5, FALLEN);
    }
    for s in &v.structures {
        structure(pen, at, s, r);
    }
    for m in &v.marks {
        let [x, y] = at.to(place(m.x, m.y));
        match m.kind {
            "pickup" => {
                pen.circle(x, y, r * 0.5 + edge / 2.0, 0.0, DARK);
                pen.circle(x, y, r * 0.5 - edge / 2.0, 0.0, PICKUP);
            }
            "wreck" => {
                cross(pen, [x, y], r * 0.7, edge * 3.0, DARK);
                cross(pen, [x, y], r * 0.7, edge * 1.5, WRECK);
            }
            _ => {
                let diamond = [[x, y - r], [x + r, y], [x, y + r], [x - r, y]];
                pen.polygon(&diamond, ENEMY);
                outline(pen, &diamond, edge, DARK);
            }
        }
    }
    let Some(seen) = v.at else { return };
    // The console's picture, 10 blocks by 7, round the mech.
    let [x, y] = place(f64::from(seen.x) - 5.0, f64::from(seen.y) - 3.5);
    at.frame(pen, [x, y, 10.0 * BLOCK as f32, 7.0 * BLOCK as f32], (cell / 4.0).round().max(1.0), WHITE);
    let shape = arrow(at.to(place(f64::from(seen.x) + 0.5, f64::from(seen.y) + 0.5)), r * 1.5, v.facing);
    pen.polygon(&shape, MECH);
    outline(pen, &shape, edge, DARK);
}
