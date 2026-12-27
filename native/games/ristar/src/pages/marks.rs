// SPDX-License-Identifier: GPL-3.0-only
//! What is drawn over the round's map: the way to a treasure, what is placed in the round, the console's picture and
//! Ristar.

use crate::round::{Mark, RoundMap};
use mdpages::console::colour;
use mdpages::map::At;
use mdpages::ui::{Colour, Land, Pen};
use mdpages::Console;
use std::sync::Arc;

const BLACK: Colour = [0, 0, 0, 255];
const WHITE: Colour = [255, 255, 255, 255];
pub const HANDLE: Colour = [0xff, 0xe1, 0x3e, 255];
const END: Colour = [0x5d, 0xff, 0x8a, 255];
const BONUS: Colour = [0x66, 0xe0, 0xff, 255];
const HIDDEN: Colour = [0xff, 0xa3, 0x5c, 255];
const CONSOLE: Colour = [0xff, 0x9c, 0xb5, 255];
/// Letter height in millimetres.
const LETTER: f32 = 5.0;

/// The game's pictures of a chest, a life, a gem and a star: the first tile of each with the palette line of the status
/// display, and the tiles along a side.
const SIGNS: [(&str, usize, usize); 4] = [("chest", 0x592, 4), ("life", 0x52, 2), ("points", 0x7c, 2), ("star", 0x6c, 2)];
const SIGN_LINE: usize = 32;

#[derive(Default)]
pub struct Signs {
    /// The map's picture they were read with: its colours are this round's.
    key: String,
    /// All of them side by side in one picture, as the painter holds only a few at a time.
    strip: Option<Arc<Land>>,
}

/// The dots a sign has to itself in the strip, across and down.
const CELL: usize = 32;

impl Signs {
    pub fn after_frame(&mut self, c: &Console, map: Option<&str>) {
        let Some(key) = map.filter(|key| *key != self.key) else { return };
        self.key = key.to_string();
        let dark = colour(super::BEHIND);
        let strip = Land::from_picture(SIGNS.len() * CELL, CELL, |x, y| {
            let (_, tile, side) = SIGNS[x / CELL];
            let x = x % CELL;
            if x >= side * 8 || y >= side * 8 {
                return dark;
            }
            // A sprite's tiles run downwards first.
            let at = (tile + (x / 8) * side + y / 8) * 32 + y % 8 * 4 + x % 8 / 2;
            match c.vdp.vram[at & 0xffff] >> if x % 2 == 0 { 4 } else { 0 } & 15 {
                0 => dark,
                dot => colour(c.vdp.cram[SIGN_LINE + usize::from(dot)]),
            }
        });
        self.strip = strip.map(Arc::new);
    }

    /// The side of a sign in the game's dots.
    fn side(name: &str) -> Option<f32> {
        SIGNS.iter().find(|sign| sign.0 == name).map(|sign| sign.2 as f32 * 8.0)
    }

    /// The sign at a place of the page, each of its dots `times` screen pixels.
    fn draw(&self, pen: &mut Pen, name: &str, [x, y]: [f32; 2], times: f32) {
        let (Some(strip), Some(n)) = (&self.strip, SIGNS.iter().position(|sign| sign.0 == name)) else { return };
        let side = SIGNS[n].2 as f32 * 8.0 * times;
        let whole = [x - (n * CELL) as f32 * times, y, strip.width() as f32 * times, CELL as f32 * times];
        pen.within([x, y, side, side], |pen| pen.land(strip, None, whole, BLACK));
    }
}

/// The sign of what is inside, once it is asked for: one of the game's pictures or a letter, and the edge's colour.
fn sign(mark: &Mark, secrets: bool) -> (Option<&'static str>, &'static str, Colour) {
    match mark.kind {
        "handle" => (None, "star", HANDLE),
        "bonus" => (None, "B", BONUS),
        "treasure" => (Some("chest"), "", HANDLE),
        _ if !secrets => (Some("chest"), "", WHITE),
        kind => {
            let edge = if kind == "find" { HIDDEN } else { WHITE };
            match mark.holds {
                Some("maybe") => (None, "?", edge),
                Some("statue") => (None, "S", edge),
                Some("all") => (Some("star"), "", END),
                holds => (holds, "", edge),
            }
        }
    }
}

/// A five-pointed star: the pentagon in its middle and a tip on each side of it.
fn star(pen: &mut Pen, [x, y]: [f32; 2], radius: f32, colour: Colour) {
    let corner = |n: usize| {
        let (sin, cos) = (n as f32 * std::f32::consts::PI / 5.0).sin_cos();
        let r = if n % 2 == 0 { radius } else { radius * 0.4 };
        [x + sin * r, y - cos * r]
    };
    let inner: [[f32; 2]; 5] = std::array::from_fn(|n| corner(n * 2 + 1));
    pen.polygon(&inner, colour);
    for tip in 0..5 {
        pen.polygon(&[corner((tip * 2 + 9) % 10), corner(tip * 2), corner(tip * 2 + 1)], colour);
    }
}

/// The star as large as the drawing's box.
pub fn whole_star(pen: &mut Pen, colour: Colour) {
    let middle = [pen.width / 2.0, pen.height / 2.0];
    star(pen, middle, middle[0].min(middle[1]), colour);
}

fn centred(pen: &mut Pen, words: &str, [x, y]: [f32; 2], size: f32, colour: Colour) {
    let wide = pen.width_of(words, size);
    pen.text(words, (x - wide / 2.0).round(), (y + size * 0.36).round(), size, colour);
}

pub fn marks(pen: &mut Pen, at: &At, m: &RoundMap, secrets: bool, tour: &[i32], signs: &Signs, unit: f32) {
    let scale = at.scale[0];
    let spot = |x: i32, y: i32| at.to([x.clamp(0, m.width - 1) as f32, (y - m.top).clamp(0, m.height - 1) as f32]);
    // Large enough to read near Ristar; smaller where the whole round is on the page.
    let letter = (LETTER * unit * if scale < 0.5 { 0.8 } else { 1.0 }).round();
    if secrets && tour.len() >= 6 {
        let thick = (letter / 6.0).max(3.0);
        let mut last: Option<[f32; 2]> = None;
        for part in tour.windows(4).step_by(2) {
            let [x0, y0, x1, y1] = [part[0], part[1], part[2], part[3]];
            let steps = ((x1 - x0).abs().max((y1 - y0).abs()) + 15) / 16;
            for n in 0..=steps.max(1) {
                let p = spot(x0 + (x1 - x0) * n / steps.max(1), y0 + (y1 - y0) * n / steps.max(1));
                // Cut where a piece of the folded map ends.
                if let Some(from) = last.filter(|l| (p[0] - l[0]).hypot(p[1] - l[1]) < 40.0 * scale) {
                    pen.line(from, p, thick, BONUS);
                }
                last = Some(p);
            }
        }
    }
    // Signs that would cover each other stand one above the other.
    let mut taken: Vec<([f32; 2], f32)> = Vec::new();
    let mut free = |p: [f32; 2], r: f32| {
        let mut to = p;
        for n in 1..12 {
            if !taken.iter().any(|(t, other)| (t[0] - to[0]).abs() < other + r && (t[1] - to[1]).abs() < other + r) {
                break;
            }
            to[1] = p[1] + if n & 1 != 0 { -1.0 } else { 1.0 } * ((n + 1) / 2) as f32 * r;
        }
        taken.push((to, r));
        to
    };
    let order = ["end", "treasure", "bonus", "find", "chest", "handle"];
    let mut seen: Vec<&Mark> = m.marks.iter().filter(|mark| secrets || !mark.secret()).collect();
    seen.sort_by_key(|mark| order.iter().position(|kind| *kind == mark.kind));
    for mark in seen {
        let p = spot(mark.x, mark.y);
        let off = 3.0 * letter;
        if p[0] < -off || p[1] < -off || p[0] > pen.width + off || p[1] > pen.height + off {
            continue;
        }
        if mark.kind == "end" {
            let [w, h] = [2.4 * letter, 1.2 * letter];
            let x = (p[0] - w / 2.0).min(pen.width - w).max(0.0);
            free([x + w / 2.0, p[1]], h);
            pen.fill(x - 2.0, p[1] - h / 2.0 - 2.0, w + 4.0, h + 4.0, BLACK);
            pen.fill(x, p[1] - h / 2.0, w, h, END);
            centred(pen, "END", [x + w / 2.0, p[1]], letter, BLACK);
            continue;
        }
        let (art, words, edge) = sign(mark, secrets);
        if let Some(name) = art {
            let Some(size) = Signs::side(name) else { continue };
            let times = (letter * if size == 32.0 { 1.6 } else { 1.0 } / size).round().max(1.0);
            let (side, line) = (size * times, (letter / 10.0).round().max(2.0));
            let to = free(p, side / 2.0 + line);
            let [x, y] = [(to[0] - side / 2.0).round(), (to[1] - side / 2.0).round()];
            pen.fill(x - line, y - line, side + 2.0 * line, side + 2.0 * line, edge);
            signs.draw(pen, name, [x, y], times);
            continue;
        }
        let to = free(p, 0.8 * letter);
        pen.circle(to[0], to[1], 0.8 * letter, 0.0, BLACK);
        pen.circle(to[0], to[1], 0.72 * letter, 0.0, edge);
        if words == "star" {
            star(pen, to, 0.62 * letter, BLACK);
        } else {
            centred(pen, words, to, letter, BLACK);
        }
    }
    // The console's picture.
    at.frame(pen, [m.view.x as f32, (m.view.y - m.top) as f32, 320.0, 224.0], 3.0, CONSOLE);
    // Ristar: a ring, so that nothing under it is lost.
    if let Some(target) = at.target {
        let [x, y] = at.to(target);
        let r = 0.6 * letter;
        let wide = (letter / 8.0).max(3.0);
        pen.circle(x, y, r + wide * 1.5, wide * 2.0, [0x00, 0x15, 0x3a, 255]);
        pen.circle(x, y, r + wide, wide, WHITE);
    }
}
