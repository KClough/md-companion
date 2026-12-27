// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the act in the game's own art, large round the player, or whole and folded into rows, with the rings,
//! monitors, star posts and the end on it; what is easily missed after one tap.

use super::{art, Ask, Sight, LOW_AIR, P};
use crate::act::{ActMap, Kind, Mark};
use mdpages::map::{At, Follow, Folding, Map, Open, Point};
use mdpages::ui::{when, Colour, Pen};
use mdpages::Act;

/// Pixels of the act across the page as it opens: under four screens.
const ACROSS: f32 = 1200.0;
/// The marks' letters, in layout units.
const LETTER: f32 = 5.0;
/// Seconds until the map goes back to the player.
const HOLD: f64 = 4.0;

const BLACK: Colour = [0, 0, 0, 255];
const WHITE: Colour = [255; 4];
const GOLD: Colour = [0xff, 0xe1, 0x3e, 255];
const RING_EDGE: Colour = [0x3a, 0x26, 0, 255];
/// A star post that opens a special stage with 50 rings, and one that was passed.
const STAGE: Colour = [0xff, 0x9c, 0xf0, 255];
const USED: Colour = [0x8d, 0x97, 0xaa, 255];
const END: Colour = [0x5d, 0xff, 0x8a, 255];
const BREAKS: Colour = [0xff, 0xa3, 0x5c, 255];
const BEHIND: Colour = [0x66, 0xe0, 0xff, 255];
const SCREEN: Colour = [0xff, 0x9c, 0xb5, 255];
const PLAYER_EDGE: Colour = [0, 0x15, 0x3a, 255];
const WATER: Colour = [40, 130, 255, 77];
const SURFACE: Colour = [0x9a, 0xd4, 0xff, 255];

/// Where a sign may go when its own place is taken: beside, above, below, then the corners.
const SIDES: [Point; 8] = [[1.0, 0.0], [-1.0, 0.0], [0.0, -1.0], [0.0, 1.0], [1.0, -1.0], [-1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]];

/// The places taken by signs, each with half its size. Signs that would cover each other stand side by side.
#[derive(Default)]
struct Taken(Vec<(Point, f32)>);

impl Taken {
    fn is_free(&self, [x, y]: Point, r: f32) -> bool {
        self.0.iter().all(|&([ox, oy], other)| (ox - x).abs() >= other + r || (oy - y).abs() >= other + r)
    }

    fn free(&mut self, [x, y]: Point, r: f32) -> Point {
        let away = |n: i32| SIDES.map(|[dx, dy]| [x + dx * n as f32 * r / 3.0, y + dy * n as f32 * r / 3.0]);
        let mut places = std::iter::once([x, y]).chain((1..24).flat_map(away));
        let at = places.find(|&at| self.is_free(at, r)).unwrap_or(away(23)[7]);
        self.0.push((at, r));
        at
    }
}

fn water(pen: &mut Pen, at: &At, m: &ActMap, top: f32) {
    let Some(y) = m.water.filter(|&y| y < m.top + m.height) else { return };
    let [first, foot] = [y.max(m.top), m.top + m.height].map(|y| y as f32 - top);
    let line = (2.0 * at.scale[1]).round().max(2.0);
    for [x, y, w, h] in at.parts([0.0, first, m.width as f32, foot - first]) {
        pen.fill(x, y, w, h, WATER);
        pen.fill(x, y, w, line, SURFACE);
    }
}

/// A sign in a circle.
fn sign(pen: &mut Pen, [x, y]: Point, words: &str, letter: f32, edge: f32, fill: Colour) {
    let radius = 0.72 * letter;
    pen.circle(x, y, radius + edge / 2.0, 0.0, BLACK);
    pen.circle(x, y, radius - edge / 2.0, 0.0, fill);
    written(pen, [x, y], words, letter);
}

/// Black letters with their middle at this point.
fn written(pen: &mut Pen, [x, y]: Point, words: &str, letter: f32) {
    let long = pen.width_of(words, letter);
    pen.text(words, x - long / 2.0, y + letter * 0.36, letter, BLACK);
}

/// A star post opens a special stage only while an emerald is missing.
fn is_hunting(s: &Sight) -> bool {
    s.views.hunt.as_ref().is_some_and(|h| h.emeralds.contains(&false))
}

fn marks(pen: &mut Pen, at: &At, s: &Sight, m: &ActMap, top: f32) {
    let ratio = s.room.ratio;
    let scale = at.scale[0];
    let is_far = scale < 0.5;
    let secrets = s.pages.secrets;
    let letter = (LETTER * s.room.unit * if is_far { 0.7 } else { 1.0 }).round();
    let place = |x: i32, y: i32| {
        let y = (y - m.top).clamp(0, m.height - 1) + m.top;
        at.to([x.clamp(0, m.width - 1) as f32, y as f32 - top])
    };
    let around = 60.0 * ratio;
    let (wide, high) = (pen.width, pen.height);
    let is_near = |[x, y]: Point| x > -around && y > -around && x < wide + around && y < high + around;
    let radius = (2.0 * ratio).max(6.0 * scale);
    let mut rings = |list: &[i32], edge: Option<Colour>| {
        let thick = (radius / 3.0).max(1.0);
        for [x, y] in list.chunks_exact(2).map(|ring| place(ring[0], ring[1])).filter(|&p| is_near(p)) {
            match edge {
                Some(edge) => {
                    pen.circle(x, y, radius + thick / 2.0, 0.0, edge);
                    pen.circle(x, y, radius - thick / 2.0, 0.0, GOLD);
                }
                None => pen.circle(x, y, radius, 0.0, GOLD),
            }
        }
    };
    rings(&m.rings, (radius >= 4.0).then_some(RING_EDGE));
    if secrets {
        rings(&m.behind, Some(BEHIND));
    }
    let mut taken = Taken::default();
    let mut shown: Vec<&Mark> = m.marks.iter().filter(|mark| secrets || !mark.secret).collect();
    shown.sort_by_key(|mark| mark.kind);
    let edge = 2.0 * ratio;
    for mark in shown {
        let p = place(mark.x, mark.y);
        if !is_near(p) {
            continue;
        }
        match mark.kind {
            // Many in some acts: small where the whole act is shown, and under the other signs.
            Kind::Breaks if is_far => {
                pen.circle(p[0], p[1], 0.3 * letter + edge / 2.0, 0.0, BLACK);
                pen.circle(p[0], p[1], 0.3 * letter - edge / 2.0, 0.0, BREAKS);
            }
            Kind::Breaks => sign(pen, p, "!", letter, edge, BREAKS),
            Kind::Post => {
                let colour = if mark.used { USED } else if secrets && is_hunting(s) { STAGE } else { GOLD };
                sign(pen, taken.free(p, 0.8 * letter), &mark.n.to_string(), letter, edge, colour);
            }
            Kind::End => {
                let (w, h) = (2.4 * letter, 1.2 * letter);
                let (x, y) = ((p[0] - w / 2.0).min(wide - w).max(0.0), p[1] - h);
                taken.0.push(([x + w / 2.0, y + h / 2.0], h));
                pen.fill(x - edge, y - edge, w + 2.0 * edge, h + 2.0 * edge, BLACK);
                pen.fill(x, y, w, h, END);
                written(pen, [x + w / 2.0, y + h / 2.0], "END", letter);
            }
            Kind::Monitor => {
                let side = 16.0 * (letter / 16.0).round().max(1.0);
                let edge = (3.0 * ratio).round().max(2.0);
                let [x, y] = taken.free(p, side / 2.0 + edge).map(|n| (n - side / 2.0).round());
                let colour = if mark.behind { BEHIND } else if mark.secret { END } else { WHITE };
                pen.fill(x - edge, y - edge, side + 2.0 * edge, side + 2.0 * edge, colour);
                let picture = s.pages.art.chunks().and_then(|chunks| s.room.picture(&art::sign(chunks, mark.n)));
                if let Some(picture) = picture {
                    pen.picture(picture, x, y, side, side);
                }
            }
        }
    }
    let (left, right) = (m.view.x.max(0), (m.view.x + 320).min(m.width));
    let (first, last) = (m.view.y.max(m.top), (m.view.y + 224).min(m.top + m.height));
    if left < right && first < last {
        at.frame(pen, [left as f32, first as f32 - top, (right - left) as f32, (last - first) as f32], 2.0 * ratio.round().max(1.0), SCREEN);
    }
    // The player is a ring, so that nothing under it is lost.
    if let Some([x, y]) = at.target.map(|t| at.to(t)) {
        for (colour, thick) in [(PLAYER_EDGE, 8.0 * ratio), (WHITE, 4.0 * ratio)] {
            pen.circle(x, y, 0.6 * letter + thick / 2.0, thick, colour);
        }
    }
}

/// What each sign means, and after the tap what else there is.
fn key(p: &mut P, s: &Sight, m: &ActMap) {
    let mut line = |colour: &str, sign: &str, words: &str| {
        p.el("span", &["line"], |p| {
            p.say("b", &[colour, when(sign.is_empty(), "dot")], sign);
            p.say("span", &[], words);
        });
    };
    let secrets = s.pages.secrets;
    let mut posts = m.marks.iter().filter(|mark| mark.kind == Kind::Post).peekable();
    line("ring", "", "Ring");
    if posts.peek().is_some() {
        let opens = secrets && is_hunting(s) && posts.any(|post| !post.used);
        let (colour, words) = if opens { ("stage", "With 50 rings: special stage") } else { ("ring", "Star post") };
        line(colour, "1", words);
    }
    if !secrets {
        return;
    }
    if !m.behind.is_empty() || m.marks.iter().any(|mark| mark.behind) {
        line("behind", "", "Behind the scenery");
    }
    if m.marks.iter().any(|mark| mark.kind == Kind::Breaks) {
        line("breaks", "!", "Breaks under a jump");
    }
}

pub fn map<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let v = s.views;
    let (Some(act), Some(m), Some(ground)) = (&v.act, &v.map, s.pages.art.ground()) else {
        let words = match &v.act {
            Some(act) => &act.title,
            None if v.stage.is_some() => "The special stage has no map",
            None => super::NO_ACT,
        };
        return p.el("div", &["s2"], |p| p.say("h3", &[], words));
    };
    let (whole, secrets) = (s.pages.whole, s.pages.secrets);
    p.el("div", &["s2 act"], |p| {
        p.el("div", &["top"], |p| {
            p.say("h3", &[], &act.title);
            match act.air {
                None => p.say("span", &[], &format!("{} rings left", (m.rings.len() + m.behind.len()) / 2)),
                Some(air) if air <= LOW_AIR => p.say("span", &["air low"], &format!("Low air {air} s")),
                Some(air) => p.say("span", &["air"], &format!("Air {air} s")),
            }
        });
        p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
            let top = ground.top as f32;
            let (open, fold) = if whole { (Open::Fit, Folding::Always) } else { (Open::At(pen.width / ACROSS), Folding::No) };
            let key = format!("{} {whole}", s.pages.drawn());
            let here = [m.x.clamp(0, m.width) as f32, m.y.clamp(m.top, m.top + m.height) as f32 - top];
            let map = Map { follow: Follow::After(HOLD), fold, ..Map::new(&key, &ground.land, Some(here), open) };
            s.pages.view.draw(pen, s.room.now, &map, |pen, at| {
                water(pen, at, m, top);
                marks(pen, at, &s, m, top);
            });
        });
        p.el("div", &["taps"], |p| {
            p.button(&["tap"], Act::Do(Ask::Whole), |p| p.text(if whole { "Near me" } else { "Whole map" }));
            let words = if secrets { "Hide secrets" } else { "Show secrets" };
            p.button(&["tap", when(secrets, "on")], Act::Do(Ask::Secrets), |p| p.text(words));
        });
        p.el("div", &["key"], |p| key(p, &s, m));
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn signs_stand_side_by_side() {
        let mut taken = Taken::default();
        let at: [Point; 3] = std::array::from_fn(|_| taken.free([100.0, 100.0], 30.0));
        assert_eq!(at, [[100.0, 100.0], [160.0, 100.0], [40.0, 100.0]]);
    }
}
