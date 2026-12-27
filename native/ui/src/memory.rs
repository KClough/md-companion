// SPDX-License-Identifier: GPL-3.0-only
//! The software renderer: draws a list of shapes into memory, for picture files, tests and devices without a GPU.
//!
//! It must compute the same as the shaders in `gles`, so that the pictures match.

use crate::letters::Atlas;
use crate::shape::{intersect, outside, Clip, List, Shape, FILL, LAND, LINE, TRIANGLE};

/// A picture, 4 bytes a pixel, row by row.
pub struct Canvas {
    pub width: usize,
    pub height: usize,
    pub pixels: Vec<u8>,
}

impl Canvas {
    pub fn new(width: usize, height: usize) -> Self {
        Canvas { width, height, pixels: [0, 0, 0, 255].repeat(width * height) }
    }

    pub fn draw(&mut self, list: &List, atlas: &Atlas) {
        self.draw_part(list, atlas, [0, 0, self.width as i32, self.height as i32]);
    }

    /// Redraws a part, over what the canvas holds from an earlier list.
    pub fn draw_part(&mut self, list: &List, atlas: &Atlas, part: Clip) {
        let part = intersect(part, [0, 0, self.width as i32, self.height as i32]);
        for y in part[1]..part[3] {
            self.row(y, part[0], part[2].max(part[0])).chunks_exact_mut(4).for_each(|p| p.copy_from_slice(&list.ground));
        }
        self.shapes(list, atlas, part);
    }

    /// Draws a list over what the canvas holds, without its background colour.
    pub fn draw_over(&mut self, list: &List, atlas: &Atlas) {
        self.shapes(list, atlas, [0, 0, self.width as i32, self.height as i32]);
    }

    fn shapes(&mut self, list: &List, atlas: &Atlas, part: Clip) {
        for shape in &list.shapes {
            let clip = intersect(shape.clip.map(i32::from), part);
            match shape.kind {
                FILL => self.fill(shape, clip, atlas),
                LAND => self.land(shape, clip, atlas),
                _ => self.soft(shape, clip),
            }
        }
    }

    fn row(&mut self, y: i32, from: i32, to: i32) -> &mut [u8] {
        let start = y as usize * self.width;
        &mut self.pixels[(start + from as usize) * 4..(start + to as usize) * 4]
    }

    fn fill(&mut self, shape: &Shape, clip: Clip, atlas: &Atlas) {
        let [x, y, w, h] = shape.to;
        // A pixel belongs to a shape when its centre does.
        let own = [x, y, x + w, y + h].map(|side| (side - 0.5).ceil() as i32);
        let [left, top, right, bottom] = intersect(own, clip);
        if left >= right || top >= bottom {
            return;
        }
        let from = shape.from.map(usize::from);
        if shape.from == Atlas::WHITE {
            for y in top..bottom {
                self.row(y, left, right).chunks_exact_mut(4).for_each(|p| blend(p, shape.colour, 255));
            }
            return;
        }
        let across = from[2] as f32 / w;
        for line in top..bottom {
            let v = ((line as f32 + 0.5 - y) * from[3] as f32 / h) as usize;
            let texels = ((from[1] + v.min(from[3].saturating_sub(1))) * Atlas::SIDE + from[0]) * 4;
            for (i, pixel) in self.row(line, left, right).chunks_exact_mut(4).enumerate() {
                let u = ((left + i as i32) as f32 + 0.5 - x) * across;
                let at = texels + (u as usize).min(from[2].saturating_sub(1)) * 4;
                let texel = &atlas.pixels[at..at + 4];
                if texel[3] == 0 {
                    continue;
                }
                let mut colour = shape.colour;
                for (c, &t) in colour.iter_mut().zip(texel) {
                    *c = times(*c, t);
                }
                blend(pixel, colour, 255);
            }
        }
    }

    /// Samples four points per pixel, or one where all four are the same.
    fn land(&mut self, shape: &Shape, clip: Clip, atlas: &Atlas) {
        let [x, y, w, h] = shape.to;
        let laid = &atlas.lands[usize::from(shape.from[0])];
        let Some(land) = &laid.land else { return };
        let own = [x, y, x + w, y + h].map(|side| (side - 0.5).ceil() as i32);
        let [left, top, right, bottom] = intersect(own, clip);
        let points = |from: i32, to: i32, start: f32, long: f32, most: usize| -> Vec<[usize; 2]> {
            let place = |at: f32| (((at - start) / long * most as f32) as usize).min(most - 1);
            (from..to).map(|at| [place(at as f32 + 0.25), place(at as f32 + 0.75)]).collect()
        };
        let across = points(left, right, x, w, land.width());
        let look = |u: usize, v: usize| -> [f32; 4] {
            let own = land.pixel(u, v).map(f32::from);
            let dark = laid.unseen.as_ref().map_or(0.0, |unseen| {
                let cell = |at: usize, cells: usize, long: usize| at * cells / long;
                let at = cell(v, unseen.rows, land.height()) * unseen.columns + cell(u, unseen.columns, land.width());
                f32::from(unseen.cells[at]) / 255.0 * f32::from(shape.colour[3]) / 255.0
            });
            let solid = own[3] / 255.0 * (1.0 - dark);
            let mix = |i: usize| f32::from(shape.colour[i]) * dark + own[i] * solid;
            [mix(0), mix(1), mix(2), dark + solid]
        };
        for (line, [v0, v1]) in (top..bottom).zip(points(top, bottom, y, h, land.height())) {
            if left >= right {
                return;
            }
            for (pixel, &[u0, u1]) in self.row(line, left, right).chunks_exact_mut(4).zip(&across) {
                let mut all = look(u0, v0);
                if u0 != u1 || v0 != v1 {
                    for more in [look(u1, v0), look(u0, v1), look(u1, v1)] {
                        all.iter_mut().zip(more).for_each(|(a, m)| *a += m);
                    }
                    all[3] /= 4.0;
                    all[..3].iter_mut().for_each(|a| *a /= 4.0);
                }
                let over = |i: usize| (all[i] / all[3].max(0.001)).round() as u8;
                blend(pixel, [over(0), over(1), over(2), 255], (all[3] * 255.0).round() as u8);
            }
        }
    }

    /// Round boxes, lines and triangles, by the distance of each pixel's centre from the edge.
    fn soft(&mut self, shape: &Shape, clip: Clip) {
        let [left, top, right, bottom] = intersect(shape.bounds(), clip);
        for y in top..bottom.max(top) {
            if left >= right {
                return;
            }
            for (i, pixel) in self.row(y, left, right).chunks_exact_mut(4).enumerate() {
                let at = [(left + i as i32) as f32 + 0.5, y as f32 + 0.5];
                let cover = (0.5 - distance(shape, at)).clamp(0.0, 1.0);
                if cover > 0.0 {
                    blend(pixel, shape.colour, (cover * 255.0).round() as u8);
                }
            }
        }
    }
}

/// Distance of a point from the edge of a shape; negative inside.
fn distance(shape: &Shape, [x, y]: [f32; 2]) -> f32 {
    let [a, b, c, d] = shape.to;
    if shape.kind & 7 == TRIANGLE {
        return outside(shape, [x, y]);
    }
    if shape.kind == LINE {
        let (dx, dy) = (c - a, d - b);
        let along = (((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy).max(1e-6)).clamp(0.0, 1.0);
        return (x - a - along * dx).hypot(y - b - along * dy) - shape.thick / 2.0;
    }
    let round = shape.round.min(c / 2.0).min(d / 2.0);
    let qx = (x - a - c / 2.0).abs() - c / 2.0 + round;
    let qy = (y - b - d / 2.0).abs() - d / 2.0 + round;
    let outside = qx.max(0.0).hypot(qy.max(0.0)) + qx.max(qy).min(0.0) - round;
    if shape.thick > 0.0 { outside.max(-outside - shape.thick) } else { outside }
}

fn times(a: u8, b: u8) -> u8 {
    ((a as u32 * b as u32 + 127) / 255) as u8
}

fn blend(under: &mut [u8], colour: [u8; 4], cover: u8) {
    let solid = times(colour[3], cover) as u32;
    if solid == 255 {
        under[..3].copy_from_slice(&colour[..3]);
        return;
    }
    for (u, c) in under.iter_mut().zip(&colour[..3]) {
        *u = ((*c as u32 * solid + *u as u32 * (255 - solid) + 127) / 255) as u8;
    }
}
