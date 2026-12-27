// SPDX-License-Identifier: GPL-3.0-only
//! The second screen, in plain pixels: figures and three buttons along the top, the whole level as the game has it now,
//! a line on what the chosen skill does, and a button a skill.

use crate::level::*;
use crate::skills::{skill, LIST};
use mdpages::sheet::{fitting, width, Rect, Sheet};
use mdpages::ui::{small_width, Gesture, Page, PictureId, Tap, SMALL_HIGH};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Shelf, Style, Wish};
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
const EDGE: u32 = 0x000000;
const HAIR: u32 = 0x20c020;
const BODY: u32 = 0x5a7aff;
const SKIN: u32 = 0xffe0d0;
/// The signs of the game's bar that are buttons here.
const SIGNS: [&str; 3] = ["pause", "fast", "fan"];
/// Under this much time left the clock changes colour.
const HURRY_SECONDS: i32 = 30;

const STYLE: &str = "
.level { width: 100%; height: 100%; }
.note { display: flex; align-items: center; justify-content: center; height: 100%; text-align: center; font-size: calc(var(--mm) * 5.2); line-height: 1.4; }
";

/// Where everything goes, in screen pixels.
#[derive(Clone, Debug)]
pub struct Layout {
    /// Screen pixels to a pixel of the letters, for words, for the names on the buttons and for figures.
    word: i32,
    name: i32,
    figure: i32,
    map: Rect,
    /// Screen pixels to a level pixel, and the part of the level shown.
    scale: f64,
    part: Rect,
    figures: [Rect; 4],
    signs: [Rect; 3],
    line: Rect,
    skills: Vec<Rect>,
}

/// How many places of the bar the level uses, the last filled one counting: the others get no room.
fn places_of(v: &LevelView) -> usize {
    1 + v.kinds.iter().rposition(|&kind| kind != 0).unwrap_or(0)
}

/// `unit` is a layout unit in screen pixels, `places` how many skills there are room for.
pub fn layout(w: i32, h: i32, unit: f32, part: Rect, places: usize) -> Layout {
    let unit = f64::from(unit);
    let round = |v: f64| v.round() as i32;
    let pad = round(unit).max(2);
    let (word, figure) = (round(unit * 0.56).max(1), round(unit * 0.85).max(1));
    let tall = pad * 2 + (word + figure) * SMALL_HIGH + round(f64::from(pad) / 2.0);
    let longest = LIST.iter().map(|s| small_width(s.0)).max().unwrap_or(1);
    let fits = |across: i32| ((w - pad * (across + 1)) / across - pad).div_euclid(longest);
    let across = if fits(4) >= round(unit * 0.48).max(1) { 4 } else { 2 };
    let name = word.min(fits(across)).max(1);
    let rows = (places as i32 + across - 1) / across;
    let line_high = SMALL_HIGH * word + pad * 2;
    let scale = (f64::from(w) / f64::from(part[2]))
        .min(f64::from(h - tall - line_high - rows * (tall + pad)) / f64::from(part[3]))
        .max(0.25);
    let (mw, mh) = (round(f64::from(part[2]) * scale), round(f64::from(part[3]) * scale));
    let map = [(w - mw) >> 1, tall, mw, mh];
    let wide = w / 7;
    let line = [0, tall + mh, w, line_high];
    let top = line[1] + line[3];
    let each = (w - pad * (across + 1)) / across;
    let high = round(unit * 20.0).min((h - top - pad * rows).div_euclid(rows)).max(tall - pad);
    Layout {
        word,
        name,
        figure,
        map,
        scale,
        part,
        figures: std::array::from_fn(|i| [i as i32 * wide, 0, wide, tall]),
        signs: std::array::from_fn(|i| [(4 + i as i32) * wide + (pad >> 1), pad >> 1, wide - pad, tall - pad]),
        line,
        skills: (0..places as i32).map(|i| [pad + i % across * (each + pad), top + i / across * (high + pad), each, high]).collect(),
    }
}

/// What a tap at a place of the page asks for.
#[derive(Debug, PartialEq)]
pub enum Hit {
    Skill(i32),
    Sign(&'static str),
    /// A place of the level.
    Look(i32, i32),
}

pub fn hit(at: &Layout, x: f32, y: f32) -> Option<Hit> {
    let on = |[left, top, w, h]: Rect| x >= left as f32 && x < (left + w) as f32 && y >= top as f32 && y < (top + h) as f32;
    if on(at.map) {
        let place = |v: f32, from: i32, part: i32| (f64::from(part) + (f64::from(v) - f64::from(from)) / at.scale).round() as i32;
        return Some(Hit::Look(place(x, at.map[0], at.part[0]), place(y, at.map[1], at.part[1])));
    }
    if let Some(sign) = at.signs.iter().position(|&b| on(b)) {
        return Some(Hit::Sign(SIGNS[sign]));
    }
    at.skills.iter().position(|&b| on(b)).map(|n| Hit::Skill(n as i32))
}

/// The line under the level.
fn line_of(v: &LevelView) -> &'static str {
    if v.aim {
        "Tap the game's picture where to shoot."
    } else if v.fan {
        "The fan blows where you touch the game."
    } else {
        v.kinds.get(v.skill as usize).and_then(|&kind| skill(kind)).map_or("", |s| s.1)
    }
}

/// A box whose sides fall between screen pixels.
fn fill(s: &mut Sheet, x: f64, y: f64, w: f64, h: f64, rgb: u32) {
    let [left, top, right, bottom] = [x, y, x + w, y + h].map(|v| (v + 0.5).floor() as i32);
    s.fill([left, top, right - left, bottom - top], rgb);
}

/// The level: the ground, every lemming, ways in and out, and the part the game shows in a white frame.
fn draw_map(s: &mut Sheet, v: &LevelView, at: &Layout) {
    let (map, k, word) = (at.map, at.scale, at.word);
    let [left, top, wide, high] = map.map(f64::from);
    let [part_x, part_y, part_w, part_h] = at.part;
    let x = |x: i32| left + f64::from(x - part_x) * k;
    let y = |y: i32| top + f64::from(y - part_y) * k;
    let sign = |s: &mut Sheet, words: &str, rgb, place: &dyn Fn(f64) -> (f64, f64)| {
        let w = f64::from(width(words, word) + 4 * word);
        let h = f64::from((SMALL_HIGH + 4) * word);
        let to = place(h);
        let within = |n: f64, size: f64, from: f64, room: f64| n.min(from + room - size).max(from).round() as i32;
        let (sx, sy) = (within(to.0 - w / 2.0, w, left, wide), within(to.1, h, top, high));
        s.fill([sx, sy, w as i32, h as i32], rgb);
        s.text(words, sx + 2 * word, sy + 2 * word, word, 0);
    };
    // Above the doors, or beside one at the level's top: under them is where the lemmings are. Gone once the last is out.
    for &p in v.ins.iter().filter(|_| v.to_come != 0) {
        sign(s, "In", CHOSEN, &|h| {
            let above = y(p.y - 9) - h;
            if above >= top {
                return (x(p.x), above);
            }
            let right = p.x < part_x + part_w - 80;
            (x(p.x + if right { 26 } else { -26 }) + if right { h } else { -h }, top)
        });
    }
    for &p in &v.outs {
        sign(s, "Exit", GOOD, &|h| (x(p.x), y(p.y - 46) - h));
    }
    for l in v.lemmings.chunks_exact(2) {
        let (lx, ly) = (l[0] + 2, l[1]);
        if lx < part_x + 3 || lx > part_x + part_w - 3 || ly < part_y + 10 || ly > part_y + part_h - 1 {
            continue;
        }
        // A dark edge, so that one is seen before any ground.
        fill(s, x(lx - 3), y(ly - 10), 6.0 * k, 11.0 * k, EDGE);
        fill(s, x(lx - 2), y(ly - 9), 4.0 * k, 3.0 * k, HAIR);
        fill(s, x(lx - 2), y(ly - 6), 4.0 * k, 2.0 * k, SKIN);
        fill(s, x(lx - 2), y(ly - 4), 4.0 * k, 4.0 * k, BODY);
    }
    let (x0, y0) = (x(v.view.x).max(left), y(v.view.y).max(top));
    let (x1, y1) = (x(v.view.x + VIEW_W).min(left + wide), y(v.view.y + VIEW_H).min(top + high));
    let shown = [x0, y0, x1 - x0, y1 - y0].map(|v| v.round() as i32);
    s.frame(shown, ((f64::from(word) / 2.0).round() as i32).max(2), TEXT);
}

fn draw_figures(s: &mut Sheet, v: &LevelView, at: &Layout) {
    let Layout { word, name, figure, line, .. } = *at;
    let two = |s: &mut Sheet, b: Rect, words: &str, k: i32, value: &str, word_rgb, rgb| {
        let gap = (f64::from(word) * 1.5).round() as i32;
        let top = b[1] + ((b[3] - (k + figure) * SMALL_HIGH - gap) >> 1);
        s.centred(words, b, top, k, word_rgb);
        s.centred(value, b, top + k * SMALL_HIGH + gap, figure, rgb);
    };
    let hurry = v.minutes == 0 && v.seconds < HURRY_SECONDS;
    let values = [
        ("Out", v.out.to_string(), TEXT),
        ("Coming", v.to_come.to_string(), TEXT),
        ("Saved", v.saved.to_string(), if v.saved != 0 { GOOD } else { TEXT }),
        ("Time", format!("{}:{:02}", v.minutes, v.seconds), if hurry { WARN } else { TEXT }),
    ];
    for (b, (words, value, rgb)) in at.figures.into_iter().zip(values) {
        two(s, b, words, word, &value, TEXT, rgb);
    }
    let thick = ((f64::from(word) / 2.0).round() as i32).max(2);
    let signs = [(if v.paused { "Go on" } else { "Pause" }, v.paused), ("Fast", v.fast), ("Fan", v.fan)];
    for (b, (words, on)) in at.signs.into_iter().zip(signs) {
        s.fill(b, if on { CHOSEN_BOX } else { BOX });
        s.frame(b, thick, if on { CHOSEN } else { LINE });
        s.centred(words, b, b[1] + ((b[3] - SMALL_HIGH * word) >> 1), word, if on { CHOSEN } else { TEXT });
    }
    let words = line_of(v);
    let fits = fitting(words, line[2], word);
    s.centred(words, line, line[1] + ((line[3] - SMALL_HIGH * fits) >> 1), fits, CHOSEN);
    for (i, &b) in at.skills.iter().enumerate() {
        let Some((title, _)) = v.kinds.get(i).and_then(|&kind| skill(kind)) else { continue };
        let (chosen, left) = (i as i32 == v.skill && !v.fan, v.counts[i]);
        s.fill(b, if chosen { CHOSEN_BOX } else if left != 0 { BOX } else { BACK });
        s.frame(b, if chosen { thick * 2 } else { thick }, if chosen { CHOSEN } else { LINE });
        let rgb = if chosen { CHOSEN } else if left != 0 { TEXT } else { NONE };
        two(s, b, title, name, &left.to_string(), rgb, rgb);
    }
}

/// The colour of a dot of a block's picture.
fn dot(block: &[u8], colours: &[u32], x: usize, y: usize) -> [u8; 4] {
    // Two halves of 8 x 8, the left one first; two dots a byte.
    let two = block[(x & 8) * 4 + y * 4 + (x & 7) / 2];
    let c = colours[usize::from(if x & 1 != 0 { two & 15 } else { two >> 4 })];
    [(c >> 16) as u8, (c >> 8) as u8, c as u8, 255]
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

    fn level(&self) -> Option<(&LevelView, &Ground)> {
        self.watched.seen().and_then(|seen| seen.level.as_ref().zip(seen.ground.as_deref()))
    }

    /// The layout of the page as last drawn.
    fn layout(&self) -> Option<Layout> {
        let (level, g) = self.level()?;
        let (w, h, unit) = self.drawn.get();
        Some(layout(w, h, unit, part_of(g), places_of(level)))
    }

    /// What the page was last drawn from.
    pub fn seen(&self) -> Option<&Seen> {
        self.watched.seen()
    }

    fn press(&mut self, what: &'static str, numbers: [i32; 2]) {
        self.asked = Some(Wish::Press { what, numbers });
    }

    fn hit(&mut self, at: [f32; 2]) -> Option<Hit> {
        hit(&self.layout()?, at[0], at[1])
    }
}

fn part_of(g: &Ground) -> Rect {
    [g.x, g.y, g.columns * BLOCK_W, g.rows * BLOCK_H]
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

    fn pictures(&self, shelf: &mut Shelf<Level>) {
        let Some((_, g)) = self.level() else { return };
        for (name, block) in g.names.iter().zip(g.pictures.chunks_exact(BLOCK_BYTES)) {
            shelf.add(name, BLOCK_W as usize, BLOCK_H as usize, |x, y| dot(block, &g.colours, x, y));
        }
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut Page<'a, Act<Level>>) {
        let Some((level, g)) = self.level() else {
            p.say("div", &["note"], "The level shows here while you play one.");
            return;
        };
        let pictures: Vec<Option<PictureId>> = g.names.iter().map(|name| room.picture(name)).collect();
        let (drawn, unit) = (self.drawn.clone(), room.unit);
        p.grip(&["level"], Act::Do(Level), move |pen| {
            let (w, h) = (pen.width as i32, pen.height as i32);
            drawn.set((w, h, unit));
            let at = layout(w, h, unit, part_of(g), places_of(level));
            draw_figures(&mut Sheet::new(pen, BACK), level, &at);
            let [left, top, ..] = at.map.map(f64::from);
            let edge = |from: f64, level: i32| (from + f64::from(level) * at.scale).round() as f32;
            for (n, &block) in g.blocks.iter().enumerate() {
                let (column, row) = (n as i32 % g.columns, n as i32 / g.columns);
                let (x, y) = (edge(left, column * BLOCK_W), edge(top, row * BLOCK_H));
                if let Some(Some(picture)) = pictures.get(usize::from(block)) {
                    pen.picture(*picture, x, y, edge(left, (column + 1) * BLOCK_W) - x, edge(top, (row + 1) * BLOCK_H) - y);
                }
            }
            draw_map(&mut Sheet::over(pen), level, &at);
        });
    }

    fn ask(&mut self, _ask: Level, _kept: &mut Kept) -> Option<&'static str> {
        None
    }

    fn tapped(&mut self, _ask: Level, tap: Tap, _kept: &mut Kept) -> Option<&'static str> {
        match self.hit(tap.at) {
            Some(Hit::Skill(place)) => self.press("skill", [place, 0]),
            Some(Hit::Sign(sign)) => self.press(sign, [0, 0]),
            Some(Hit::Look(x, y)) => self.press("look", [x, y]),
            None => {}
        }
        None
    }

    fn moved(&mut self, _ask: Level, gesture: Gesture, _now: f64) {
        if let Some(Hit::Look(x, y)) = self.hit([gesture.at[0] + gesture.by[0], gesture.at[1] + gesture.by[1]]) {
            self.press("look", [x, y]);
        }
    }

    fn wish(&mut self) -> Option<Wish> {
        self.asked.take()
    }
}
