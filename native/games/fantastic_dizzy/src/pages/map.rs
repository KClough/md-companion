// SPDX-License-Identifier: GPL-3.0-only
//! The page Map: the area Dizzy is in, or one seen before, with the whole of a long one in a strip above it.

use super::{button, classes, finds, pin_name, Ask, Pages, P};
use crate::area::HEIGHT;
use crate::journal::SCREEN;
use crate::view::{area_name, Here, Pin, PinKind, Reveal, Seen, Views};
use mdpages::map::{At, Follow, Map, MapView, Open, UNSEEN};
use mdpages::signs::star;
use mdpages::ui::{when, Colour, Gesture, Own, Pen, Unseen};
use mdpages::{Act, Room};
use std::cell::Cell;
use std::sync::Arc;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Drawer {
    Places,
    Finds,
}

pub struct MapPage {
    /// The area the player looks at; None follows Dizzy.
    pub looking: Option<i32>,
    /// The column they went to in it; None for Dizzy's.
    centre: Option<f32>,
    drawer: Option<Drawer>,
    focus: Option<Pin>,
    revision: i32,
    pub view: MapView,
    /// The width of the strip as it was drawn.
    strip: Cell<f32>,
}

impl MapPage {
    pub fn new(ratio: f32) -> MapPage {
        let view = MapView::new(ratio);
        MapPage { looking: None, centre: None, drawer: None, focus: None, revision: 0, view, strip: Cell::new(1.0) }
    }

    /// A find that is gone, another moment, or an area no longer known brings the map back to Dizzy.
    pub fn update(&mut self, v: &Views) {
        let lost = self.looking.is_some_and(|area| !v.areas.iter().any(|a| a.area == area));
        if self.focus != v.focus || self.revision != v.revision || v.map.is_none() || lost {
            self.show_focus(v);
        }
    }

    pub fn show_focus(&mut self, v: &Views) {
        self.looking = v.focus.map(|pin| pin.area);
        self.centre = v.focus.map(|pin| pin.x as f32 + 8.0);
        (self.focus, self.revision, self.drawer) = (v.focus, v.revision, None);
        self.view.centre();
    }

    /// To another area, or back to Dizzy.
    pub fn go(&mut self, area: Option<i32>, v: &Views) {
        let here = v.map.as_ref().filter(|here| Some(here.area) == area);
        self.centre = area.map(|_| here.map_or(0.0, |here| here.x as f32));
        (self.looking, self.focus, self.drawer) = (area, None, None);
        self.view.zoom_to(false);
    }

    pub fn turn(&mut self, drawer: Drawer) {
        self.drawer = if self.drawer == Some(drawer) { None } else { Some(drawer) };
    }

    /// The strip was touched at `x`.
    pub fn overview(&mut self, v: &Views, x: f32) {
        let Some(area) = shown(v, self.looking) else { return };
        self.looking = Some(area.area);
        self.centre = Some(x / self.strip.get() * area.width as f32);
        self.view.centre();
    }

    pub fn moved(&mut self, v: &Views, gesture: Gesture, now: f64) {
        // The map stays where it was dragged, also when Dizzy goes to another area.
        self.looking = self.looking.or(v.map.as_ref().map(|here| here.area));
        self.view.moved(gesture, now);
    }
}

/// The area on the map.
fn shown(v: &Views, looking: Option<i32>) -> Option<&Seen> {
    let area = looking.or(v.map.as_ref().map(|here| here.area))?;
    v.areas.iter().find(|a| a.area == area)
}

const BLACK: Colour = [0, 0, 0, 255];
const USED: Colour = [224, 176, 64, 140];
const LIES: Colour = [0x5f, 0xd0, 0x8a, 255];
const STAR: Colour = [0xff, 0xf2, 0xa6, 255];
const LEFT: Colour = [0xff, 0xc5, 0x41, 255];

/// What lies in the area, where things are used, and Dizzy, as a white ring.
fn here(pen: &mut Pen, at: &At, here: &Here, ratio: f32) {
    let scale = at.scale[0];
    for s in &here.spots {
        for [x, y, w, h] in at.parts([s.x, s.y, s.width, s.height].map(|n| n as f32)) {
            pen.fill(x, y, w, h, USED);
        }
    }
    let half = (6.0 * scale).max(8.0 * ratio) / 2.0;
    for thing in &here.lying {
        let [x, y] = at.to([thing.x as f32, thing.y as f32]);
        pen.fill(x - half - 1.5 * ratio, y - half - 1.5 * ratio, 2.0 * half + 3.0 * ratio, 2.0 * half + 3.0 * ratio, BLACK);
        pen.fill(x - half, y - half, 2.0 * half, 2.0 * half, LIES);
    }
    for s in here.stars.iter().flatten() {
        let to = at.to([s.x as f32 + 8.0, s.y as f32 + 8.0]);
        star(pen, to, 2.4 * half + 2.5 * ratio, BLACK);
        star(pen, to, 2.4 * half, STAR);
    }
    let Some([x, _]) = at.target.map(|_| at.to([here.x as f32, 0.0])) else { return };
    let radius = (10.0 * scale).max(14.0 * ratio);
    let y = at.to([0.0, here.y as f32])[1] - radius;
    for (thick, colour) in [((6.0 * scale).max(10.0 * ratio), BLACK), ((3.0 * scale).max(6.0 * ratio), [255; 4])] {
        pen.circle(x, y, radius + thick / 2.0, thick, colour);
    }
}

/// A diamond for what was put down, and for a star only when the player asked to see that one.
fn pins(pen: &mut Pen, at: &At, v: &Views, area: i32, ratio: f32) {
    for pin in v.pins.iter().filter(|p| p.area == area) {
        let chosen = v.focus == Some(*pin);
        if pin.kind == PinKind::Star && !chosen {
            continue;
        }
        let [x, y] = at.to([pin.x as f32 + 8.0, pin.y as f32 + 8.0]);
        let radius = (7.0 * at.scale[0]).max(10.0 * ratio);
        for (r, colour) in [(radius + 2.0 * ratio, [0x20, 0x11, 0x08, 255]), (radius, LEFT)] {
            pen.polygon(&[[x - r, y], [x, y - r], [x + r, y], [x, y + r]], colour);
        }
        if chosen {
            let r = radius * 1.4;
            pen.edge(x - r, y - r, 2.0 * r, 2.0 * r, 2.0 * ratio, [0xff, 0xf9, 0xcc, 255]);
        }
    }
}

/// The line for what the full help marks here.
fn notes(here: &Here) -> String {
    let stars = match here.stars.as_ref().map_or(0, Vec::len) {
        0 => String::new(),
        1 => "1 star marked".into(),
        n => format!("{n} stars marked"),
    };
    let names: Vec<&str> = here.lying.iter().map(|t| t.name).collect();
    let lying = if names.is_empty() { String::new() } else { format!("Lying here (green): {}.", names.join(", ")) };
    [stars, lying].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(". ")
}

impl Pages {
    pub(super) fn map<'a>(&'a self, p: &mut P<'a>, v: &'a Views, room: Room<'a>) {
        let page = &self.map;
        let narrow = room.units() < 107.0;
        let [a, b] = classes(narrow, room.height < 66.0 * room.unit);
        let area = shown(v, page.looking).filter(|_| v.map.is_some());
        let own = v.map.as_ref().filter(|here| area.is_some_and(|a| a.area == here.area));
        let name = match (area, v.focus) {
            (None, _) => v.practice.clone().unwrap_or_else(|| "The map follows Dizzy during the adventure.".into()),
            (_, Some(pin)) => pin_name(&pin),
            (Some(area), _) if own.is_none() => area_name(area.area),
            _ => String::new(),
        };
        p.el("div", &["dizzy map", a, b], |p| {
            if area.is_some() {
                p.el("div", &["row"], |p| {
                    button(p, &[], Ask::Centre, "Centre");
                    button(p, &[when(v.hidden, "on")], Ask::Fog, if narrow { "Fog" } else if v.hidden { "Fog on" } else { "Fog off" });
                    for (drawer, title) in [(Drawer::Places, "Places"), (Drawer::Finds, "Finds")] {
                        button(p, &[when(page.drawer == Some(drawer), "on")], Ask::Drawer(drawer), title);
                    }
                });
            }
            if !name.is_empty() {
                p.say("div", &["name"], &name);
            }
            let Some(area) = area else { return };
            self.land(p, v, area, own, room);
            if let Some(here) = own.filter(|_| v.reveal == Reveal::Full) {
                let words = notes(here);
                if !words.is_empty() {
                    p.say("div", &["notes"], &words);
                }
            }
            match page.drawer {
                Some(Drawer::Places) => p.el("div", &["arealist"], |p| {
                    for a in &v.areas {
                        button(p, &[when(a.area == area.area, "on")], Ask::Area(a.area), &area_name(a.area));
                    }
                }),
                Some(Drawer::Finds) => p.el("div", &["arealist"], |p| finds(p, &v.pins)),
                None => {}
            }
        });
    }

    fn land<'a>(&'a self, p: &mut P<'a>, v: &'a Views, area: &'a Seen, own: Option<&'a Here>, room: Room<'a>) {
        let Some(land) = self.art.land(area.area) else {
            let words = if self.art.fails(area.area) { "There is no map of this place." } else { "Drawing the map…" };
            return p.say("div", &["picture"], words);
        };
        let page = &self.map;
        let screens = (area.width / SCREEN + i32::from(area.width % SCREEN != 0)) as usize;
        // A screen is ten of the map's own squares, and the last one may be cut off by the area's end.
        let squares = (area.width / 32) as usize;
        let unseen = v.hidden.then(|| Unseen::new(squares, (0..squares).map(|x| area.cells.contains(&[x as i32 / 10, 0])))).flatten().map(Arc::new);
        let (width, height) = (area.width as f32, HEIGHT as f32);
        let long = screens > 2 && page.drawer.is_none() && room.height > 50.0 * room.unit;
        if long {
            let unseen = unseen.clone();
            let high = (room.width * height / width).clamp(12.0 * room.unit, 24.0 * room.unit).round();
            p.el("div", &["strip"], |p| {
                p.sized("div", &["whole"], Own { height: Some(high), ..Own::default() }, |p| {
                    p.grip(&["fill"], Act::Do(Ask::Overview), move |pen| {
                        page.strip.set(pen.width);
                        pen.land(land, unseen.as_ref(), [0.0, 0.0, pen.width, pen.height], UNSEEN);
                        let scale = pen.width / width;
                        let edge = |x: f32| page.view.place([x, 1.0]).map(|at| at[0] * scale);
                        let (from, to) = (edge(1.0).unwrap_or(0.0), edge(room.width - 1.0).unwrap_or(pen.width));
                        pen.fill(0.0, 0.0, from, pen.height, [0, 0, 0, 120]);
                        pen.fill(to, 0.0, pen.width - to, pen.height, [0, 0, 0, 120]);
                        pen.edge(from, 0.0, to - from, pen.height, 4.0 * room.ratio, LEFT);
                        if let Some(here) = own {
                            pen.fill(here.x as f32 * scale - 2.0 * room.ratio, 0.0, 4.0 * room.ratio, pen.height, [255; 4]);
                        }
                    });
                });
            });
        }
        p.grip(&["picture"], Act::Do(Ask::Map), move |pen| {
            let open = Open::At((pen.width / SCREEN as f32).min(pen.height / height));
            let centre = page.centre.or(own.map(|here| here.x as f32)).unwrap_or(0.0);
            let key = area.area.to_string();
            let map = Map { follow: Follow::Never, unseen: unseen.as_ref(), ..Map::new(&key, land, Some([centre, height / 2.0]), open) };
            page.view.draw(pen, room.now, &map, |pen, at| {
                if let Some(own) = own {
                    here(pen, at, own, room.ratio);
                }
                pins(pen, at, v, area.area, room.ratio);
            });
        });
    }
}
