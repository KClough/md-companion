// SPDX-License-Identifier: GPL-3.0-only
//! The level's map with the hero, the ladders of the City and, when asked for, what the level waits for and where.

use super::{picture_name, Ask, Pages, P};
use crate::puzzles::{far, marks, At as Place, Mark, Spot};
use crate::status::Seen;
use mdpages::artmap::Picture;
use mdpages::map::{At, Follow, Map, Open};
use mdpages::ui::{when, Colour, Pen, PictureId, Tap};
use mdpages::{Act, Room};

/// Level pixels across the map as it opens: a little under four screens of the game.
const ACROSS: f32 = 1200.0;
/// The marks' letters and how far a tap may miss, in layout units.
const LETTER: f32 = 4.6;
const REACH: f32 = 6.0;
/// What of the console's picture shows the playfield: the bottom four rows are the window.
const SCREEN: [f32; 2] = [320.0, 192.0];
const LETTERS: [&str; 8] = ["A", "B", "C", "D", "E", "F", "G", "H"];

const BLACK: Colour = [0, 0, 0, 255];
const WHITE: Colour = [255; 4];
const PUZZLE: Colour = [0xff, 0xe2, 0x5b, 255];
const SECRET: Colour = [0x8a, 0xdc, 0xff, 255];
const READY: Colour = [0x5d, 0xff, 0x8a, 255];
const NEED: Colour = [0xff, 0xa3, 0x5c, 255];
const LADDER: Colour = [0x70, 0xed, 0xff, 255];
const HERO: Colour = [0xff, 0xe0, 0x82, 255];

fn shown(v: &Seen) -> Vec<Mark> {
    marks(v.spots.iter().enumerate())
}

/// The mark and the spot the words are about: the one tapped, or else the one nearest the hero.
fn chosen(all: &[Mark], picked: Option<(Place, usize)>, hero: Place) -> Option<(usize, usize)> {
    let near = |to| (0..all.len()).min_by(|&a, &b| far(all[a].at, to).total_cmp(&far(all[b].at, to)));
    let tapped = picked.and_then(|(at, _)| near(at).filter(|&m| far(all[m].at, at) < 40.0));
    match (tapped, picked) {
        (Some(mark), Some((_, n))) => Some((mark, n % all[mark].spots.len())),
        _ => near(hero).map(|mark| (mark, 0)),
    }
}

fn ready(spot: &Spot) -> bool {
    spot.needs.iter().all(|n| n.ok)
}

/// What the drawing needs beyond the map.
struct Over<'a> {
    seen: &'a Seen,
    marks: Vec<Mark>,
    picked: Option<(Place, usize)>,
    pictures: Vec<(Place, PictureId, [f32; 2])>,
    /// The size of the letters and of the screen's own dot.
    letter: f32,
    ratio: f32,
}

fn place(at: &At, p: Place) -> [f32; 2] {
    at.to([p[0] as f32, p[1] as f32])
}

/// A line with a dark rim.
fn route(pen: &mut Pen, at: &At, a: Place, b: Place, colour: Colour, ratio: f32) {
    let (from, to) = (place(at, a), place(at, b));
    pen.line(from, to, 7.0 * ratio, BLACK);
    pen.line(from, to, 3.5 * ratio, colour);
}

fn disc(pen: &mut Pen, [x, y]: [f32; 2], r: f32, fill: Colour, words: &str, over: &Over) {
    pen.circle(x, y, r + over.ratio, 0.0, BLACK);
    pen.circle(x, y, r - over.ratio, 0.0, fill);
    if !words.is_empty() {
        let size = over.letter.round();
        let long = pen.width_of(words, size);
        pen.text(words, x - long / 2.0, y + size * 0.36, size, BLACK);
    }
}

/// The things' own pictures, the marks, and for the chosen one where its conditions are and where it happens.
fn guide(pen: &mut Pen, at: &At, over: &Over) {
    let (seen, px) = (over.seen, over.letter);
    let large = at.scale[0] > 0.5 * over.ratio;
    for &(spot, picture, [w, h]) in &over.pictures {
        let dot = (at.scale[0] * 1.6).round().max(1.0);
        let [x, y] = place(at, spot);
        let own = at.scale[0];
        pen.picture(picture, x - (dot - own) * w / 2.0, y - (dot - own) * h, dot * w, dot * h);
    }
    let size = if large { 0.62 } else { 0.4 } * px;
    for mark in &over.marks {
        let spots = || mark.spots.iter().map(|&n| &seen.spots[n]);
        let colour = if spots().any(ready) {
            READY
        } else if spots().any(|s| !s.secret) {
            PUZZLE
        } else {
            SECRET
        };
        let words = match mark.spots.len() {
            _ if !large => String::new(),
            1 => "?".to_string(),
            n => n.to_string(),
        };
        disc(pen, place(at, mark.at), size, colour, &words, over);
    }
    let Some((mark, n)) = chosen(&over.marks, over.picked, seen.hero()) else { return };
    let from = over.marks[mark].at;
    let spot = &seen.spots[over.marks[mark].spots[n]];
    if let (Some(leads), Some(to)) = (spot.leads, spot.to) {
        route(pen, at, to, leads, READY, over.ratio);
    }
    if let Some(to) = spot.to {
        route(pen, at, from, to, READY, over.ratio);
    }
    for need in spot.needs.iter().filter_map(|n| n.at) {
        route(pen, at, from, need, NEED, over.ratio);
    }
    // Badges beside the ring and beside each other, never one on top of another.
    let ring = place(at, from);
    let mut taken = vec![(ring, 1.15 * px)];
    let needs = spot.needs.iter().filter_map(|n| n.at).zip(LETTERS).map(|(at, letter)| (at, NEED, letter));
    let results = spot.to.map(|to| (to, READY, "!")).into_iter().chain(spot.leads.map(|to| (to, READY, ">")));
    for (to, colour, words) in needs.chain(results) {
        let r = 0.8 * px;
        let [x, y] = place(at, to);
        // At the edge, on the way there, when the place itself is out of sight.
        let held = [x.min(pen.width - px).max(px), y.min(pen.height - px).max(px)];
        let free = |q: [f32; 2], taken: &[([f32; 2], f32)]| taken.iter().all(|(t, size)| (t[0] - q[0]).hypot(t[1] - q[1]) >= size + r);
        let first = (held[1] - ring[1]).atan2(held[0] - ring[0]);
        let around = (0..6).flat_map(|away| (0..12).map(move |turn| (away, turn))).map(|(away, turn)| {
            let side = if turn % 2 != 0 { -1.0 } else { 1.0 };
            let angle = first + side * ((turn + 1) / 2) as f32 * std::f32::consts::PI / 6.0;
            let out = (2.0 + away as f32 * 0.8) * px;
            [ring[0] + angle.cos() * out, ring[1] + angle.sin() * out]
        });
        let inside = |q: &[f32; 2]| q[0] >= r && q[1] >= r && q[0] <= pen.width - r && q[1] <= pen.height - r;
        let best = if free(held, &taken) { held } else { around.filter(inside).find(|&q| free(q, &taken)).unwrap_or(held) };
        taken.push((best, r));
        disc(pen, best, r, colour, words, over);
    }
    for (width, colour) in [(9.0, BLACK), (5.0, WHITE)] {
        let thick = width * over.ratio;
        pen.circle(ring[0], ring[1], 1.05 * px + thick / 2.0, thick, colour);
    }
}

fn overlay(pen: &mut Pen, at: &At, over: &Over) {
    let (seen, dot) = (over.seen, over.ratio);
    let camera = [seen.camera_x as f32, seen.camera_y as f32];
    let [x, y] = at.to([camera[0].max(0.0), camera[1].max(0.0)]);
    let [right, bottom] = at.to([(camera[0] + SCREEN[0]).min(4096.0), (camera[1] + SCREEN[1]).min(1024.0)]);
    pen.edge(x, y, right - x, bottom - y, 2.0 * dot, WHITE);
    for ladder in &seen.ladders {
        let (top, low) = (at.to([ladder.x as f32, ladder.top as f32]), at.to([ladder.x as f32, ladder.bottom as f32]));
        for side in [-3.0, 3.0] {
            pen.line([top[0] + side * dot, top[1]], [low[0] + side * dot, low[1]], 2.0 * dot, LADDER);
        }
        let mut rung = top[1] + 2.0 * dot;
        while rung < low[1] {
            pen.line([top[0] - 3.0 * dot, rung], [top[0] + 3.0 * dot, rung], 2.0 * dot, LADDER);
            rung += 5.0 * dot;
        }
    }
    if seen.guide.puzzles || seen.guide.secrets {
        guide(pen, at, over);
    }
    let [x, y] = place(at, seen.hero());
    pen.circle(x, y, 9.5 * dot, 0.0, BLACK);
    pen.circle(x, y, 8.0 * dot, 0.0, HERO);
}

impl Pages {
    /// A tap that is no drag: the mark under it, and at another tap on the same one the next of its spots.
    pub(super) fn tap_map(&mut self, tap: Tap) {
        let (Some(at), Some(v)) = (self.view.place(tap.at), self.watched.seen()) else { return };
        let all = shown(v);
        let at = [at[0] as i32, at[1] as i32];
        let under = (0..all.len()).filter(|&m| far(all[m].at, at) < self.reach.get());
        let best = under.min_by(|&a, &b| far(all[a].at, at).total_cmp(&far(all[b].at, at)));
        let was = chosen(&all, self.picked, v.hero());
        self.picked = best.map(|best| (all[best].at, was.filter(|w| w.0 == best).map_or(0, |w| w.1 + 1)));
    }

    pub(super) fn map<'a>(&'a self, p: &mut P<'a>, v: &'a Seen, made: Option<&'a Picture>, room: Room<'a>) {
        if v.level == 0 {
            return p.say("div", &["gods"], "Start a level to see this.");
        }
        let area = format!("gods-{}", v.level);
        let Some(made) = made.filter(|made| made.key.split('#').next() == Some(&area)) else {
            return p.say("div", &["gods"], "Loading map");
        };
        let all = shown(v);
        let pictures = v.things.iter().filter_map(|t| {
            let art = v.art.get(&t.id)?;
            let picture = room.picture(&picture_name(t.id, self.look.as_ref()?))?;
            Some((t.at, picture, [(art.width * 8) as f32, (art.height * 8) as f32]))
        });
        let letter = LETTER * room.unit;
        let over = Over { seen: v, marks: shown(v), picked: self.picked, pictures: pictures.collect(), letter, ratio: room.ratio };
        let open = if self.whole { Open::Fit } else { Open::At(room.width / ACROSS) };
        let key = format!("{}-{}", made.key, self.whole);
        p.el("div", &["gods", "map"], |p| {
            p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                let target = Some([v.x as f32, v.y as f32]);
                let map = Map { follow: Follow::Walking, ..Map::new(&key, &made.land, target, open) };
                self.view.draw(pen, room.now, &map, |pen, at| {
                    self.reach.set(REACH * over.letter / LETTER / at.scale[0]);
                    overlay(pen, at, &over);
                });
            });
            self.words(p, v, &all);
        });
    }

    fn words<'a>(&self, p: &mut P<'a>, v: &Seen, all: &[Mark]) {
        let guide = v.guide;
        let asked = guide.puzzles || guide.secrets;
        p.el("div", &["pick"], |p| {
            for (on, ask, words) in [
                (guide.puzzles, Ask::Puzzles, if guide.puzzles { "Puzzles on" } else { "Puzzles off" }),
                (guide.secrets, Ask::Secrets, if guide.secrets { "Secrets on" } else { "Secrets off" }),
                (false, Ask::Whole, if self.whole { "Near me" } else { "Whole map" }),
            ] {
                p.button(&["goal", when(on, "on")], Act::Do(ask), |p| p.text(words));
            }
        });
        // Room for a heading and three conditions, so that the map keeps its size from mark to mark.
        p.el("div", &["lines", when(asked, "full")], |p| {
            let Some((mark, n)) = chosen(all, self.picked, v.hero()) else {
                return p.el("div", &["key"], |p| {
                    if asked {
                        p.say("span", &[], "Nothing left to do here");
                    } else {
                        p.say("span", &["hero"], "● Hero");
                        p.say("span", &[], "□ View");
                        if !v.ladders.is_empty() {
                            p.say("span", &["rung"], "H Ladder");
                        }
                    }
                });
            };
            let spots = &all[mark].spots;
            let spot = &v.spots[spots[n]];
            p.el("div", &["line", "head"], |p| {
                p.say("span", &[], &spot.title);
                if spots.len() > 1 {
                    p.say("span", &["end"], &format!("{} of {}, tap", n + 1, spots.len()));
                }
            });
            let mut letters = LETTERS.iter();
            for need in &spot.needs {
                let letter = need.at.and_then(|_| letters.next());
                let text = letter.map_or_else(|| need.text.clone(), |l| format!("{l}  {}", need.text));
                p.el("div", &["line", if need.ok { "yes" } else { "no" }], |p| {
                    p.say("span", &[], &text);
                    p.say("span", &["end"], if need.ok { "yes" } else { "not yet" });
                });
            }
            if spot.needs.is_empty() {
                p.say("div", &["line"], "Go past the ring, that is all.");
            }
        });
    }
}
