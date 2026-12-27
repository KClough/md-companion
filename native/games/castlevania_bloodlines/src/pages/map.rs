// SPDX-License-Identifier: GPL-3.0-only
//! The page Map: the whole part of the stage, the hunter on it, the ways out, and what candles and walls hold.

use super::{art, empty, secrets_tap, tap, Ask, Pages, P};
use crate::map::{Mark, Part, Seen, Sign, Whereabouts};
use crate::wideview::STATUS_LINES;
use mdpages::map::{At, Folding, Follow, Map, Open};
use mdpages::ui::{when, Colour, Pen};
use mdpages::{Act, Room};

/// The signs' letters, in layout units.
const LETTER: f32 = 5.0;
/// Pixels of the game across the page when the map opens round the hunter: a little over two screens.
const ACROSS: f32 = 760.0;
/// Seconds until a dragged map goes back to the hunter.
const HOLD: f64 = 4.0;
/// Layout units for what stands over and under the map.
const WORDS: f32 = 20.0;

const BLACK: Colour = [0, 0, 0, 255];
const SEAM: Colour = [0x5a, 0x4a, 0x30, 255];
const WAY: Colour = [0x5d, 0xff, 0x8a, 255];
const THING: Colour = [0xff, 0xe2, 0x5b, 255];
const WALL: Colour = [0xff, 0x6b, 0x5e, 255];
const HERE: Colour = [0xff, 0xce, 0x39, 255];

fn signs(pen: &mut Pen, at: &At, marks: &[Mark], letter: f32, ratio: f32) {
    let edge = 0.75 * letter;
    for m in marks {
        let [x, y] = at.to([m.x as f32, m.y as f32]);
        if x < -edge || y < -edge || x > pen.width + edge || y > pen.height + edge {
            continue;
        }
        // A sign at the map's rim is kept whole on the page.
        let (x, y) = (x.min(pen.width - edge).max(edge), y.min(pen.height - edge).max(edge));
        let (ring, thick) = if m.wall.is_some() { (WALL, 4.0 * ratio) } else { (BLACK, 2.0 * ratio) };
        let radius = 0.72 * letter;
        pen.circle(x, y, radius + thick / 2.0, radius + thick / 2.0, ring);
        pen.circle(x, y, radius - thick / 2.0, radius - thick / 2.0, if m.sign.is_way() { WAY } else { THING });
        let words = m.sign.words().0;
        let size = (letter * if words.len() > 1 { 0.8 } else { 1.0 }).round();
        let long = pen.width_of(words, size);
        pen.text(words, x - long / 2.0, y + size * 0.36, size, BLACK);
    }
}

fn hunter(pen: &mut Pen, at: &At, place: &Whereabouts, ratio: f32) {
    // The console's picture under the status display.
    let screen = [place.screen_x, place.screen_y, 320, 224 - STATUS_LINES].map(|n| n as f32);
    at.frame(pen, screen, 1.5 * ratio, [255; 4]);
    let Some([x, y]) = at.target.map(|t| at.to(t)) else { return };
    // A ring, so that the hunter shows on dark and light ground and is not hidden.
    for (colour, thick) in [(BLACK, 8.0 * ratio), (HERE, 4.0 * ratio)] {
        pen.circle(x, y, 14.0 * ratio + thick / 2.0, thick, colour);
    }
}

fn key(p: &mut P, marks: &[Mark]) {
    p.el("div", &["cv-key"], |p| {
        let mut none = true;
        for sign in Sign::ALL.into_iter().filter(|s| marks.iter().any(|m| m.sign == *s)) {
            none = false;
            p.el("span", &["line"], |p| {
                let (letter, words) = sign.words();
                p.say("b", &[when(sign.is_way(), "way")], letter);
                p.say("span", &[], words);
            });
        }
        if marks.iter().any(|m| m.wall.is_some()) {
            p.say("span", &[], "Red ring: in a wall, strike it");
        }
        if none {
            p.say("span", &[], "Only jewels and points here.");
        }
    });
}

impl Pages {
    pub(super) fn map<'a>(&'a self, p: &mut P<'a>, v: &'a Seen, room: Room<'a>) {
        let (Some(part), Some(place)) = (&v.part, &v.at) else {
            return empty(p, if v.status.on {
                "This part turns and moves on its own: it has no map."
            } else {
                "The map of the whole part shows as you play a stage."
            });
        };
        let of = |key: &str| key.split('#').next() == Some(&art::key(part));
        let Some(made) = self.land.picture().filter(|made| of(&made.key)) else { return empty(p, "Drawing the map…") };
        let Part { width, height, .. } = *part;
        let near = room.width / ACROSS;
        // A part no larger than the page is on it whole as it is.
        let small = near <= (room.width / width as f32).min((room.height - WORDS * room.unit) / height as f32);
        let whole = self.whole && !small;
        p.el("div", &["cv-map"], |p| {
            p.el("div", &["cv-line"], |p| {
                let s = &v.status;
                p.say("span", &[], &format!("Stage {}-{}", s.stage, s.area));
                for (name, n) in [("Health", s.health), ("Jewels", s.jewels), ("Lives", s.lives)] {
                    p.say("span", &[], &format!("{name} {n}"));
                }
            });
            p.grip(&["cv-room"], Act::Do(Ask::Map), move |pen| {
                let open = if whole || small { Open::Fit } else { Open::At(near) };
                let fold = if whole { Folding::Always } else { Folding::No };
                let here = [place.x as f32, place.y as f32];
                let map = Map { follow: Follow::After(HOLD), fold, seam: SEAM, ..Map::new(&made.key, &made.land, Some(here), open) };
                self.view.draw(pen, room.now, &map, |pen, at| {
                    if self.secrets {
                        signs(pen, at, &v.marks, LETTER * room.unit, room.ratio);
                    }
                    hunter(pen, at, place, room.ratio);
                });
            });
            p.el("div", &["cv-words"], |p| {
                p.el("div", &["cv-taps"], |p| {
                    secrets_tap(p, self.secrets);
                    if !small {
                        tap(p, if whole { "Near me" } else { "Whole map" }, false, Ask::Whole);
                    }
                });
                if self.secrets {
                    key(p, &v.marks);
                }
            });
        });
    }
}
