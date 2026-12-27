// SPDX-License-Identifier: GPL-3.0-only
//! How the ship is steered: headings of sixteen steps, 0 north and 4 east, and ways round the planets of a system. Places are
//! in the units of the system's own table, x to the east and y to the north.

use crate::orders::{Sphere, DOWN, LEFT, RIGHT, UP};
use std::f64::consts::PI;

/// A planet's or the star's pull reaches this far. Clear means this far from every one.
pub const WELL: i32 = 8;
pub const CLEAR: i32 = 9;
/// A course passes a body at this distance at least; a way round one aims this far out from it.
const AVOID: f64 = 12.0;
const ROUND: f64 = 16.0;

/// East of each heading, times 64, by the game's tables of thrust ($00BC8A, / 16) and speed ($007FE6). South is the east four
/// steps on, negated.
const EAST: [i32; 16] = [0, 24, 45, 59, 64, 59, 45, 24, 0, -24, -45, -59, -64, -59, -45, -24];
/// What the game adds to the velocity in a frame of thrust on each heading, east and north ($00BC8A and $00BCAA, both / 16).
const THRUST: [[f64; 2]; 16] = [
    [0.0, 4.0],
    [1.0, 4.0],
    [2.0, 3.0],
    [3.0, 2.0],
    [4.0, 0.0],
    [3.0, -1.0],
    [2.0, -2.0],
    [1.0, -3.0],
    [0.0, -4.0],
    [-2.0, -3.0],
    [-3.0, -2.0],
    [-4.0, -1.0],
    [-4.0, 0.0],
    [-4.0, 2.0],
    [-3.0, 3.0],
    [-2.0, 4.0],
];

/// The shorter way round a list whose ends are joined: the button to press, 0 when there.
pub fn step_toward(row: i32, want: i32, rows: i32) -> u32 {
    let down = (want - row).rem_euclid(rows);
    match down {
        0 => 0,
        _ if down <= rows - down => DOWN,
        _ => UP,
    }
}

/// In hyperspace, whether a frame of thrust on this heading adds its whole push to some axis ($00BBBE) without the speed's
/// limit taking it back ($008026). `cap` is the word at $FF85C8.
pub fn room_to_push(heading: i32, east: i32, south: i32, cap: i32) -> bool {
    let room = |v: i32, share: i32| {
        let (push, limit) = (share >> 4, (share * cap) >> 6);
        push > 0 && v + push <= limit || push < 0 && v + push >= limit
    };
    room(east, EAST[heading as usize & 15]) || room(south, -EAST[(heading + 4) as usize & 15])
}

/// The heading nearest to a course.
pub fn direction_to(east: f64, north: f64) -> i32 {
    ((east.atan2(north) / (PI / 8.0) + 0.5).floor() as i32).rem_euclid(16)
}

/// How far a course is off a heading, in steps (0 to 8).
pub fn off_course(east: f64, north: f64, direction: i32) -> f64 {
    let exact = (east.atan2(north) / (PI / 8.0) + 16.0) % 16.0;
    let d = (exact - direction as f64).abs();
    d.min(16.0 - d)
}

/// The button that turns the ship toward a heading, 0 when it has it. `heading` is the game's own, eight to a step.
pub fn turn_toward(heading: i32, direction: i32) -> u32 {
    if heading >> 3 == direction {
        0
    } else if (direction * 8 + 4 - heading + 128) % 128 <= 64 {
        RIGHT
    } else {
        LEFT
    }
}

fn apart(s: &Sphere, at: [i32; 2]) -> i32 {
    (s.x - at[0]).pow(2) + (s.y - at[1]).pow(2)
}

/// The body whose pull is nearest, with the square of its distance. `skip` is not counted.
pub fn pull_of(all: &[Sphere], at: [i32; 2], skip: i32) -> Option<(i32, i32)> {
    let near = all.iter().filter(|s| s.index != skip).map(|s| (s.index, apart(s, at)));
    near.filter(|p| p.1 < CLEAR * CLEAR).min_by_key(|p| p.1)
}

pub fn nearest(all: &[Sphere], at: [i32; 2]) -> i32 {
    all.iter().min_by_key(|s| apart(s, at)).map_or(-1, |s| s.index)
}

/// The heading to leave a pull by: near the way wanted, with strong thrust (the south-east ones are weakest), and not into
/// another body's pull. `from` is the one being left, -1 when not known.
pub fn escape(all: &[Sphere], at: [i32; 2], want: [f64; 2], dest: i32, from: i32) -> i32 {
    let leaving = all.iter().find(|s| s.index == from && from >= 0);
    let (mut best, mut score) = (0, f64::NEG_INFINITY);
    for (band, [tx, ty]) in THRUST.iter().enumerate() {
        let (ux, uy) = (band as f64 * PI / 8.0).sin_cos();
        let mut s = ux * want[0] + uy * want[1] + 0.3 * (tx.hypot(*ty) - 3.6);
        if let Some(l) = leaving {
            let (ax, ay) = ((at[0] - l.x) as f64, (at[1] - l.y) as f64);
            let far = ax.hypot(ay);
            s += 1.5 * (ux * ax + uy * ay) / if far == 0.0 { 1.0 } else { far };
        }
        for b in all.iter().filter(|b| b.index != dest && b.index != from) {
            let (bx, by) = ((b.x - at[0]) as f64, (b.y - at[1]) as f64);
            // Whether the ship passes within its pull along the first 30 units.
            let along = bx * ux + by * uy;
            if bx.hypot(by) >= WELL as f64 && along > 0.0 && along < 30.0 && (bx * uy - by * ux).abs() < AVOID {
                s -= 3.0;
            }
        }
        if s > score {
            (best, score) = (band as i32, s);
        }
    }
    best
}

/// Where to steer for on the way from `at` to `to`: `to` itself when the line is clear, else a point beside the first body in
/// the way, on the side the line leans to already unless that is nearer another body.
pub fn round(at: [f64; 2], to: [f64; 2], all: &[Sphere]) -> [f64; 2] {
    let (dx, dy) = (to[0] - at[0], to[1] - at[1]);
    let long = dx.hypot(dy);
    if long < 1.0 {
        return to;
    }
    let (ux, uy) = (dx / long, dy / long);
    let place = |b: &Sphere| [b.x as f64, b.y as f64];
    let mut first: Option<([f64; 2], f64)> = None;
    let mut nearest = f64::INFINITY;
    for b in all.iter().map(place) {
        let (bx, by) = (b[0] - at[0], b[1] - at[1]);
        let (along, across) = (bx * ux + by * uy, by * ux - bx * uy);
        let beside = (to[0] - b[0]).hypot(to[1] - b[1]) < AVOID;
        if along > 0.0 && along <= long + AVOID && across.abs() < AVOID && !beside && along < nearest {
            nearest = along;
            first = Some((b, if across > 0.0 { -1.0 } else { 1.0 }));
        }
    }
    let Some((b, side)) = first else { return to };
    let out = |side: f64| [b[0] - side * uy * ROUND, b[1] + side * ux * ROUND];
    let room = |p: [f64; 2]| all.iter().map(place).filter(|o| *o != b).map(|o| (o[0] - p[0]).hypot(o[1] - p[1])).fold(f64::INFINITY, f64::min);
    let (near, far) = (out(side), out(-side));
    if room(near) < WELL as f64 && room(far) > room(near) { far } else { near }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_and_headings_go_the_shorter_way() {
        assert_eq!([step_toward(0, 4, 5), step_toward(0, 2, 5), step_toward(1, 1, 5)], [UP, DOWN, 0]);
        assert_eq!([direction_to(0.0, 1.0), direction_to(1.0, 0.0), direction_to(-1.0, 0.0)], [0, 4, 12]);
        assert_eq!([turn_toward(0, 4), turn_toward(0, 12), turn_toward(4, 0)], [RIGHT, LEFT, 0]);
    }

    #[test]
    fn a_course_keeps_clear_of_a_planet_in_the_way() {
        let planet = Sphere { index: 1, x: 50, y: 0 };
        let way = round([0.0, 0.0], [100.0, 0.0], &[planet]);
        assert_eq!(way, [50.0, 16.0]);
        assert_eq!(round([0.0, 0.0], [100.0, 60.0], &[planet]), [100.0, 60.0]);
    }
}
