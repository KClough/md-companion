// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the act in the game's own art, whole and in rows, or large round the hero, with the rings, monitors, star
//! posts and the end on it, and what is easily missed after one tap. In a blue sphere stage it is the stage's field.

use super::figures::hits;
use super::{Ask, Sight, P};
use crate::act::{Field, Guardian, Kind, Place, Spot, FIELD};
use crate::land::Ground;
use mdpages::map::{far_scale, At, Follow, Folding, Map, Open, Point};
use mdpages::ui::{when, Colour, Own, Pen};
use mdpages::Act;

/// The marks' letters, in layout units.
const LETTER: f32 = 5.2;
/// Pixels of the act across the page when it opens round the hero: under three screens.
const NEAR: f32 = 900.0;
/// An act opens whole where one of its pixels gets this much of a style-sheet pixel; a tall one opens round the hero.
const READABLE: f32 = 0.12;
/// What the words under the map take in layout units, without those a tap adds: a tap never lays the page out anew.
const WORDS: f32 = 23.0;
/// Seconds until the map goes back to the hero.
const HOLD: f64 = 4.0;

const BLACK: Colour = [0, 0, 0, 255];
const WHITE: Colour = [255; 4];
const GOLD: Colour = [0xff, 0xda, 0x58, 255];
const RED: Colour = [0xff, 0x3b, 0x30, 255];
/// Lit or had.
const DIM: Colour = [0x9a, 0xa7, 0xbd, 255];
const FRAME: Colour = [0xdf, 0xe8, 0xf5, 255];
const SCREEN: Colour = [0x10, 0x18, 0x28, 255];

/// The sign, its colour, its class in the style sheet and what it means; none for a monitor, which shows what is in it.
fn look(kind: Kind) -> Option<(&'static str, Colour, &'static str, &'static str)> {
    Some(match kind {
        Kind::Monitor => return None,
        Kind::Post => ("P", [0x7d, 0xb4, 0xff, 255], "post", "Star post"),
        Kind::End => ("E", [0x5d, 0xff, 0x8a, 255], "end", "End"),
        Kind::Big => ("O", GOLD, "big", "Big ring"),
        Kind::Knuckles => ("K", [0xff, 0x8a, 0x7a, 255], "knuckles", "Knuckles only"),
        Kind::Breaks => ("W", WHITE, "breaks", "Spin to break"),
        Kind::Top => ("T", [0xe8, 0xb0, 0xff, 255], "top", "Top breaks it"),
    })
}

fn is_wall(kind: Kind) -> bool {
    matches!(kind, Kind::Knuckles | Kind::Breaks | Kind::Top)
}

/// A circle with a black line round it.
fn disc(pen: &mut Pen, [x, y]: Point, radius: f32, fill: Colour, line: f32) {
    pen.circle(x, y, radius + line / 2.0, 0.0, BLACK);
    pen.circle(x, y, radius - line / 2.0, 0.0, fill);
}

/// The places taken by signs. Signs that would cover each other stand side by side, each with a line from its own place.
#[derive(Default)]
struct Taken(Vec<Point>);

impl Taken {
    fn free(&mut self, [x, y]: Point, half: f32) -> Point {
        let step = half * 1.9;
        let way = if y > 3.0 * step { -step } else { step };
        let away =
            [[0.0, 0.0], [0.0, way], [step, 0.0], [-step, 0.0], [step, way], [-step, way], [0.0, 2.0 * way], [2.0 * step, 0.0], [-2.0 * step, 0.0]];
        let places = away.map(|[dx, dy]| [x + dx, y + dy]);
        let is_free = |at: &&Point| !self.0.iter().any(|t| (t[0] - at[0]).abs() < step * 0.9 && (t[1] - at[1]).abs() < step * 0.9);
        let at = *places.iter().find(is_free).unwrap_or(&places[8]);
        self.0.push(at);
        at
    }
}

fn marks(pen: &mut Pen, at: &At, s: &Sight, ground: &Ground, place: &Place) {
    let ratio = s.room.ratio;
    let size = (LETTER * s.room.unit).round();
    let spot = |x: i32, y: i32, radius: f32| at.mark([(x - ground.left) as f32, (y - ground.top) as f32], radius);
    let (wide, high) = (pen.width, pen.height);
    let is_near = |[x, y]: Point| x > -40.0 && y > -40.0 && x < wide + 40.0 && y < high + 40.0;
    let radius = (2.5 * ratio).max(6.0 * at.scale[0]);
    for ring in place.rings.chunks_exact(2).map(|ring| spot(ring[0], ring[1], radius)).filter(|&p| is_near(p)) {
        disc(pen, ring, radius, GOLD, ratio);
    }
    // Seen from far, the many walls are dots in their colours: their letters would hide the act.
    let is_far = at.scale[0] / ratio < 0.2;
    let mut taken = Taken::default();
    let mut free = |pen: &mut Pen, mark: &Spot, half: f32| {
        let own = spot(mark.x, mark.y, half);
        is_near(own).then(|| {
            let to = taken.free(own, half);
            if to != own {
                pen.line(own, to, 2.0 * ratio, WHITE);
            }
            to
        })
    };
    for mark in &place.spots {
        let Some((sign, colour, ..)) = look(mark.kind) else {
            let Some(picture) = s.room.picture(&ground.icon(mark.holds.unwrap_or(0))) else { continue };
            // A whole number of pixels to one of the picture's, so that its dots are square.
            let side = 16.0 * (size * 1.1 / 16.0).round().max(1.0);
            let edge = (2.0 * ratio).round();
            let Some([x, y]) = free(pen, mark, side / 2.0 + edge).map(|p| p.map(|n| (n - side / 2.0).round())) else { continue };
            pen.fill(x - edge, y - edge, side + 2.0 * edge, side + 2.0 * edge, FRAME);
            pen.fill(x, y, side, side, SCREEN);
            pen.picture(picture, x, y, side, side);
            continue;
        };
        if is_far && is_wall(mark.kind) {
            continue;
        }
        let Some([x, y]) = free(pen, mark, size * 0.62) else { continue };
        let is_used = mark.used == Some(true);
        disc(pen, [x, y], size * 0.62, if is_used { DIM } else { colour }, 1.5 * ratio);
        let long = pen.width_of(sign, size);
        pen.text(sign, x - long / 2.0, y + size * 0.36, size, BLACK);
        if is_used {
            pen.line([x - size * 0.45, y + size * 0.45], [x + size * 0.45, y - size * 0.45], 2.5 * ratio, BLACK);
        }
    }
    // On top, small as they are: a sign beside them would hide them.
    for mark in place.spots.iter().filter(|mark| is_far && is_wall(mark.kind)) {
        let p = spot(mark.x, mark.y, size * 0.25);
        if let Some((_, colour, ..)) = look(mark.kind).filter(|_| is_near(p)) {
            disc(pen, p, size * 0.25, colour, 1.5 * ratio);
        }
    }
    if let Some([x, y]) = at.target.map(|target| at.mark(target, size * 0.8)) {
        for (colour, thick) in [(BLACK, 7.0 * ratio), (RED, 4.0 * ratio)] {
            pen.circle(x, y, size * 0.8 + thick / 2.0, thick, colour);
        }
    }
}

/// A guardian's hits and, once asked for, whether a blow counts at this moment.
fn guardian(p: &mut P, all: &[Guardian], timing: bool) {
    p.el("div", &["guardian"], |p| {
        p.say("span", &[], "Guardian: hits left");
        p.say("b", &[], &hits(all));
        let (name, words) = match (timing, all.iter().any(|g| g.open)) {
            (false, _) => ("", "When to hit"),
            (true, true) => ("now", "Hit it now"),
            (true, false) => ("wait", "Not now"),
        };
        p.button(&[name], Act::Do(Ask::Timing), |p| p.text(words));
    });
}

/// The signs' meaning and the buttons.
fn words(p: &mut P, s: &Sight, place: &Place, whole: bool) {
    let secrets = s.pages.secrets();
    let part = |p: &mut P, kind: Kind, words: Option<&str>| {
        let Some((sign, _, name, usual)) = look(kind) else { return };
        p.el("div", &["part"], |p| {
            p.say("i", &[name], sign);
            p.say("span", &[], words.unwrap_or(usual));
        });
    };
    let has = |kind: Kind| place.spots.iter().any(|spot| spot.kind == kind);
    p.el("div", &["line"], |p| {
        p.say("div", &["part"], &format!("Rings left {}", place.rings.len() / 2));
        part(p, Kind::Post, None);
        if has(Kind::End) {
            part(p, Kind::End, None);
        }
    });
    if !place.guardians.is_empty() {
        guardian(p, &place.guardians, s.pages.timing);
    }
    if secrets {
        p.el("div", &["key"], |p| {
            let kinds: Vec<Kind> = [Kind::Big, Kind::Knuckles, Kind::Breaks, Kind::Top].into_iter().filter(|&kind| has(kind)).collect();
            let left = place.spots.iter().filter(|spot| spot.kind == Kind::Big && spot.used != Some(true)).count();
            for &kind in &kinds {
                let big = format!("Big rings: {left} left");
                part(p, kind, (kind == Kind::Big).then_some(big.as_str()));
            }
            if kinds.is_empty() {
                p.say("span", &[], "No secrets known here");
            }
        });
    }
    p.el("div", &["taps"], |p| {
        let label = if secrets { "Hide secrets" } else { "Show secrets" };
        p.button(&[when(secrets, "on")], Act::Do(Ask::Secrets), |p| p.text(label));
        p.button(&[], Act::Do(Ask::Whole(!whole)), |p| p.text(if whole { "Near me" } else { "Whole map" }));
    });
}

pub fn map<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let v = s.views;
    if let Some(field) = &v.field {
        return draw_field(p, s, field);
    }
    let wait = match (&v.place, s.pages.lands.ground()) {
        (None, _) if v.act.is_some() => "This part has no map.",
        (None, _) => "Start an act to see its map.",
        (Some(_), None) => "Drawing the act.",
        (Some(place), Some(ground)) => return act(p, s, place, ground),
    };
    p.el("div", &["s3"], |p| p.text(wait));
}

fn act<'a>(p: &mut P<'a>, s: Sight<'a>, place: &'a Place, ground: &'a Ground) {
    let size = [ground.width as f32, ground.height as f32];
    let room = [s.room.width, (s.room.height - WORDS * s.room.unit).max(1.0)];
    let own = s.pages.whole.filter(|(act, _)| *act == ground.whole).map(|(_, whole)| whole);
    let whole = own.unwrap_or_else(|| far_scale(size, room, s.room.ratio) / s.room.ratio >= READABLE);
    p.el("div", &["s3"], |p| {
        p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
            let (open, fold) = if whole { (Open::Fit, Folding::Far) } else { (Open::At(pen.width / NEAR), Folding::No) };
            let key = format!("{} {whole}", ground.key);
            let here = [(place.x - ground.left) as f32, (place.y - ground.top) as f32];
            let map = Map { follow: Follow::After(HOLD), fold, ..Map::new(&key, &ground.land, Some(here), open) };
            s.pages.view.draw(pen, s.room.now, &map, |pen, at| marks(pen, at, &s, ground, place));
        });
        words(p, &s, place, whole);
    });
}

/// What lies on a square of the field.
fn ball(what: u8) -> Colour {
    match what {
        b'1' => [0xe8, 0x48, 0x3c, 255],
        b'2' => [0x4c, 0x86, 0xff, 255],
        b'3' => [0xf2, 0xf2, 0xf2, 255],
        b'5' => [0xff, 0xef, 0x3a, 255],
        _ => [0x5d, 0xff, 0x8a, 255],
    }
}

/// A blue sphere stage: its whole field, which goes round on every side, and what is left on it.
fn draw_field<'a>(p: &mut P<'a>, s: Sight<'a>, field: &'a Field) {
    let [width, height] = [s.room.width, s.room.height];
    let is_wide = width > height;
    let room = if is_wide { (width * 0.66).min(height) } else { width.min(height * 0.7) };
    let side = (room / FIELD as f32).floor();
    let own = Own { width: Some(side * FIELD as f32), height: Some(side * FIELD as f32), ..Own::default() };
    p.el("div", &["s3 field", when(is_wide, "wide")], |p| {
        p.sized("div", &["squares"], own, |p| p.drawing(&["fill"], move |pen| squares(pen, field, side)));
        p.el("div", &["left"], |p| {
            for (name, words, n) in [("", "Blue spheres left", field.blue), ("rings", "Rings left", field.rings)] {
                p.el("div", &["count"], |p| {
                    p.say("span", &[], words);
                    p.say("b", &[name], &n.to_string());
                });
            }
            p.say("p", &[], if field.rings != 0 { "Take every ring for a Perfect." } else { "Perfect: every ring is yours." });
            p.say("p", &[], "Over one edge you come in at the other.");
        });
    });
}

fn squares(pen: &mut Pen, field: &Field, side: f32) {
    for (n, what) in field.squares.bytes().enumerate() {
        let (column, row) = (n % FIELD, n / FIELD);
        let [x, y] = [column, row].map(|n| n as f32 * side);
        let ground = if (column + row) % 2 != 0 { [0x1a, 0x2c, 0x4e, 255] } else { [0x10, 0x1c, 0x36, 255] };
        pen.fill(x, y, side, side, ground);
        let [x, y] = [x, y].map(|n| n + side / 2.0);
        match what {
            b'0' => {}
            // A ring is a ring, not another ball.
            b'4' => pen.circle(x, y, side * 0.36, side * 0.16, GOLD),
            what => disc(pen, [x, y], side * 0.38, ball(what), 1.0),
        }
    }
    let [x, y] = [field.x, field.y].map(|n| (n + 0.5).rem_euclid(FIELD as f64) as f32 * side);
    let [dx, dy] = [[0.0, -1.0], [-1.0, 0.0], [0.0, 1.0], [1.0, 0.0]][field.way as usize & 3];
    // An arrow: the way the hero runs.
    for (colour, size) in [(BLACK, 1.25), (WHITE, 0.9)] {
        let r = side * 1.1 * size;
        let foot = |turn: f32| [x - dx * r * 0.7 + dy * r * 0.8 * turn, y - dy * r * 0.7 + dx * r * 0.8 * turn];
        pen.polygon(&[[x + dx * r, y + dy * r], foot(1.0), foot(-1.0)], colour);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn signs_stand_beside_each_other() {
        let mut taken = Taken::default();
        let at: [Point; 3] = std::array::from_fn(|_| taken.free([100.0, 100.0], 10.0));
        assert_eq!(at, [[100.0, 100.0], [100.0, 81.0], [119.0, 100.0]]);
    }
}
