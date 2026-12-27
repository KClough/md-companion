// SPDX-License-Identifier: GPL-3.0-only
//! The walk through Shure on the floors' maps: the trail, the chests, and a letter at both ends of each stair.

use super::P;
use crate::pages::read::walk::{floor_number, middle, Journey, WalkFloor};
use crate::pages::Ask;
use mdpages::map::{At, Follow, Map, MapView, Open};
use mdpages::ui::{when, Colour, Gesture, Pen, Unseen};
use mdpages::{Act, Room};
use shared::starpages::look::page;
use shared::starpages::marks::Marks;
use std::sync::Arc;

pub const STYLE: &str = "
.ps2-route .links { color: #89ffed; }
.ps2-route .zone { flex: 1; min-height: 0; }
";

const DARK: Colour = [0x07, 0x13, 0x2b, 255];
const TRAIL: Colour = [0x6a, 0xff, 0xea, 255];
const STAIR: Colour = [0x90, 0xff, 0xed, 255];
const WHITE: Colour = [255, 255, 255, 255];

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Step {
    /// The page, over the map.
    Open(bool),
    Line,
    Zoom,
    /// Another floor.
    See(i32),
    Map,
}

pub struct Trail {
    pub open: bool,
    /// The way itself is shown.
    line: bool,
    near: bool,
    /// The floor shown, and the one the party is on.
    map: i32,
    current: i32,
    revision: i32,
    view: MapView,
    /// By floor, with what it was made from.
    unseen: Vec<(i32, String, Option<Arc<Unseen>>)>,
}

impl Trail {
    pub fn new(ratio: f32) -> Trail {
        let view = MapView::new(ratio);
        Trail { open: false, line: true, near: false, map: 0, current: 0, revision: -1, view, unseen: Vec::new() }
    }

    /// Called with every new look; a new walk begins with the page closed.
    pub fn follow(&mut self, journey: Option<&Journey>) {
        let revision = journey.map_or(-1, |j| j.revision);
        if revision != self.revision {
            (self.open, self.line, self.near, self.current, self.revision) = (false, true, false, 0, revision);
            self.unseen.clear();
        }
        let Some(j) = journey else { return };
        if self.current != j.current {
            (self.current, self.map, self.near) = (j.current, j.current, false);
        }
        for f in &j.floors {
            if self.unseen.iter().any(|u| u.0 == f.map && u.1 == f.seen) {
                continue;
            }
            self.unseen.retain(|u| u.0 != f.map);
            let unseen = Unseen::new(f.width as usize, f.seen.bytes().map(|digit| digit != b'0')).map(Arc::new);
            self.unseen.push((f.map, f.seen.clone(), unseen));
        }
    }

    pub fn ask(&mut self, step: Step) {
        match step {
            Step::Open(open) => self.open = open,
            Step::Line => self.line = !self.line,
            Step::Zoom => self.near = !self.near,
            Step::See(map) => (self.map, self.near) = (map, false),
            Step::Map => {}
        }
    }

    pub fn moved(&mut self, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    pub fn moving(&self, now: f64) -> bool {
        self.open && self.view.moving(now)
    }

    pub fn page<'a>(&'a self, p: &mut P<'a>, j: &'a Journey, room: Room<'a>) {
        let on = |map: i32| j.floors.iter().position(|f| f.map == map);
        let Some(at) = on(self.map).or(on(j.current)) else { return };
        let f = &j.floors[at];
        page(p, "ps2-route", false, |p| {
            p.el("div", &["line", "apart"], |p| {
                let past = if f.map == j.current { "" } else { " / Past" };
                p.say("span", &[], &format!("Shure {}F{past}", floor_number(f.map)));
                p.say("span", &["links"], &links(f, j));
            });
            self.map(p, f, j, room);
            p.el("div", &["ps2-nav"], |p| {
                let mut button = |words: &str, name: &str, step| p.button(&[name], Act::Do(Ask::Trail(step)), |p| p.text(words));
                button("Trail", when(self.line, "set"), Step::Line);
                button(if self.near { "Fit" } else { "Zoom" }, "", Step::Zoom);
                let next = j.floors[(at + 1) % j.floors.len()].map;
                if next != f.map {
                    button(&format!("See {}F", floor_number(next)), "", Step::See(next));
                }
                button("Map", "", Step::Open(false));
            });
        });
    }

    fn map<'a>(&'a self, p: &mut P<'a>, f: &'a WalkFloor, j: &'a Journey, room: Room<'a>) {
        let Some(picture) = &f.picture else { return };
        let unseen = self.unseen.iter().find(|u| u.0 == f.map).and_then(|u| u.2.as_ref());
        p.grip(&["zone"], Act::Do(Ask::Trail(Step::Map)), move |pen| {
            let target = f.path.last().map(|&cell| middle(cell).map(|side| side as f32));
            // Near is a screen and a half of the console's.
            let open = if self.near { Open::At((pen.width / 480.0).min(pen.height / 336.0)) } else { Open::Fit };
            let key = format!("{} {}", picture.key, self.near);
            let map = Map { unseen, follow: Follow::Walking, ..Map::new(&key, &picture.land, target, open) };
            self.view.draw(pen, room.now, &map, |pen, at| self.marks(pen, at, f, j, &room));
        });
    }

    fn marks(&self, pen: &mut Pen, at: &At, f: &WalkFloor, j: &Journey, room: &Room) {
        let unit = room.unit;
        let to = |cell: i32| at.to(middle(cell).map(|side| side as f32));
        if self.line {
            for (thick, colour) in [((unit * 1.15).max(3.0), DARK), ((unit * 0.55).max(1.5), TRAIL)] {
                for step in f.path.windows(2).filter(|s| s[0] >= 0 && s[1] >= 0) {
                    pen.line(to(step[0]), to(step[1]), thick, colour);
                }
                // The corners are round.
                for &cell in f.path.iter().filter(|&&cell| cell >= 0) {
                    let [x, y] = to(cell);
                    pen.circle(x, y, thick / 2.0, 0.0, colour);
                }
            }
        }
        Marks { party: None, screen: None, chests: &f.chests, places: &[] }.draw(pen, at, room, 1.0, |_, _| {});
        if let Some(&cell) = f.path.last().filter(|_| f.map == j.current) {
            let [x, y] = to(cell);
            pen.circle(x, y, unit * 1.93, 0.0, DARK);
            pen.circle(x, y, unit * 1.38, 0.0, WHITE);
        }
        for (i, link) in j.links.iter().enumerate() {
            let Some(end) = [link.from, link.to].into_iter().find(|end| end.map == f.map) else { continue };
            let [x, y] = to(end.cell);
            let r = unit * 2.8;
            let above = y >= 3.0 * r;
            let middle = if above { y - 2.0 * r } else { y + 2.0 * r };
            pen.line([x, middle + if above { r } else { -r }], [x, y], unit * 0.5, STAIR);
            pen.fill(x - r, middle - r, r * 2.0, r * 2.0, DARK);
            let edge = unit * 0.5;
            pen.fill(x - r + edge, middle - r + edge, (r - edge) * 2.0, (r - edge) * 2.0, STAIR);
            let (letter, size) = (letter(i), unit * 4.0);
            let wide = pen.width_of(&letter, size);
            pen.text(&letter, x - wide / 2.0, middle + size * 0.37, size, DARK);
        }
    }
}

fn letter(link: usize) -> String {
    char::from_u32(65 + link as u32).unwrap_or('?').to_string()
}

/// "A to 2F / B from 3F"
fn links(f: &WalkFloor, j: &Journey) -> String {
    let one = |(i, link): (usize, &crate::pages::read::walk::Link)| {
        let (way, other) = if link.from.map == f.map {
            ("to", link.to.map)
        } else if link.to.map == f.map {
            ("from", link.from.map)
        } else {
            return None;
        };
        Some(format!("{} {way} {}F", letter(i), floor_number(other)))
    };
    let all: Vec<String> = j.links.iter().enumerate().filter_map(one).collect();
    if all.is_empty() { "Your walk".into() } else { all.join(" / ") }
}
