// SPDX-License-Identifier: GPL-3.0-only
//! The second screen, in plain pixels: the figures along the top, the whole level with its ground as it is now, and a
//! button a job. A tap on a job chooses it, on Pause stands the game still, on the level (or a finger drawn along it)
//! brings the game's picture there.

use crate::level::*;
use mdpages::sheet::{width, Rect, Sheet};
use mdpages::ui::{Gesture, Page, Tap, SMALL_HIGH};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wish};
use shared::watched::Watched;
use std::cell::Cell;
use std::rc::Rc;

const BACK: u32 = 0x0b0d12;
const BOX: u32 = 0x1b202b;
const LINE: u32 = 0x4a556e;
const TEXT: u32 = 0xffffff;
const NONE: u32 = 0x9fb0d0;
const CHOSEN: u32 = 0xffe04a;
const CHOSEN_BOX: u32 = 0x4a3f00;
const GOOD: u32 = 0x6fe08a;
const WARN: u32 = 0xffa040;
const AIR: u32 = 0x05070f;
const HAIR: u32 = 0x20c020;
const BODY: u32 = 0x5a7aff;
const SKIN: u32 = 0xffe0d0;
/// Under this much time left the clock changes colour.
const HURRY_SECONDS: i32 = 30;

const STYLE: &str = "
.level { width: 100%; height: 100%; }
.note { display: flex; align-items: center; justify-content: center; height: 100%; text-align: center; font-size: calc(var(--mm) * 5.2); line-height: 1.4; }
";

/// Where everything goes, in screen pixels.
#[derive(Clone, Debug)]
pub struct Layout {
    /// Screen pixels to a pixel of the letters, for words and for figures.
    word: i32,
    figure: i32,
    map: Rect,
    /// Screen pixels to a level pixel.
    scale: f64,
    figures: [Rect; 4],
    pause: Rect,
    jobs: [Rect; 8],
}

/// `unit` is a layout unit in screen pixels.
pub fn layout(w: i32, h: i32, unit: f32) -> Layout {
    let unit = f64::from(unit);
    let round = |v: f64| v.round() as i32;
    let pad = round(unit).max(2);
    let (word, figure) = (round(unit * 0.56).max(1), round(unit * 0.85).max(1));
    let tall = pad * 2 + (word + figure) * SMALL_HIGH + round(f64::from(pad) / 2.0);
    let across = if (width("Climber", word) + pad * 2) * 4 + pad * 3 <= w { 4 } else { 2 };
    let rows = 8 / across;
    let room = (f64::from(w) / f64::from(LEVEL_W)).min(f64::from(h - tall - rows * (tall + pad) - pad) / f64::from(LEVEL_H));
    let scale = room.max(0.25);
    let (mw, mh) = (round(f64::from(LEVEL_W) * scale), round(f64::from(LEVEL_H) * scale));
    let map = [(w - mw) >> 1, tall, mw, mh];
    let wide = w / 5;
    let top = tall + mh + pad;
    let each = (w - pad * (across + 1)) / across;
    let high = round(unit * 20.0).min((h - top - pad * rows).div_euclid(rows)).max(tall - pad);
    Layout {
        word,
        figure,
        map,
        scale,
        figures: std::array::from_fn(|i| [i as i32 * wide, 0, wide, tall]),
        pause: [4 * wide + (pad >> 1), pad >> 1, w - 4 * wide - pad, tall - pad],
        jobs: std::array::from_fn(|i| {
            let i = i as i32;
            [pad + i % across * (each + pad), top + i / across * (high + pad), each, high]
        }),
    }
}

/// What a tap at a place of the page asks for.
#[derive(Debug, PartialEq)]
pub enum Hit {
    Job(i32),
    Pause,
    /// The level's x.
    Look(i32),
}

pub fn hit(at: &Layout, x: f32, y: f32) -> Option<Hit> {
    let on = |[left, top, w, h]: Rect| x >= left as f32 && x < (left + w) as f32 && y >= top as f32 && y < (top + h) as f32;
    if on(at.map) {
        return Some(Hit::Look(((f64::from(x) - f64::from(at.map[0])) / at.scale).round() as i32));
    }
    if on(at.pause) {
        return Some(Hit::Pause);
    }
    at.jobs.iter().position(|&job| on(job)).map(|n| Hit::Job(n as i32))
}

/// A box whose sides fall between screen pixels.
fn fill(s: &mut Sheet, x: f64, y: f64, w: f64, h: f64, rgb: u32) {
    let [left, top, right, bottom] = [x, y, x + w, y + h].map(|v| (v + 0.5).floor() as i32);
    s.fill([left, top, right - left, bottom - top], rgb);
}

/// The ground, each run of one colour as one box.
fn ground(s: &mut Sheet, g: &Ground, [left, top, w, h]: Rect) {
    s.fill([left, top, w, h], AIR);
    let colour = |at: usize, bit: usize| {
        let [a, b, c] = [0, 1, 2].map(|plane| usize::from(g.planes[plane * PLANE_BYTES + at] >> bit & 1));
        a << 2 | b << 1 | c
    };
    // The first screen pixel that shows pixel `n` of `of` in a length of `size`.
    let first = |n: i32, of: i32, size: i32| (n * size + of - 1) / of;
    for row in 0..LEVEL_H {
        let (y, tall) = (first(row, LEVEL_H, h), first(row + 1, LEVEL_H, h) - first(row, LEVEL_H, h));
        let line = (row * LEVEL_W / 8) as usize;
        let (mut from, mut was) = (0, 0);
        for col in 0..=LEVEL_W {
            let now = if col < LEVEL_W { colour(line + col as usize / 8, 7 - col as usize % 8) } else { 0 };
            if now != was {
                if was != 0 {
                    let x = first(from, LEVEL_W, w);
                    s.fill([left + x, top + y, first(col, LEVEL_W, w) - x, tall], g.colours[was]);
                }
                (from, was) = (col, now);
            }
        }
    }
}

/// The level: ground, ways in and out, every lemming, and the part the game shows in a white frame.
fn draw_map(s: &mut Sheet, v: &LevelView, at: &Layout, g: &Ground) {
    let (map, k, word) = (at.map, at.scale, at.word);
    ground(s, g, map);
    let [left, top, wide, high] = map.map(f64::from);
    let x = |x: i32| left + f64::from(x) * k;
    let y = |y: i32| top + f64::from(y) * k;
    let sign = |s: &mut Sheet, words: &str, p: Place, rgb| {
        let w = f64::from(width(words, 1) * word + 4 * word);
        let h = f64::from((SMALL_HIGH + 4) * word);
        // Above the place, or beside it where the level's top is near: never under it, where the lemmings are.
        let above = y(p.y - 20) - h >= top;
        let beside = if x(p.x + 16) + w <= left + wide { x(p.x + 16) } else { x(p.x - 16) - w };
        let sx = if above { (x(p.x) - w / 2.0).min(left + wide - w).max(left) } else { beside };
        let sy = if above { y(p.y - 20) - h } else { top };
        fill(s, sx, sy, w, h, rgb);
        s.text(words, sx.round() as i32 + 2 * word, sy.round() as i32 + 2 * word, word, 0);
    };
    for &p in &v.ins {
        fill(s, x(p.x - 12), y(p.y - 14), 24.0 * k, 4.0 * k, CHOSEN);
        fill(s, x(p.x - 12), y(p.y - 10), 3.0 * k, 8.0 * k, CHOSEN);
        fill(s, x(p.x + 9), y(p.y - 10), 3.0 * k, 8.0 * k, CHOSEN);
        sign(s, "In", p, CHOSEN);
    }
    for &p in &v.outs {
        fill(s, x(p.x - 8), y(p.y - 16), 16.0 * k, 16.0 * k, GOOD);
        fill(s, x(p.x - 5), y(p.y - 13), 10.0 * k, 13.0 * k, AIR);
        sign(s, "Exit", p, GOOD);
    }
    for l in v.lemmings.chunks_exact(3) {
        let (lx, ly, kind) = (l[0], l[1], l[2]);
        fill(s, x(lx - 2), y(ly - 9), 4.0 * k, 3.0 * k, HAIR);
        fill(s, x(lx - 2), y(ly - 6), 4.0 * k, 2.0 * k, SKIN);
        let body = match kind {
            2 => 0xff4040,
            1 => WARN,
            _ => BODY,
        };
        fill(s, x(lx - 2), y(ly - 4), 4.0 * k, 4.0 * k, body);
    }
    let shown = [x(v.view).round() as i32, map[1], (f64::from(VIEW_W) * k).round() as i32, high as i32];
    s.frame(shown, ((f64::from(word) / 2.0).round() as i32).max(2), TEXT);
}

fn draw_figures(s: &mut Sheet, v: &LevelView, at: &Layout) {
    let Layout { word, figure, .. } = *at;
    let two = |s: &mut Sheet, b: Rect, name: &str, value: &str, name_rgb, rgb| {
        let gap = (f64::from(word) * 1.5).round() as i32;
        let top = b[1] + ((b[3] - (word + figure) * SMALL_HIGH - gap) >> 1);
        s.centred(name, b, top, word, name_rgb);
        s.centred(value, b, top + word * SMALL_HIGH + gap, figure, rgb);
    };
    let hurry = v.minutes == 0 && v.seconds < HURRY_SECONDS;
    let values = [
        ("Out", v.out.to_string(), TEXT),
        ("Saved", format!("{}%", v.saved_percent), if v.saved_percent >= v.needed_percent { GOOD } else { TEXT }),
        ("Need", format!("{}%", v.needed_percent), TEXT),
        ("Time", format!("{}:{:02}", v.minutes, v.seconds), if hurry { WARN } else { TEXT }),
    ];
    for (b, (name, value, rgb)) in at.figures.into_iter().zip(values) {
        two(s, b, name, &value, TEXT, rgb);
    }
    let thick = ((f64::from(word) / 2.0).round() as i32).max(2);
    let pause = at.pause;
    s.fill(pause, if v.paused { CHOSEN_BOX } else { BOX });
    s.frame(pause, thick, if v.paused { CHOSEN } else { LINE });
    let words = if v.paused { "Go on" } else { "Pause" };
    s.centred(words, pause, pause[1] + ((pause[3] - SMALL_HIGH * word) >> 1), word, if v.paused { CHOSEN } else { TEXT });
    for (i, (&b, name)) in at.jobs.iter().zip(JOBS).enumerate() {
        let (chosen, left) = (i as i32 == v.job, v.counts[i]);
        s.fill(b, if chosen { CHOSEN_BOX } else if left != 0 { BOX } else { BACK });
        s.frame(b, if chosen { thick * 2 } else { thick }, if chosen { CHOSEN } else { LINE });
        let rgb = if chosen { CHOSEN } else if left != 0 { TEXT } else { NONE };
        two(s, b, name, &left.to_string(), rgb, rgb);
    }
}

pub struct LevelPages {
    watched: Watched<Reader>,
    /// The size of the drawing and its layout unit, as last drawn, for the taps.
    drawn: Rc<Cell<(i32, i32, f32)>>,
    asked: Option<Wish>,
}

#[derive(Clone, PartialEq)]
pub struct Level;

impl LevelPages {
    pub fn new() -> Self {
        LevelPages { watched: Watched::new(Reader::default()), drawn: Rc::default(), asked: None }
    }

    fn layout(&self) -> Layout {
        let (w, h, unit) = self.drawn.get();
        layout(w, h, unit)
    }

    /// What the page was last drawn from.
    pub fn seen(&self) -> Option<&Seen> {
        self.watched.seen()
    }

    fn press(&mut self, what: &'static str, number: i32) {
        self.asked = Some(Wish::Press { what, numbers: [number, 0] });
    }
}

impl Game for LevelPages {
    type Ask = Level;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.0], look: &[] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("level", "Level")]
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut Page<'a, Act<Level>>) {
        let seen = self.watched.seen().and_then(|seen| seen.level.as_ref().zip(seen.ground.as_ref()));
        let Some((level, ground)) = seen else {
            p.say("div", &["note"], "The level shows here while you play a one-player level.");
            return;
        };
        let (drawn, unit) = (self.drawn.clone(), room.unit);
        p.grip(&["level"], Act::Do(Level), move |pen| {
            let mut s = Sheet::new(pen, BACK);
            drawn.set((s.w, s.h, unit));
            let at = layout(s.w, s.h, unit);
            draw_figures(&mut s, level, &at);
            draw_map(&mut s, level, &at, ground);
        });
    }

    fn ask(&mut self, _ask: Level, _kept: &mut Kept) -> Option<&'static str> {
        None
    }

    fn tapped(&mut self, _ask: Level, tap: Tap, _kept: &mut Kept) -> Option<&'static str> {
        match hit(&self.layout(), tap.at[0], tap.at[1]) {
            Some(Hit::Job(job)) => self.press("job", job),
            Some(Hit::Pause) => self.press("pause", 0),
            Some(Hit::Look(x)) => self.press("look", x),
            None => {}
        }
        None
    }

    fn moved(&mut self, _ask: Level, gesture: Gesture, _now: f64) {
        let at = [gesture.at[0] + gesture.by[0], gesture.at[1] + gesture.by[1]];
        if let Some(Hit::Look(x)) = hit(&self.layout(), at[0], at[1]) {
            self.press("look", x);
        }
    }

    fn wish(&mut self) -> Option<Wish> {
        self.asked.take()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn taps_find_the_job_the_pause_and_the_level() {
        let at = layout(1280, 960, 8.13);
        let middle = |[x, y, w, h]: Rect| ((x + w / 2) as f32, (y + h / 2) as f32);
        for (n, job) in at.jobs.into_iter().enumerate() {
            let (x, y) = middle(job);
            assert_eq!(hit(&at, x, y), Some(Hit::Job(n as i32)));
        }
        let (x, y) = middle(at.pause);
        assert_eq!(hit(&at, x, y), Some(Hit::Pause));
        let (x, y) = middle(at.map);
        assert!(matches!(hit(&at, x, y), Some(Hit::Look(254..=258))));
    }
}
