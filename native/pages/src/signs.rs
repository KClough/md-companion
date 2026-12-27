// SPDX-License-Identifier: GPL-3.0-only
//! Signs for maps and pages: the player's arrow, a star and a tick.

use crate::map::Point;
use mdui::{Colour, Pen};

/// The player on a map: a black arrow with a light edge, seen on dark sea and light land alike. Its middle is at the
/// point; `angle` is in degrees, 0 to the right and 90 down, `length` in pixels.
pub fn arrow(pen: &mut Pen, [x, y]: Point, angle: f32, length: f32) {
    let (sin, cos) = angle.to_radians().sin_cos();
    let point = |ahead: f32, side: f32| [x + ahead * cos - side * sin, y + ahead * sin + side * cos];
    let shape = |grow: f32| {
        let tip = length * 0.45 + grow * 1.9;
        let half = length * 0.375 + grow * 1.3;
        [point(tip, 0.0), point(-length * 0.55 - grow, half), point(-length * 0.25 - grow, 0.0), point(-length * 0.55 - grow, -half)]
    };
    let edge = (length / 14.0).round().max(1.0);
    pen.polygon(&shape(edge), [0xf4, 0xf6, 0xfa, 255]);
    pen.polygon(&shape(0.0), [0, 0, 0, 255]);
}

/// A star of five points, each `radius` from the middle.
pub fn star(pen: &mut Pen, [x, y]: Point, radius: f32, colour: Colour) {
    let corner = |i: usize| {
        let (sin, cos) = (i as f32 * 36.0).to_radians().sin_cos();
        let far = if i % 2 == 0 { radius } else { radius * 0.45 };
        [x + sin * far, y - cos * far]
    };
    pen.polygon(&std::array::from_fn::<_, 10, _>(corner), colour);
}

/// The same star as a picture on a page, as wide as its box.
pub fn star_in(pen: &mut Pen) {
    let half = pen.width.min(pen.height) / 2.0;
    star(pen, [pen.width / 2.0, pen.height / 2.0], half, pen.colour);
}

/// A tick, as wide as its box.
pub fn tick_in(pen: &mut Pen) {
    let at = |x: f32, y: f32| [x / 100.0 * pen.width, y / 100.0 * pen.height];
    let corners = [at(0.0, 55.0), at(15.0, 40.0), at(38.0, 62.0), at(85.0, 12.0), at(100.0, 27.0), at(38.0, 90.0)];
    pen.polygon(&corners, pen.colour);
}
