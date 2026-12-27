// SPDX-License-Identifier: GPL-3.0-only
//! The map of the area in its own colours, where the player has been, with the ways in and terminals they saw; beside it the
//! way to go and the figures wanted on foot.

use super::deck::{button, pair, photo, small_meter};
use super::runs::{next_step, sentences};
use super::{Ask, Sight, P};
use crate::guide::Guide;
use crate::map::{FIELD_WIDTH, SCREEN_HEIGHT};
use crate::offer::yen;
use crate::party::Danger;
use crate::views::{AreaView, Mark, JUMP_HOUSE, LANTERN};
use mdpages::map::{At, Follow, Map, Open, Point};
use mdpages::signs::tick_in;
use mdpages::ui::{when, Colour, Pen};
use mdpages::Act;

const GOLD: Colour = [0xf2, 0xd1, 0x6b, 255];
const BLUE: Colour = [0x6b, 0xc7, 0xf2, 255];
const GREEN: Colour = [0x4b, 0xe3, 0x6b, 255];
const DARK: Colour = [0x0b, 0x0d, 0x12, 255];
/// Game pixels round the console's picture that the map opens with.
const AROUND: i32 = 24;
/// Units of the page from which on there is room for the side beside the map, and the map's height it needs.
const SIDE_FROM: f32 = 117.0;
const SIDE_HEIGHT: f32 = 48.0;
/// Units the lines above the map can take.
const ABOVE: f32 = 42.0;
/// The most letters of a name on the map.
const LETTERS: usize = 22;

/// Every name that has room beside its square: right of it, else left, never over another name or a mark. The run's place
/// comes first.
fn names(pen: &mut Pen, marks: &[Mark], party: &[Point], place: &dyn Fn(&Mark) -> Point, size: f32) {
    let letters = pen.size;
    let around = |[x, y]: Point, half: f32| [x - half, y - half, x + half, y + half];
    let mut taken: Vec<[f32; 4]> = party.iter().map(|&at| around(at, size * 0.75)).collect();
    taken.extend(marks.iter().map(|m| around(place(m), size / 2.0)));
    let mut named: Vec<&Mark> = marks.iter().filter(|m| !m.is_terminal() && !m.name.is_empty()).collect();
    named.sort_by_key(|m| m.goal.is_none());
    let (gap, high) = ((size * 0.25).max(2.0), letters * 1.2);
    for m in named {
        let mut name = if m.shop.is_some() { format!("¥ {}", m.name) } else { m.name.clone() };
        if name.chars().count() > LETTERS {
            name = name.chars().take(LETTERS - 1).collect::<String>().trim_end().to_string() + "…";
        }
        let (wide, [x, y]) = (pen.width_of(&name, letters), place(m));
        let half = if m.goal.is_some() { size * 0.8 } else { size / 2.0 };
        let (top, bottom) = (y - high / 2.0, y + high / 2.0);
        let free = |left: f32| {
            let inside = left >= 0.0 && left + wide <= pen.width && top >= 0.0 && bottom <= pen.height;
            inside && !taken.iter().any(|b| left < b[2] && left + wide > b[0] && top < b[3] && bottom > b[1])
        };
        let Some(left) = [x + half + gap, x - half - gap - wide].into_iter().find(|&left| free(left)) else { continue };
        taken.push([left - 2.0, top, left + wide + 2.0, bottom]);
        pen.fill(left - 2.0, top, wide + 4.0, high, [DARK[0], DARK[1], DARK[2], 210]);
        pen.text(&name, left, y + letters * 0.36, letters, if m.goal.is_some() { GREEN } else { GOLD });
    }
}

fn marks(pen: &mut Pen, map: &AreaView, at: &At, unit: f32) {
    let place = |m: &Mark| at.to([m.x as f32, m.y as f32]).map(f32::round);
    let scale = at.scale[0];
    let size = (24.0 * scale).max(2.5 * unit).round();
    for m in &map.marks {
        let [x, y] = place(m);
        let goal = m.goal.is_some();
        let side = if goal { (size * 1.6).round() } else { size };
        let thick = (side / if goal { 4.0 } else { 5.0 }).round().max(2.0);
        let (left, top) = ((x - side / 2.0).round(), (y - side / 2.0).round());
        if goal {
            pen.fill(left, top, side, side, [GREEN[0], GREEN[1], GREEN[2], 90]);
        }
        pen.edge(left - 1.0, top - 1.0, side + 2.0, side + 2.0, thick + 2.0, DARK);
        pen.edge(left, top, side, side, thick, if goal { GREEN } else if m.is_terminal() { BLUE } else { GOLD });
    }
    // The player's character glides from one step to the next with the map.
    let me = at.target.map(|me| at.to(me));
    let party: Vec<Point> = me.into_iter().chain(map.party.iter().skip(1).map(|p| at.to([p.x as f32, p.y as f32]))).collect();
    names(pen, &map.marks, &party, &place, size);
    for (n, &[x, y]) in party.iter().enumerate().rev() {
        let r = (10.0 * scale).max(1.5 * unit) * if n == 0 { 1.0 } else { 0.75 };
        pen.circle(x, y, r * 1.17, 0.0, [0xd2, 0x3a, 0x3a, 255]);
        pen.circle(x, y, r * 0.83, 0.0, if n == 0 { [255; 4] } else { [0xb8, 0xc0, 0xcf, 255] });
    }
}

fn draw(pen: &mut Pen, s: Sight) {
    let map = &s.v.map;
    let Some(land) = &s.pages.laid.land else { return };
    // The console's picture and a little around it, in whole pixels for each of the map's dots of 4 by 4.
    let fit = (pen.width / (FIELD_WIDTH + 2 * AROUND) as f32).min(pen.height / (SCREEN_HEIGHT + 2 * AROUND) as f32);
    let open = Open::At(((fit * 4.0).floor() / 4.0).max(0.25));
    let target = map.party.first().map(|me| [me.x as f32, me.y as f32]);
    let key = map.area.to_string();
    let shown = Map {
        unseen: s.pages.laid.unseen.as_ref(),
        follow: if s.pages.track { Follow::Walking } else { Follow::Never },
        ..Map::new(&key, land, target, open)
    };
    s.pages.view.draw(pen, s.room.now, &shown, |pen, at| marks(pen, map, at, s.room.unit));
}

fn danger(p: &mut P, v: &Danger) {
    p.el("div", &["warning"], |p| {
        for m in &v.members {
            p.el("div", &["who"], |p| {
                p.say("span", &[], &m.name);
                p.el("div", &["meters"], |p| {
                    small_meter(p, m.physical, false);
                    small_meter(p, m.mental, true);
                });
            });
        }
        p.say("span", &["count"], &format!("{} other{} here", v.others, if v.others == 1 { "" } else { "s" }));
    });
}

/// An arrow this many eighths of a turn from north.
fn compass(pen: &mut Pen, octant: i32) {
    let (sin, cos) = (octant as f32 * std::f32::consts::FRAC_PI_4).sin_cos();
    let half = pen.width / 2.0;
    let corner = |[x, y]: Point| [half + (x * cos - y * sin) * half, half + (x * sin + y * cos) * half];
    let shape = [[0.0, -1.0], [1.0, 0.0], [0.28, 0.0], [0.28, 1.0], [-0.28, 1.0], [-0.28, 0.0], [-1.0, 0.0]];
    pen.polygon(&shape.map(corner), pen.colour);
}

/// The way to go, and the figures of the one the player has chosen.
fn side<'a>(p: &mut P<'a>, s: Sight<'a>, guide: &'a Guide) {
    let (v, run) = (s.v, &s.v.run);
    let me = &guide.crew[guide.selected];
    let health = v.party.get(guide.selected).unwrap_or(&v.party[0]);
    p.el("div", &["side"], |p| {
        let two = |p: &mut P, title: &str, words: &str| {
            p.say("div", &["title"], title);
            p.say("div", &["price"], words);
        };
        match &v.destination {
            Some(to) if to.run || s.pages.goals_on => {
                p.el("div", &["way"], |p| {
                    p.ornament(&["compass"], |pen| compass(pen, to.octant));
                    p.say("div", &["title"], to.direction);
                });
                p.say("div", &["price"], &to.name);
            }
            _ if run.on => two(p, &run.next_place().district_name, if run.street { "Take a taxi" } else { "Next district" }),
            _ if v.map.area == JUMP_HOUSE => two(p, "Jump House", "Fixer in back"),
            _ if v.map.area == LANTERN => two(p, &v.map.name, "Meet Ricky"),
            _ => p.say("div", &["title"], &me.name),
        }
        p.el("div", &["person"], |p| {
            photo(p, s, me.face.as_ref(), 23.0);
            p.el("div", &["details"], |p| {
                p.say("div", &["price"], &yen(v.party[0].nuyen));
                for (name, value, usual) in [("HP", health.physical, "body"), ("Mind", health.mental, "mind")] {
                    p.say("div", &[if value <= 3 { "danger" } else { usual }], &format!("{name} {}%", value * 10));
                }
            });
        });
        let weapon = &me.weapon;
        match (weapon.rounds, weapon.clips) {
            (Some(rounds), Some(clips)) => {
                let of = me.capacity.map_or(String::new(), |most| format!("/{most}"));
                pair(p, ["", "Rounds"], [if rounds == 0 { "danger" } else { "note" }, &format!("{rounds}{of}")]);
                pair(p, ["", "Clips"], ["note", &clips.to_string()]);
            }
            (Some(left), None) => p.say("div", &["note"], &format!("{left} left")),
            _ => {}
        }
    });
}

/// What the marks mean, for a page with room to say it.
fn legend(map: &AreaView) -> String {
    let mut words = String::from("Gold: a way in or out, named where there is room. Blue: a terminal.");
    if map.marks.iter().any(|m| m.shop.is_some()) {
        words += " ¥: a shop (Shops tab).";
    }
    if map.marks.iter().any(|m| m.goal.is_some()) {
        words += " Green: the run's next place.";
    }
    words
}

/// The goal in hand on a low screen; a new one anywhere for a while.
fn goal_bar(p: &mut P, s: Sight) {
    let v = &s.v.goals;
    let (fresh, words, title) = match (s.pages.fresh, &v.current) {
        (Some((title, _)), _) => (true, "New goal:", title.to_string()),
        _ if !s.low() => return,
        (None, Some(goal)) => (false, "Goal:", goal.title.into()),
        (None, None) if v.done > 0 => (false, "Goals:", format!("All {} open goals done.", v.done)),
        _ => return,
    };
    p.button(&["goalbar", when(fresh, "fresh")], Act::Open("goals"), |p| {
        p.say("b", &[], words);
        p.say("span", &[], &title);
    });
}

pub fn map<'a>(p: &mut P<'a>, s: Sight<'a>, guide: &'a Guide) {
    let (map, run) = (&s.v.map, &s.v.run);
    p.el("div", &["map", when(s.narrow(), "skinny")], |p| {
        p.el("div", &["head"], |p| {
            if !map.on {
                return p.say("div", &["where"], "No area yet: the map shows while you walk one.");
            }
            let seen = (map.seen_count as f32 / (map.width * map.height) as f32 * 100.0).round();
            p.say("div", &["where"], &format!("{seen}% seen."));
            button(p, &[], Ask::Centre, "Centre");
            p.button(&["track"], Act::Do(Ask::Track), |p| {
                p.el("span", &["check"], |p| {
                    if s.pages.track {
                        p.ornament(&["sign"], tick_in);
                    }
                });
                p.text("Track");
            });
            button(p, &[], Ask::NewMap, s.twice(Ask::NewMap, "New map"));
        });
        if s.v.danger.on {
            danger(p, &s.v.danger);
        }
        match (run.on, s.low()) {
            (true, true) => p.say("div", &["next"], &next_step(run)),
            (true, false) => p.el("div", &["card"], |p| sentences(run).iter().for_each(|words| p.say("div", &[], words))),
            (false, false) => p.say("div", &["card"], "No run taken. A fixer gives them (in Redmond, the Jump House)."),
            (false, true) => {}
        }
        if !s.low() && map.on {
            p.say("div", &["card tag"], &legend(map));
        }
        if s.pages.goals_on && !(s.low() && run.on) {
            goal_bar(p, s);
        }
        if !map.on {
            return;
        }
        p.el("div", &["stage"], |p| {
            p.grip(&["land"], Act::Do(Ask::Map), move |pen| draw(pen, s));
            if s.room.units() >= SIDE_FROM && s.room.height / s.room.unit - ABOVE > SIDE_HEIGHT {
                side(p, s, guide);
            }
        });
    });
}
