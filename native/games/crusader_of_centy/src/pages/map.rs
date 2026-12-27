// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the room with what of it has been seen, the ways out by name, and when asked for the hidden things and
//! where the story goes on.

use super::{Ask, Sight, P};
use crate::places::Kind;
use crate::view::{MapView, NextView};
use mdpages::map::{At, Follow, Folding, Map, Open, Point};
use mdpages::signs::arrow;
use mdpages::ui::{when, Colour, Pen};
use mdpages::Act;

/// The letters on the map, in layout units.
const LETTER: f32 = 4.8;
/// Seconds until the map goes back to the hero.
const HOLD: f64 = 4.0;
const SEAM: Colour = [0x4a, 0x6a, 0xa8, 255];
const WHITE: Colour = [255; 4];
const BLACK: Colour = [0, 0, 0, 255];
const GO: Colour = [0x6d, 0xff, 0x9a, 255];
const PLATE: Colour = [0, 0, 0, 200];

fn colour(kind: Kind) -> Colour {
    [[0xff, 0x7a, 0x6b, 255], [0xff, 0xe2, 0x5b, 255], [0xff, 0xb0, 0x4a, 255], [0xff, 0x9f, 0xf0, 255]][kind as usize]
}

/// Dots and their names, each name where it covers none of the others.
struct Marks {
    letter: f32,
    ratio: f32,
    taken: Vec<[f32; 4]>,
}

impl Marks {
    fn dot(&mut self, pen: &mut Pen, [x, y]: Point, radius: f32, fill: Colour) {
        pen.circle(x, y, radius + self.ratio, 0.0, BLACK);
        pen.circle(x, y, radius - self.ratio, 0.0, fill);
        self.taken.push([x - radius, y - radius, 2.0 * radius, 2.0 * radius]);
    }

    /// Below the dot, above it, to its right or to its left, on a dark plate; left out where none is free.
    fn name(&mut self, pen: &mut Pen, [x, y]: Point, radius: f32, words: &str, ink: Colour) {
        if words.is_empty() {
            return;
        }
        let (wide, high) = (pen.width_of(words, self.letter) + 4.0 * self.ratio, self.letter * 1.25);
        let off = radius + 2.0 * self.ratio;
        let free = |&[left, top]: &Point| {
            let inside = left >= 0.0 && top >= 0.0 && left + wide <= pen.width && top + high <= pen.height;
            inside && self.taken.iter().all(|t| left + wide <= t[0] || t[0] + t[2] <= left || top + high <= t[1] || t[1] + t[3] <= top)
        };
        let across = (x - wide / 2.0).min(pen.width - wide).max(0.0);
        let places = [[across, y + off], [across, y - off - high], [x + off, y - high / 2.0], [x - off - wide, y - high / 2.0]];
        let Some([left, top]) = places.into_iter().find(free) else { return };
        self.taken.push([left, top, wide, high]);
        pen.fill(left, top, wide, high, PLATE);
        pen.text(words, left + 2.0 * self.ratio, top + self.letter * 0.98, self.letter, ink);
    }
}

fn marks(pen: &mut Pen, at: &At, v: &MapView, letter: f32, ratio: f32) {
    let to = |[x, y]: [i32; 2]| {
        let (wide, high) = (v.room.width, v.room.height);
        at.to([x.clamp(0, wide - 1) as f32, y.clamp(0, high - 1) as f32])
    };
    let mut all = Marks { letter, ratio, taken: Vec::new() };
    // The dots first, so that no name covers one.
    for w in &v.ways {
        all.dot(pen, to([w.x, w.y]), letter * if w.go { 0.36 } else { 0.24 }, if w.go { GO } else { WHITE });
    }
    for t in &v.things {
        all.dot(pen, to([t.x, t.y]), letter * 0.34, colour(t.kind));
    }
    if let Some(goal) = v.goal {
        let [x, y] = to(goal);
        for (ink, thick) in [(BLACK, 7.0 * ratio), (GO, 4.0 * ratio)] {
            pen.circle(x, y, letter * 0.62 + thick / 2.0, thick, ink);
        }
    }
    // The hero: an arrow from above whose tip is his place.
    let [x, y] = to(v.hero);
    arrow(pen, [x, y - letter * 0.8], 90.0, letter * 1.7);
    all.taken.push([x - letter * 0.7, y - letter * 1.7, letter * 1.4, letter * 1.7]);
    for w in &v.ways {
        all.name(pen, to([w.x, w.y]), letter * 0.3, w.name, if w.go { GO } else { WHITE });
    }
    for t in &v.things {
        let words = match t.kind {
            Kind::Apple => "Apple",
            _ => t.name,
        };
        all.name(pen, to([t.x, t.y]), letter * 0.34, words, colour(t.kind));
    }
}

pub fn map<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a MapView, next: Option<&'a NextView>) {
    let Sight { pages, room, .. } = s;
    p.el("div", &["ccm"], |p| {
        match pages.art.of(&v.room) {
            None => p.el("div", &["room"], |p| p.say("div", &[], "Drawing the map…")),
            Some(picture) => p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                let hero = v.hero.map(|n| n as f32);
                let unseen = pages.unseen.as_ref();
                let map = Map { follow: Follow::After(HOLD), fold: Folding::Always, seam: SEAM, unseen, ..Map::new(&picture.key, &picture.land, Some(hero), Open::Fit) };
                pages.view.draw(pen, room.now, &map, |pen, at| marks(pen, at, v, (LETTER * room.unit).round(), room.ratio));
            }),
        }
        if let Some((line, place)) = next.and_then(|n| n.now.as_ref()) {
            p.say("div", &["goal"], &format!("Next: {}, {place}", line.title));
        }
        p.el("div", &["bar"], |p| {
            p.say("b", &[], &v.title);
            p.button(&[when(v.show_things, "on")], Act::Do(Ask::Things), |p| {
                p.text(if v.show_things { "Hide secrets" } else { "Show secrets" });
            });
            p.button(&[when(v.show_way, "on")], Act::Do(Ask::Way), |p| p.text(way_words(v.show_way)));
        });
    });
}

pub fn way_words(shown: bool) -> &'static str {
    if shown { "Hide the way" } else { "Show the way" }
}
