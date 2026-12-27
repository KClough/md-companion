// SPDX-License-Identifier: GPL-3.0-only
//! The list of shapes that both renderers draw.

use crate::input::{Input, Target};
use crate::land::{Land, Unseen};
use crate::letters::{Atlas, GlyphCache, PictureId};
use std::sync::Arc;

/// Red, green, blue and alpha.
pub type Colour = [u8; 4];

/// A piece of the atlas stretched over `to` without smoothing, times the colour.
pub const FILL: u32 = 0;
/// A box with round corners, filled or only its outline; a circle when the radius is half its side.
pub const ROUND: u32 = 1;
/// A line from one point to another.
pub const LINE: u32 = 2;
/// A triangle: its corners are the two points of `to` and the one in `round` and `thick`. The bits from `OUTER` on mark
/// the antialiased sides; the others are shared with the next triangle.
pub const TRIANGLE: u32 = 3;
/// Number of the first of those three bits.
pub const OUTER: u32 = 8;
/// A tile map (`land.rs`) stretched over `to`. `from` holds its slot in the atlas and the numbers of the map and of its
/// unseen mask; the colour is that of the unseen part.
pub const LAND: u32 = 4;

/// One shape, laid out as vertex data for OpenGL.
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Shape {
    /// Left, top, width and height; for a line its two ends.
    pub to: [f32; 4],
    /// Left, top, width and height in the atlas.
    pub from: [u16; 4],
    pub colour: Colour,
    /// Clip rectangle: left, top, right and bottom.
    pub clip: [i16; 4],
    /// Corner radius.
    pub round: f32,
    /// Thickness of a line or an outline; 0 for a filled box.
    pub thick: f32,
    pub kind: u32,
}

/// Left, top, right and bottom, in whole pixels.
pub type Clip = [i32; 4];

pub(crate) fn intersect(a: Clip, b: Clip) -> Clip {
    [a[0].max(b[0]), a[1].max(b[1]), a[2].min(b[2]), a[3].min(b[3])]
}

pub(crate) fn is_empty(a: Clip) -> bool {
    a[0] >= a[2] || a[1] >= a[3]
}

/// The smallest rectangle that holds both.
pub(crate) fn union(a: Clip, b: Clip) -> Clip {
    if is_empty(a) {
        b
    } else if is_empty(b) {
        a
    } else {
        [a[0].min(b[0]), a[1].min(b[1]), a[2].max(b[2]), a[3].max(b[3])]
    }
}

fn contains(outer: Clip, inner: Clip) -> bool {
    intersect(outer, inner) == inner
}

impl Shape {
    /// The smallest rectangle that holds all pixels the shape can touch.
    pub(crate) fn bounds(&self) -> Clip {
        let [a, b, c, d] = self.to;
        let sides = match self.kind & 7 {
            LINE => {
                let grow = self.thick / 2.0 + 1.0;
                [a.min(c) - grow, b.min(d) - grow, a.max(c) + grow, b.max(d) + grow]
            }
            TRIANGLE => {
                let (x, y) = (self.round, self.thick);
                [a.min(c).min(x) - 1.0, b.min(d).min(y) - 1.0, a.max(c).max(x) + 1.0, b.max(d).max(y) + 1.0]
            }
            _ => [a, b, a + c, b + d],
        };
        let own = [sides[0].floor(), sides[1].floor(), sides[2].ceil(), sides[3].ceil()].map(|s| s as i32);
        intersect(own, self.clip.map(i32::from))
    }

    /// An opaque plain box on whole pixels.
    fn solid(&self) -> bool {
        self.kind == FILL && self.from == Atlas::WHITE && self.colour[3] == 255 && self.to.iter().all(|n| n.fract() == 0.0)
    }
}

/// Shapes in drawing order, on a background of one colour.
#[derive(Default, Debug)]
pub struct List {
    pub ground: Colour,
    pub shapes: Vec<Shape>,
}

/// Plain boxes of fewer pixels are not used for culling: the check would take longer than drawing what they hide.
const WORTH: i32 = 2000;

impl List {
    pub(crate) fn clear(&mut self) {
        self.shapes.clear();
        self.ground = [0, 0, 0, 255];
    }

    pub(crate) fn push(&mut self, clip: Clip, shape: Shape) {
        let shape = Shape { clip: clip.map(|side| side.clamp(0, i16::MAX as i32) as i16), ..shape };
        // A glyph or picture that did not fit in the atlas has no width there.
        let missing = shape.kind == FILL && shape.from[2] == 0;
        if (shape.colour[3] > 0 || shape.kind == LAND) && !missing && !is_empty(shape.bounds()) {
            self.shapes.push(shape);
        }
    }

    /// Removes what makes no difference to the picture, to save overdraw. Every layer over the whole screen costs the GPU as
    /// much as all the glyphs of a page together.
    pub(crate) fn cull(&mut self, screen: Clip) {
        // Without a box over the whole screen the list may be drawn over something else.
        let grounded = self.shapes.first().is_some_and(|s| s.solid() && contains(s.bounds(), screen));
        if grounded {
            self.ground = self.shapes.remove(0).colour;
        }
        let shapes = &mut self.shapes;
        let mut gone = false;
        for i in 0..shapes.len() {
            let one = shapes[i];
            if !one.solid() {
                continue;
            }
            let reach = one.bounds();
            if (reach[2] - reach[0]) * (reach[3] - reach[1]) < WORTH {
                continue;
            }
            // What it hides needs no drawing, nor does the box itself on bare ground of its own colour.
            let mut bare = grounded && one.colour == self.ground;
            for under in &mut shapes[..i] {
                if under.colour[3] == 0 && under.kind != LAND {
                    continue;
                }
                let other = under.bounds();
                if contains(reach, other) {
                    (under.kind, under.colour[3]) = (FILL, 0);
                    gone = true;
                } else {
                    bare &= is_empty(intersect(reach, other));
                }
            }
            if bare {
                shapes[i].colour[3] = 0;
                gone = true;
            }
        }
        if gone {
            shapes.retain(|s| s.colour[3] > 0 || s.kind == LAND);
        }
    }

    /// The area where the picture may differ from that of an earlier list; empty when it does not.
    pub fn changed(&self, ground: Colour, before: &[Shape], screen: Clip) -> Clip {
        if self.ground != ground {
            return screen;
        }
        let (mut old, mut new) = (before, &self.shapes[..]);
        if old.len() != new.len() {
            // Shapes were added or removed: skip those that are equal at both ends.
            let same = |(a, b): &(&Shape, &Shape)| a == b;
            let first = old.iter().zip(new).take_while(same).count();
            (old, new) = (&old[first..], &new[first..]);
            let last = old.iter().rev().zip(new.iter().rev()).take_while(same).count();
            (old, new) = (&old[..old.len() - last], &new[..new.len() - last]);
        }
        let mut all = [0; 4];
        let pairs = old.len() == new.len();
        for (i, one) in old.iter().enumerate() {
            if !(pairs && *one == new[i]) {
                all = union(all, one.bounds());
            }
        }
        for (i, one) in new.iter().enumerate() {
            if !(pairs && *one == old[i]) {
                all = union(all, one.bounds());
            }
        }
        all
    }
}

pub(crate) fn fill(to: [f32; 4], colour: Colour) -> Shape {
    Shape { to, from: Atlas::WHITE, colour, clip: [0; 4], round: 0.0, thick: 0.0, kind: FILL }
}

/// Draws inside one box of a page, in pixels from its top left corner.
pub struct Pen<'a> {
    pub(crate) list: &'a mut List,
    pub(crate) cache: &'a mut GlyphCache,
    /// The text written, for `Ui::said`.
    pub(crate) written: &'a mut Vec<(u32, String)>,
    /// Where targets are added, and the first action of a drawing with spots.
    pub(crate) spots: Option<(&'a mut Input, u32)>,
    pub(crate) node: u32,
    pub(crate) clip: Clip,
    pub(crate) at: [f32; 2],
    pub(crate) fade: f32,
    pub(crate) game_letters: bool,
    pub(crate) bold: bool,
    pub width: f32,
    pub height: f32,
    /// Font size and colour by the drawing's style.
    pub size: f32,
    pub colour: Colour,
}

impl Pen<'_> {
    fn put(&mut self, mut shape: Shape) {
        shape.colour = faded(shape.colour, self.fade);
        shape.to[0] += self.at[0];
        shape.to[1] += self.at[1];
        if matches!(shape.kind & 7, LINE | TRIANGLE) {
            shape.to[2] += self.at[0];
            shape.to[3] += self.at[1];
        }
        self.list.push(self.clip, shape);
    }

    /// Runs `draw` clipped to this box.
    pub fn within(&mut self, [x, y, w, h]: [f32; 4], draw: impl FnOnce(&mut Self)) {
        let [left, top] = self.at;
        let own = [left + x, top + y, left + x + w, top + y + h].map(|side| side.round() as i32);
        let outer = self.clip;
        self.clip = intersect(outer, own);
        draw(self);
        self.clip = outer;
    }

    pub fn fill(&mut self, x: f32, y: f32, w: f32, h: f32, colour: Colour) {
        self.put(fill([x, y, w, h], colour));
    }

    /// The outline of a box, `thick` pixels to the inside.
    pub fn edge(&mut self, x: f32, y: f32, w: f32, h: f32, thick: f32, colour: Colour) {
        self.put(Shape { kind: ROUND, thick, ..fill([x, y, w, h], colour) });
    }

    /// A circle, filled when `thick` is 0.
    pub fn circle(&mut self, x: f32, y: f32, radius: f32, thick: f32, colour: Colour) {
        let to = [x - radius, y - radius, radius * 2.0, radius * 2.0];
        self.put(Shape { kind: ROUND, round: radius, thick, ..fill(to, colour) });
    }

    pub fn line(&mut self, from: [f32; 2], to: [f32; 2], thick: f32, colour: Colour) {
        self.put(Shape { kind: LINE, thick, ..fill([from[0], from[1], to[0], to[1]], colour) });
    }

    /// A stepped arrow like the games' own, as high as the drawing: seven rows of one to four of their pixels.
    pub fn arrow(&mut self, back: bool) {
        let dot = (self.height / 7.0).round();
        for row in 0..7 {
            let long = dot * (4 - (3i32 - row).abs()) as f32;
            self.fill(if back { dot * 4.0 - long } else { 0.0 }, row as f32 * dot, long, dot, self.colour);
        }
    }

    /// A filled polygon with these corners in order. Its sides must not cross.
    pub fn polygon(&mut self, corners: &[[f32; 2]], colour: Colour) {
        triangulate(corners, |[a, b, c], outer| {
            let kind = outer.iter().enumerate().fold(TRIANGLE, |kind, (i, &soft)| kind | u32::from(soft) << (OUTER + i as u32));
            let [x, y] = self.at;
            self.put(Shape { kind, round: c[0] + x, thick: c[1] + y, ..fill([a[0], a[1], b[0], b[1]], colour) });
        });
    }

    pub fn picture(&mut self, picture: PictureId, x: f32, y: f32, w: f32, h: f32) {
        self.put(Shape { from: self.cache.atlas.place(picture), ..fill([x, y, w, h], [255; 4]) });
    }

    /// A map stretched over a box, most of which may lie outside the drawing. `colour` covers the unseen part.
    pub fn land(&mut self, land: &Arc<Land>, unseen: Option<&Arc<Unseen>>, [x, y, w, h]: [f32; 4], colour: Colour) {
        let from = self.cache.atlas.lay(land, unseen);
        self.put(Shape { kind: LAND, from, ..fill([x, y, w, h], colour) });
    }

    /// On a `Page::board`: the box where the action with this index is pressed.
    pub fn spot(&mut self, number: usize, [x, y, w, h]: [f32; 4]) {
        let Some((input, first)) = &mut self.spots else { return };
        let rect = [self.at[0] + x, self.at[1] + y, w, h];
        let area = input.within;
        input.targets.push(Target { rect, clip: self.clip, action: *first + number as u32, area, grip: false });
    }

    /// Writes one line in the small built-in font from its top left corner; `dot` is the size of the font's pixels.
    pub fn small(&mut self, words: &str, x: f32, y: f32, dot: f32, colour: Colour) {
        self.written.push((self.node, words.to_string()));
        let mut left = x;
        for letter in words.chars() {
            let from = self.cache.small(letter);
            if from[3] > 0 {
                self.put(Shape { from, ..fill([left, y, f32::from(from[2]) * dot, f32::from(from[3]) * dot], colour) });
            }
            left += f32::from(from[2] + 1) * dot;
        }
    }

    /// Width of a line of text at a font size of `size` pixels.
    pub fn width_of(&mut self, words: &str, size: f32) -> f32 {
        let set = self.cache.set(self.game_letters, self.bold, size);
        words.chars().map(|letter| {
            let index = self.cache.find(set, letter);
            self.cache.glyph(set, index).advance
        }).sum()
    }

    /// Writes one line with its baseline at `base`. Returns the x position after the last letter.
    pub fn text(&mut self, words: &str, x: f32, base: f32, size: f32, colour: Colour) -> f32 {
        self.written.push((self.node, words.to_string()));
        let set = self.cache.set(self.game_letters, self.bold, size);
        let (left, base) = ((self.at[0] + x).round(), (self.at[1] + base).round());
        let mut along = 0.0;
        for letter in words.chars() {
            let index = self.cache.find(set, letter);
            let glyph = *self.cache.glyph(set, index);
            if glyph.size[0] > 0.0 {
                let to = [(left + along).round() + glyph.at[0], base + glyph.at[1], glyph.size[0], glyph.size[1]];
                self.list.push(self.clip, Shape { from: glyph.from, ..fill(to, faded(colour, self.fade)) });
            }
            along += glyph.advance;
        }
        x + along
    }
}

/// Cross product of two sides: above 0 for a turn to the right on the screen.
fn cross(a: [f32; 2], b: [f32; 2], c: [f32; 2]) -> f32 {
    (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
}

/// Triangulates a polygon by ear clipping. Each triangle is passed with its corners clockwise, and with which sides are the polygon's own.
fn triangulate(corners: &[[f32; 2]], mut each: impl FnMut([[f32; 2]; 3], [bool; 3])) {
    let count = corners.len();
    let area: f32 = (0..count).map(|i| {
        let (a, b) = (corners[i], corners[(i + 1) % count]);
        a[0] * b[1] - b[0] * a[1]
    }).sum();
    // The corners left, each with whether the side to the next one is the polygon's own.
    let mut left: Vec<([f32; 2], bool)> = corners.iter().map(|&c| (c, true)).collect();
    if area < 0.0 {
        left.reverse();
    }
    while left.len() >= 3 {
        let n = left.len();
        let ear = (0..n).find(|&i| {
            let [a, b, c] = [(i + n - 1) % n, i, (i + 1) % n].map(|k| left[k].0);
            let inside = |p: [f32; 2]| cross(a, b, p) > 0.0 && cross(b, c, p) > 0.0 && cross(c, a, p) > 0.0;
            cross(a, b, c) > 0.0 && !left.iter().any(|&(p, _)| inside(p))
        });
        // None is left when all corners are in a line.
        let Some(i) = ear else { return };
        let (before, after) = ((i + n - 1) % n, (i + 1) % n);
        each([left[before].0, left[i].0, left[after].0], [left[before].1, left[i].1, n == 3 && left[after].1]);
        left[before].1 = false;
        left.remove(i);
    }
}

pub(crate) fn faded(mut colour: Colour, by: f32) -> Colour {
    if by < 1.0 {
        colour[3] = (colour[3] as f32 * by).round() as u8;
    }
    colour
}

/// How far a point is outside a triangle; below 0 inside. A side shared with another triangle is not antialiased, and a
/// point on it belongs to only one of the two.
pub(crate) fn outside(shape: &Shape, [x, y]: [f32; 2]) -> f32 {
    let [a, b, c, d] = shape.to;
    let corners = [[a, b], [c, d], [shape.round, shape.thick]];
    let mut most = f32::NEG_INFINITY;
    for i in 0..3 {
        let (from, to) = (corners[i], corners[(i + 1) % 3]);
        // Both triangles of a side measure from the same end, so that they agree.
        let turned = to[0] < from[0] || (to[0] == from[0] && to[1] < from[1]);
        let (from, to) = if turned { (to, from) } else { (from, to) };
        let way = [to[0] - from[0], to[1] - from[1]];
        let side = ((x - from[0]) * way[1] - (y - from[1]) * way[0]) * if turned { -1.0 } else { 1.0 };
        let far = if shape.kind >> (OUTER + i as u32) & 1 == 1 {
            side / way[0].hypot(way[1]).max(1e-6)
        } else if side > 0.0 || (side == 0.0 && turned) {
            9.0
        } else {
            -9.0
        };
        most = most.max(far);
    }
    most
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_star_is_cut_up_whole() {
        let star: Vec<[f32; 2]> = (0..10)
            .map(|i| {
                let (angle, far) = (i as f32 * std::f32::consts::PI / 5.0, if i % 2 == 0 { 10.0 } else { 4.5 });
                [angle.sin() * far, -angle.cos() * far]
            })
            .collect();
        let area = |points: &[[f32; 2]]| -> f32 {
            (0..points.len()).map(|i| (points[i], points[(i + 1) % points.len()])).map(|(a, b)| a[0] * b[1] - b[0] * a[1]).sum::<f32>() / 2.0
        };
        for reversed in [false, true] {
            let mut corners = star.clone();
            if reversed {
                corners.reverse();
            }
            let (mut covered, mut count, mut own) = (0.0, 0, 0);
            triangulate(&corners, |three, outer| {
                covered += area(&three);
                count += 1;
                own += outer.iter().filter(|o| **o).count();
            });
            assert_eq!((count, own), (8, 10));
            assert!((covered - area(&star).abs()).abs() < 0.01);
        }
    }
}
