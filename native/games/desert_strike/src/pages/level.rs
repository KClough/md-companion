// SPDX-License-Identifier: GPL-3.0-only
//! The level's map with the figures the pause screen's frame shows, and a key whose lines show and hide their marks.

use super::picture::SCALE;
use super::{marks, Ask, Of, Sight, KEEP_KEY, P, ZONE_KEY};
use crate::facts::Figure;
use crate::map::{Kind, SQUARE};
use crate::status::StatusView;
use crate::tactics::Tactics;
use mdpages::map::{At, Follow, Map, Open, Point};
use mdpages::signs::arrow;
use mdpages::ui::{when, Own, Pen};
use mdpages::Act;
use shared::marks::mark;
use std::collections::HashSet;

/// Seconds after a touch until the map follows the helicopter again.
const HOLD: f64 = 5.0;
/// Below this many units a page is a side column: the figures go over the whole width, and names over their states.
pub const NARROW: f32 = 100.0;
/// The height of a row of the key where all fit, and the least, in units.
const ROW: f32 = 10.0;
const LEAST: f32 = 7.0;
/// Units the row of buttons and the margins take from the key.
const BELOW: f32 = 13.5;

/// How many rows a column has for the longest list, and their height: as many as it is long, each `most` high or as low as
/// `least`; what does not fit goes on in another column.
pub fn fit_rows(longest: usize, room: f32, most: f32, least: f32, gap: f32) -> (usize, f32) {
    let fit = ((room + gap) / (least + gap)).max(1.0) as usize;
    let rows = longest.min(fit).max(1);
    (rows, ((room + gap) / rows as f32 - gap).min(most).floor())
}

pub fn figure(p: &mut P, label: &str, value: &str, low: i32) {
    p.el("span", &["figure"], |p| {
        p.text(&format!("{label} "));
        p.say("b", &[when(low == 1, "low1"), when(low == 2, "low2")], value);
    });
}

/// Minutes and seconds.
fn clock(seconds: i32) -> String {
    format!("{}:{:02}", seconds / 60, seconds % 60)
}

/// The figures that the tables add, with 1 or 2 for one that runs low.
fn more(t: &Tactics) -> Vec<(&'static str, String, i32)> {
    let mut out = Vec::new();
    if t.on {
        if t.fuel_for >= 0 {
            out.push(("Lasts", clock(t.fuel_for), t.fuel_low));
        }
        out.extend(t.fuel.as_ref().map(|way| ("Drum", clock(way.seconds), t.fuel_low)));
        out.extend(t.landing.as_ref().map(|way| ("Landing", clock(way.seconds), 0)));
        let near = t.near.as_ref().filter(|n| n.last <= 8);
        out.extend(near.map(|n| ("Hits left", n.last.to_string(), if n.last <= 3 { 2 } else { 1 })));
    }
    out
}

/// The supplies, the rounds, and what the tables add, a line each. Gives the number of lines.
fn strip(p: &mut P, s: &StatusView, t: &Tactics) {
    p.el("div", &["strip"], |p| {
        if !s.on {
            return p.say("div", &["line"], "Press Start to begin a campaign");
        }
        p.el("div", &["line"], |p| {
            figure(p, "Fuel", &s.fuel.to_string(), s.level(Figure::Fuel));
            figure(p, "Armour", &s.armour.to_string(), s.level(Figure::Armour));
            figure(p, "Load", &s.load.to_string(), 0);
            figure(p, "Lives", &s.lives.to_string(), 0);
        });
        if let (Some(guns), Some(hydras), Some(hellfires)) = (s.guns, s.hydras, s.hellfires) {
            p.el("div", &["line"], |p| {
                figure(p, "Guns", &guns.to_string(), s.level(Figure::Guns));
                figure(p, "Hydras", &hydras.to_string(), s.level(Figure::Hydras));
                figure(p, "Hellfires", &hellfires.to_string(), s.level(Figure::Hellfires));
            });
        }
        let more = more(t);
        if !more.is_empty() {
            p.el("div", &["line"], |p| more.iter().for_each(|(label, value, low)| figure(p, label, value, *low)));
        }
    });
}

/// The swatch of a line of the key: its mark as the map draws it, the largest filling the box.
pub fn swatch<'a, G: Of>(p: &mut P<'a>, s: Sight<'a, G>, line: usize) {
    p.drawing(&["swatch"], move |pen| {
        let Some(legend) = &s.views.map.legend else { return };
        let look = marks::look(legend, line);
        let across = ((pen.width - 2.0) * look.size / 2.6).round().max(4.0);
        mark(pen, look, [pen.width / 2.0, pen.height / 2.0], across, false);
    });
}

/// The key: a row for each kind of mark, all on one page. A press shows or hides that kind.
fn key<'a, G: Of>(p: &mut P<'a>, s: Sight<'a, G>, high: f32) {
    let t = &s.views.tactics;
    // Its key, its name and a line that has it.
    let mut kinds: Vec<(String, &str, Option<usize>)> = Vec::new();
    for (n, line) in s.views.map.legend.iter().flatten().enumerate().filter(|(_, l)| l.r#type != Kind::Structure) {
        let key = line.key();
        if kinds.iter().all(|k| k.0 != key) {
            kinds.push((key, if line.r#type == Kind::Goal { "Missions" } else { &line.name }, Some(n)));
        }
    }
    if !t.zones.is_empty() {
        kinds.push((ZONE_KEY.into(), "Danger zone", None));
    }
    if !t.keep.is_empty() {
        kinds.push((KEEP_KEY.into(), "Do not shoot", None));
    }
    let unit = s.room.unit;
    let (rows, row) = fit_rows(kinds.len(), high, ROW * unit, LEAST * unit, 0.3 * unit);
    p.el("div", &["sheet"], |p| {
        for column in kinds.chunks(rows) {
            p.el("div", &["col"], |p| {
                for (key, name, line) in column {
                    let off = !s.pages.shows(key);
                    let own = Own { height: Some(row), ..Own::default() };
                    p.press_sized("button", &[when(off, "off")], own, Act::Do(Ask::Hide(key.clone())), |p| {
                        match line {
                            Some(line) => swatch(p, s, *line),
                            None if key == ZONE_KEY => p.drawing(&["swatch"], |pen| pen.fill(0.0, 0.0, pen.width, pen.height, [0xc8, 0x32, 0x14, 255])),
                            None => p.drawing(&["swatch"], |pen| marks::keep(pen, [pen.width / 2.0, pen.height / 2.0], pen.width * 0.6)),
                        }
                        p.say("span", &[], name);
                    });
                }
            });
        }
    });
}

/// Draws the map into its room.
fn draw<G: Of>(pen: &mut Pen, s: Sight<G>) {
    let (map, tactics, pages) = (&s.views.map, &s.views.tactics, s.pages);
    let art = pages.picture.land(map.campaign).filter(|_| !pages.simple);
    // How many world pixels a dot of it has.
    let Some((land, dot)) = art.map(|land| (land, SCALE)).or(pages.flat.as_ref().map(|f| (&f.1, SQUARE))) else { return };
    let flat = dot == SQUARE;
    let key = format!("{} {dot}", map.campaign);
    let tenth = SQUARE / 10.0 / dot;
    let target = map.at.map(|at| [at.x as f32 * tenth, at.y as f32 * tenth]);
    let open = if flat { Open::Fit } else { Open::At(s.room.ratio) };
    let shown = Map { follow: Follow::After(HOLD), ..Map::new(&key, land, target, open) };
    let hides: HashSet<&str> = pages.hides.iter().map(|h| &h[..]).chain([Kind::Structure.name()]).collect();
    let marked = |pen: &mut Pen, at: &At| {
        let place = |x: i32, y: i32| -> Point { at.to([x as f32 * tenth, y as f32 * tenth]).map(f32::round) };
        // A mark is sized for 1.3 units a square until the map is pinched larger than that, then grows more slowly.
        let square = SQUARE / dot * at.scale[0];
        let unit = if flat { square } else { (square * 0.6).max(1.3 * s.room.unit) };
        marks::zones(pen, tactics, &place, &hides);
        marks::marks(pen, map, &place, &|size| (size * unit).round().max(5.0), &hides, pages.only);
        marks::over(pen, map, tactics, &place, unit * 1.6, &hides, pages.only);
        if let (Some(here), Some(target)) = (map.at, at.target) {
            let four = (square * 4.0).round().max(14.0);
            let long = if flat { four } else { four.clamp(5.0 * s.room.unit, 8.0 * s.room.unit) };
            // Its tip is at the helicopter.
            let (sin, cos) = (here.angle as f32).to_radians().sin_cos();
            let [x, y] = at.to(target);
            arrow(pen, [x - cos * long * 0.45, y - sin * long * 0.45], here.angle as f32, long);
        }
    };
    pages.view.draw(pen, s.room.now, &shown, marked);
    if pages.whole.take() {
        pages.view.zoom_to(true);
        pages.view.draw(pen, s.room.now, &shown, marked);
    }
}

pub fn level<'a, G: Of>(p: &mut P<'a>, s: Sight<'a, G>) {
    let (status, map, tactics) = (&s.views.status, &s.views.map, &s.views.tactics);
    let legend = map.legend.as_deref().unwrap_or_default();
    let open = s.pages.key && !legend.is_empty();
    let under = s.room.units() < NARROW;
    p.el("div", &["strike", when(under, "under")], |p| {
        if under {
            strip(p, status, tactics);
        }
        p.el("div", &["middle"], |p| {
            p.el("div", &["left"], |p| {
                if !under {
                    strip(p, status, tactics);
                }
                p.grip(&["room"], Act::Do(Ask::Map), move |pen| draw(pen, s));
            });
            if open {
                // In a narrow page three lines of figures, which may wrap, stand above it.
                let above = if under { 6.4 * 5.0 } else { 0.0 };
                key(p, s, s.room.height - (BELOW + above) * s.room.unit);
            }
        });
        p.el("div", &["bar"], |p| {
            if legend.is_empty() {
                return;
            }
            if open {
                p.button(&["wide"], Act::Do(Ask::Simple), |p| p.text(if s.pages.simple { "Simple" } else { "Game art" }));
            } else {
                let step = |p: &mut P, by: i32| p.button(&[], Act::Do(Ask::Step(by)), |p| p.ornament(&["sign"], move |pen| pen.arrow(by < 0)));
                step(p, -1);
                match s.pages.only.and_then(|n| legend.get(n)) {
                    Some(line) => p.button(&["wide on"], Act::Do(Ask::All), |p| {
                        let left = if line.total > 0 { format!(" {}/{}", line.left, line.total) } else { String::new() };
                        p.text(&(marks::title(line) + &left));
                    }),
                    None => p.el("div", &["gap"], |_| {}),
                }
                step(p, 1);
            }
            p.button(&[when(s.pages.key, "on")], Act::Do(Ask::Key), |p| p.text("Key"));
            p.button(&[], Act::Do(Ask::Centre), |p| {
                p.ornament(&["sign"], |pen| {
                    let ([x, y], r) = ([pen.width / 2.0, pen.height / 2.0], pen.width / 2.0);
                    pen.circle(x, y, r, (r / 4.0).max(1.0), pen.colour);
                    pen.circle(x, y, r * 0.55, (r / 6.0).max(1.0), pen.colour);
                });
            });
        });
    });
}
