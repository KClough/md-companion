// SPDX-License-Identifier: GPL-3.0-only
//! Marks on a map: a coloured shape with a dark edge, or a faint outline of one that is gone.

use mdpages::map::Point;
use mdpages::ui::{Colour, Pen};

const EDGE: Colour = [0x0b, 0x0d, 0x12, 255];
const WHITE: Colour = [255; 4];

#[derive(Clone, Copy, PartialEq)]
pub enum Shape {
    Square,
    Diamond,
    Triangle,
    Circle,
    Cross,
    Pad,
}

/// How a kind of thing is marked; the page says what the size is measured in.
#[derive(Clone, Copy)]
pub struct Look {
    pub shape: Shape,
    pub colour: Colour,
    pub size: f32,
}

/// The shape round a point, `r` from its middle to its edge.
fn shape(pen: &mut Pen, shape: Shape, [x, y]: Point, r: f32, colour: Colour) {
    match shape {
        Shape::Square | Shape::Pad => pen.fill(x - r, y - r, 2.0 * r, 2.0 * r, colour),
        Shape::Circle => pen.circle(x, y, r, 0.0, colour),
        Shape::Diamond => pen.polygon(&[[x, y - r], [x + r, y], [x, y + r], [x - r, y]], colour),
        Shape::Triangle => pen.polygon(&[[x, y - r], [x + r, y + r], [x - r, y + r]], colour),
        Shape::Cross => {}
    }
}

/// A mark `across` pixels wide. One that is gone is a faint outline.
pub fn mark(pen: &mut Pen, look: Look, at: Point, across: f32, gone: bool) {
    let [x, y] = at;
    let edge = (across / 7.0).round().max(1.0);
    let r = across / 2.0;
    let half = edge / 2.0;
    if gone {
        let [red, green, blue, _] = if look.shape == Shape::Square { [0x15, 0x17, 0x1c, 255] } else { look.colour };
        let colour = [red, green, blue, 115];
        let mut around = |corners: &[Point]| {
            for (i, &from) in corners.iter().enumerate() {
                pen.line(from, corners[(i + 1) % corners.len()], edge, colour);
            }
        };
        return match look.shape {
            Shape::Circle => pen.circle(x, y, r + half, edge, colour),
            Shape::Diamond => around(&[[x, y - r], [x + r, y], [x, y + r], [x - r, y]]),
            Shape::Triangle => around(&[[x, y - r], [x + r, y + r], [x - r, y + r]]),
            _ => pen.edge(x - r - half, y - r - half, across + edge, across + edge, edge, colour),
        };
    }
    if look.shape == Shape::Cross {
        let bar = across / 6.0;
        for (grow, colour) in [(half, EDGE), (-half, look.colour)] {
            let (long, thick) = (r + grow, bar + grow);
            pen.fill(x - thick, y - long, 2.0 * thick, 2.0 * long, colour);
            pen.fill(x - long, y - thick, 2.0 * long, 2.0 * thick, colour);
        }
        return;
    }
    // The edge lies half outside the shape; a slanted side needs more to be as thick.
    let slant = match look.shape {
        Shape::Diamond => 1.41,
        Shape::Triangle => 1.6,
        _ => 1.0,
    };
    shape(pen, look.shape, at, r + half * slant, EDGE);
    shape(pen, look.shape, at, r - half * slant, look.colour);
    if look.shape == Shape::Pad {
        let t = (across / 6.0).round().max(1.0);
        pen.fill(x - r / 2.0 - t / 2.0, y - r / 2.0, t, r, WHITE);
        pen.fill(x + r / 2.0 - t / 2.0, y - r / 2.0, t, r, WHITE);
        pen.fill(x - r / 2.0, y - t / 2.0, r, t, WHITE);
    }
}
