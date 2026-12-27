// SPDX-License-Identifier: GPL-3.0-only
//! The level on the page: its ground with everyone and everything on it, the signs for what ends the level, and, while a
//! jump is aimed, the ground before the human's feet from close by with where each jump would come down.

use crate::level::*;
use crate::view::Level;
use mdpages::sheet::width;
use mdpages::ui::{Colour, Pen, PictureId, SMALL_HIGH};

pub const STYLE: &str = "
.hu { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5.2); line-height: 1.15; color: #fff; background: #0b0d12; }
.hu-note { display: flex; align-items: center; justify-content: center; height: 100%; text-align: center; padding: 0 1em; }
.hu-top { flex: none; display: flex; }
.hu-map { flex: none; overflow: hidden; }
.hu-mapping { width: 100%; height: 100%; }
.hu-figures { flex: 1; min-width: 0; display: flex; flex-direction: column; text-align: center; }
.hu-figure { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; border-top: 2px solid #4a556e; }
.hu-value { font-size: calc(var(--mm) * 9); font-weight: bold; }
.hu-warn { color: #ffa040; }
.hu-line { flex: none; text-align: center; padding: calc(var(--mm) * 1.5) 0.4em; color: #6fe08a; font-weight: bold; }
.hu-line.aim { color: #ffe04a; }
.hu-row { flex: 1; min-height: 0; max-height: calc(var(--mm) * 34); display: flex; gap: calc(var(--mm) * 0.75); padding: 0 calc(var(--mm) * 0.75) calc(var(--mm) * 0.75); }
.hu-button { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: center; gap: 0.3em; padding: 0; font-weight: bold; color: #b4c0d8; background: #0b0d12; border: 2px solid #4a556e; }
.hu-button.can { color: #fff; background: #1b202b; border-color: #b4c0d8; }
.hu-button.on { color: #ffe04a; background: #4a3f00; border-color: #ffe04a; }
.hu-strength { flex: 1; min-width: 0; padding: 0; background: #1b202b; border: 0; }
.hu-bar { width: 100%; height: 100%; }
";

const TEXT: Colour = [0xff, 0xff, 0xff, 0xff];
const BLACK: Colour = [0, 0, 0, 0xff];
pub const CHOSEN: Colour = [0xff, 0xe0, 0x4a, 0xff];
const GOOD: Colour = [0x6f, 0xe0, 0x8a, 0xff];
pub const WARN: Colour = [0xff, 0xa0, 0x40, 0xff];
/// How far each of the sixteen jumps carries on level ground, in level pixels: measured, one after another.
const CARRIES: [i32; 16] = [18, 20, 22, 24, 26, 28, 30, 32, 34, 38, 40, 44, 46, 50, 52, 56];
const FEET: i32 = 24;
/// How much larger the level is drawn while a jump is aimed.
const CLOSER: f32 = 3.0;

/// The jumps go in fours of two colours, on the level as on the buttons.
pub fn jump_colour(i: usize) -> Colour {
    [CHOSEN, WARN][i >> 2 & 1]
}

/// The chosen human's place.
fn me(level: &Level) -> Option<[i32; 2]> {
    level.humans.chunks_exact(3).find(|h| h[0] == level.chosen).map(|h| [h[1], h[2]])
}

/// The part of the level on the map, left, top and width in level pixels: all of it, or close to the jumping human.
pub fn part(level: &Level) -> [f32; 3] {
    let Some([x, y]) = me(level).filter(|_| level.aim == Some("jump")) else { return [0.0, 0.0, LEVEL_W as f32] };
    let (w, h) = (LEVEL_W as f32 / CLOSER, LEVEL_H as f32 / CLOSER);
    let hold = |n: f32, most: f32| n.clamp(0.0, most).round();
    [hold((x + 8 + level.way * 36) as f32 - w / 2.0, LEVEL_W as f32 - w), hold(y as f32 - h / 2.0, LEVEL_H as f32 - h), w]
}

/// Where each jump would come down on level ground, in level pixels across.
fn landings(level: &Level, x: i32) -> impl Iterator<Item = i32> + '_ {
    CARRIES.iter().map(move |d| x + 8 + level.way * d)
}

/// What a tap at a place of the level asks for: a landing while a jump is aimed, else a human.
pub enum Hit {
    Human(i32),
    Jump(i32),
}

/// `at` is in level pixels, `near` how far a thumb reaches in them.
pub fn hit(level: &Level, [x, y]: [f32; 2], near: f32) -> Option<Hit> {
    if level.aim == Some("jump") {
        // Only on the strip or just above and below it: a finger elsewhere asks for nothing.
        let [left, top] = me(level)?;
        let off = landings(level, left).map(|to| (to as f32 - x).abs()).enumerate();
        let (i, least) = off.min_by(|a, b| a.1.total_cmp(&b.1))?;
        return (least <= 4.0 && (y - (top + FEET + 4) as f32).abs() <= 14.0).then_some(Hit::Jump(i as i32));
    }
    let far = |h: &[i32]| (x - (h[1] + 8) as f32).hypot(y - (h[2] + 12) as f32);
    let nearest = level.humans.chunks_exact(3).min_by(|a, b| far(a).total_cmp(&far(b)))?;
    (far(nearest) < near).then_some(Hit::Human(nearest[0]))
}

/// The level: ground, everything in it, a mark over the chosen human, the goal, and the part the game shows in a white
/// frame. `k` is screen pixels a letter pixel.
pub fn map(pen: &mut Pen, level: &Level, ground: PictureId, figures: &[(PictureId, [i32; 4])], k: i32) {
    let [left, top, wide] = part(level);
    let scale = pen.width / wide;
    let x = |at: i32| (at as f32 - left) * scale;
    let y = |at: i32| (at as f32 - top) * scale;
    pen.picture(ground, x(0), y(0), LEVEL_W as f32 * scale, LEVEL_H as f32 * scale);
    let thick = (k as f32 / 2.0).max(2.0);
    let whole = level.aim != Some("jump");
    if whole {
        let part = &level.view;
        pen.edge(x(part.x), y(part.y), part.w as f32 * scale, part.h.min(LEVEL_H - part.y) as f32 * scale, thick, TEXT);
    }
    for &(picture, [at_x, at_y, w, h]) in figures {
        pen.picture(picture, x(at_x), y(at_y), w as f32 * scale, h as f32 * scale);
    }
    if !whole {
        jumps(pen, level, [left, top], scale);
        return;
    }
    if level.plates.needs > 1 {
        for p in &level.plates.places {
            sign(pen, &format!("Needs {}", level.plates.needs), WARN, [x(p.x), y(p.y - 26), y(p.y + 14)], k);
        }
    }
    for p in &level.goal.marks {
        sign(pen, "Goal", GOOD, [x(p.x), y(p.y - 26), y(p.y + 14)], k);
    }
    if let Some([at_x, at_y]) = me(level) {
        // From close by there is no doubt who it is.
        let [x, y, w, h] = [x(at_x - 3), y(at_y - 3), 22.0 * scale, 30.0 * scale];
        pen.edge(x, y, w, h, thick, BLACK);
        pen.edge(x - thick, y - thick, w + thick * 2.0, h + thick * 2.0, thick, CHOSEN);
    }
}

/// A small sign over a place, or under it at the level's top, with a point to it.
fn sign(pen: &mut Pen, words: &str, fill: Colour, [x, over, under]: [f32; 3], k: i32) {
    let dot = k as f32;
    let (w, h) = ((width(words, k) + 4 * k) as f32, ((SMALL_HIGH + 4) * k) as f32);
    let point = 3.0 * dot;
    let above = over - h - point >= 0.0;
    let left = (x - w / 2.0).round().clamp(0.0, (pen.width - w).max(0.0));
    let top = if above { over - h - point } else { (under + point).clamp(0.0, (pen.height - h).max(0.0)) };
    pen.fill(left, top, w, h, fill);
    for i in 0..3 {
        let half = if above { 3 - i } else { i + 1 } as f32 * dot;
        let row = if above { top + h } else { top - point };
        pen.fill(x - half, row + i as f32 * dot, half * 2.0, dot, fill);
    }
    pen.small(words, left + 2.0 * dot, top + 2.0 * dot, dot, BLACK);
}

/// The landings as a strip of coloured marks at the feet.
fn jumps(pen: &mut Pen, level: &Level, [left, top]: [f32; 2], scale: f32) {
    let Some([at_x, at_y]) = me(level) else { return };
    let to: Vec<f32> = landings(level, at_x).map(|x| (x as f32 - left) * scale).collect();
    let row = ((at_y + FEET + 1) as f32 - top) * scale;
    let first = to[0].min(to[to.len() - 1]) - scale * 2.0;
    let last = to[0].max(to[to.len() - 1]) + scale * 2.0;
    pen.fill(first, row, last - first, 8.0 * scale, BLACK);
    for (i, middle) in to.iter().enumerate() {
        pen.fill(middle - scale * 0.75, row + scale * 0.5, scale * 1.5, 7.0 * scale, jump_colour(i));
    }
}
