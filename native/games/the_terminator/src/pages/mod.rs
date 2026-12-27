// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of The Terminator: a map of the stage in its own tiles, with what the stage wants next on request.
//! A long stage has a strip with all of it over the part round the player.

use crate::stage::{number, paused, same_code, scenery, used_columns, Place, HEIGHT};
use crate::status::Reader;
use crate::wideview::{plane_word, shows_stage};
use mdpages::artmap::{Builder, Facts, Pace, Picture};
use mdpages::map::{At, Folding, Follow, Map, MapView, Open};
use mdpages::ui::{Colour, Gesture, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wanted};
use shared::watched::Watched;

const STYLE: &str = "
.tt { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5.4); line-height: 1.15; color: #fff; }
.tt .strip { height: calc(var(--mm) * 23); width: 100%; border-bottom: 2px solid #6f8f97; }
.tt .room { flex: 1; min-height: 0; width: 100%; }
.tt .row { display: flex; align-items: center; justify-content: space-between; gap: .6em; min-height: calc(var(--mm) * 15); padding: calc(var(--mm) * 1) .3em; }
.tt .goal { color: #5dff8a; }
.tt .tap { min-height: calc(var(--mm) * 12); padding: 0 .8em; font-weight: bold; background: #7a1f1a; border: 2px solid #ffb9a8; border-radius: .4em; }
.tt .tap.on { background: #1c4a2c; border-color: #5dff8a; }
.tt-wait { padding: 1em; font-size: calc(var(--mm) * 5.4); color: #fff; }
";

/// What can be pressed: the map itself (dragged), and the button for the goal.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    Show,
}

/// The map's own letters in millimetres: Size 4 on a handheld's second screen.
const LETTER: f32 = 5.2;
/// The stages as the game's story names them.
const STAGES: [&str; 6] = ["Los Angeles, 2029", "Los Angeles, 1984", "Los Angeles, 1984", "TechNoir", "Police station", "Factory"];
const YOU: Colour = [0xff, 0x4a, 0x3d, 255];
const GOAL: Colour = [0x5d, 0xff, 0x8a, 255];
const SUPPLY: Colour = [0xff, 0xe2, 0x5b, 255];
const BLACK: Colour = [0, 0, 0, 255];
const WHITE: Colour = [255, 255, 255, 255];

/// A tile without a see-through pixel.
fn solid(vram: &[u8], tile: usize) -> bool {
    vram[tile * 32..tile * 32 + 32].iter().all(|&two| two & 15 != 0 && two >> 4 != 0)
}

/// The stage's ground in the game's own tiles. The far layer moves at half the speed: it stands behind the ground here as
/// it does at the start of a stage, and is left out where nobody could see it, which keeps the picture small.
#[derive(Default)]
struct Ground {
    known: Option<bool>,
}

impl Ground {
    fn known(&mut self, c: &Console) -> bool {
        *self.known.get_or_insert_with(|| same_code(c.rom))
    }
}

impl Facts for Ground {
    fn key(&mut self, c: &Console) -> String {
        number(c.ram).map_or(String::new(), |stage| format!("stage {stage}"))
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        let columns = if self.known(c) && number(c.ram).is_some() { used_columns(c.ram) } else { 0 };
        (columns > 0).then_some([columns as usize * 8, HEIGHT as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        self.known(c) && c.vdp.reg[1] & 0x40 != 0 && !paused(c.ram) && shows_stage(c.ram, c.vdp)
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        let near = scenery(c.ram, x, y);
        if layer == 0 {
            return near as u16;
        }
        let far = plane_word(c.vdp, 1, x, y);
        let seen = far & 0x8000 != 0 || !solid(&c.vdp.vram[..], (near & 0x7ff) as usize);
        if seen {
            far as u16
        } else {
            0
        }
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    map: Builder<Ground>,
    view: MapView,
    /// Whether a stage is on the screen now, or paused.
    under_way: bool,
    /// The player has asked for the goal.
    show: bool,
}

type P<'a> = Page<'a, Act<Ask>>;

/// What the program before this one kept: one byte for the goal's button.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if record("goal-shown").is_some_and(|bytes| bytes.first() == Some(&1)) {
        kept.fill("goal", "on");
    }
}

/// A dot with a black edge.
fn dot(pen: &mut Pen, [x, y]: [f32; 2], r: f32, colour: Colour) {
    pen.circle(x, y, r + 2.0, 0.0, BLACK);
    pen.circle(x, y, r, 0.0, colour);
}

/// The player, and once asked for the goal and what can be picked up; the last lies on top.
fn marked(at: &Place, show: bool) -> Vec<([f32; 2], Colour, &'static str)> {
    let you = ([at.x as f32, at.y as f32], YOU, "");
    if !show {
        return vec![you];
    }
    let mut all: Vec<_> = at.supplies.iter().map(|s| ([s.x as f32, s.y as f32], SUPPLY, s.what)).collect();
    all.push(([at.goal.x as f32, at.goal.y as f32], GOAL, "Goal"));
    all.push(you);
    all
}

/// The marks on the part round the player. The goal past its edge stands at the edge, with an arrow towards it.
fn on_map(pen: &mut Pen, at: &At, place: &Place, show: bool, unit: f32) {
    let size = LETTER * unit;
    at.frame(pen, [place.screen_x as f32, place.screen_y as f32, 320.0, 224.0], 2.0, WHITE);
    for (point, colour, words) in marked(place, show) {
        let [px, y] = at.to(point);
        let out = match () {
            _ if px < 0.0 => -1.0,
            _ if px > pen.width => 1.0,
            _ => 0.0,
        };
        if out != 0.0 && colour != GOAL {
            continue;
        }
        let x = px.clamp(size * 0.6, (pen.width - size * 0.6).max(size * 0.6));
        if out == 0.0 {
            dot(pen, [x, y], size * if words.is_empty() { 0.42 } else { 0.35 }, colour);
        }
        if words.is_empty() {
            continue;
        }
        let wide = pen.width_of(words, size);
        let arrow = if out != 0.0 { size } else { 0.0 };
        let left = (x - wide / 2.0).clamp(4.0 + arrow, (pen.width - wide - 4.0 - arrow).max(4.0 + arrow));
        let base = y - size * if out != 0.0 { -0.35 } else { 0.6 };
        for (dx, dy) in [(-2.0, 0.0), (2.0, 0.0), (0.0, -2.0), (0.0, 2.0)] {
            pen.text(words, left + dx, base + dy, size, BLACK);
        }
        pen.text(words, left, base, size, colour);
        if out != 0.0 {
            let tip = if out < 0.0 { left - size * 0.9 } else { left + wide + size * 0.9 };
            let back = tip - out * size * 0.6;
            let middle = base - size * 0.35;
            pen.polygon(&[[tip, middle], [back, middle - size * 0.4], [back, middle + size * 0.4]], colour);
        }
    }
}

/// The whole stage across the page, with the screen's frame and the marks.
fn strip(pen: &mut Pen, picture: &Picture, place: &Place, show: bool, unit: f32) {
    let [w, h] = [picture.land.width() as f32, picture.land.height() as f32];
    let scale = (pen.width / w).min(pen.height / h);
    let (left, top) = ((pen.width - w * scale) / 2.0, (pen.height - h * scale) / 2.0);
    pen.land(&picture.land, None, [left, top, w * scale, h * scale], BLACK);
    let to = |x: f32, y: f32| [left + x * scale, top + y * scale];
    let [x, y] = to(place.screen_x as f32, place.screen_y as f32);
    let (wide, high) = (320.0 * scale, 224.0 * scale);
    for [x, y, w, h] in [[x, y, wide, 2.0], [x, y + high, wide, 2.0], [x, y, 2.0, high], [x + wide, y, 2.0, high]] {
        pen.fill(x, y, w, h, WHITE);
    }
    for ([x, y], colour, _) in marked(place, show) {
        dot(pen, to(x, y), unit, colour);
    }
}

impl Pages {
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader::default()),
            map: Builder::new(Ground::default(), Pace::default(), run),
            view: MapView::new(ratio),
            under_way: false,
            show: kept.is_on("goal", false),
        }
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.4, 6.75], look: &[] };
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.map.after_frame(c);
        // The map stays up through a pause: that is when it is looked at most.
        self.under_way = paused(c.ram) || (c.vdp.reg[1] & 0x40 != 0 && shows_stage(c.ram, c.vdp));
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn wanted(&self) -> Option<Wanted> {
        None
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(place) = self.watched.seen().and_then(|v| v.at.as_ref()).filter(|_| self.under_way) else {
            return p.say("div", &["tt-wait"], "The map shows once a stage is under way.");
        };
        let key = format!("stage {}", place.stage);
        let Some(made) = self.map.picture().filter(|made| made.key.split('#').next() == Some(&key)) else {
            return p.say("div", &["tt-wait"], "Drawing the stage\u{2026}");
        };
        let (show, unit) = (self.show, room.unit);
        p.el("div", &["tt"], |p| {
            // A stage short enough to be nearly all in the big part needs no strip.
            if made.land.height() * 5 < made.land.width() {
                p.drawing(&["strip"], move |pen| strip(pen, made, place, show, unit));
            }
            p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                // As high as the page has room for, following the player.
                let fill = (pen.width / made.land.width() as f32).max(pen.height / made.land.height() as f32);
                let target = Some([place.x as f32, place.y as f32]);
                let map = Map { follow: Follow::After(4.0), fold: Folding::No, ..Map::new(&made.key, &made.land, target, Open::At(fill)) };
                self.view.draw(pen, room.now, &map, |pen, at| on_map(pen, at, place, show, unit));
            });
            p.el("div", &["row"], |p| {
                let words = if show { place.goal.what } else { STAGES[place.stage as usize] };
                p.say("div", if show { &["goal"] } else { &[] }, words);
                let classes: &[&str] = if show { &["tap", "on"] } else { &["tap"] };
                p.button(classes, Act::Do(Ask::Show), |p| p.text(if show { "Hide the goal" } else { "Show the goal" }));
            });
        });
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Show {
            self.show = !self.show;
            kept.turn("goal", self.show);
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.map.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
