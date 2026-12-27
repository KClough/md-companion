// SPDX-License-Identifier: GPL-3.0-only
//! What is drawn on the level's map: a mark for each of the game's records, the danger zones, what must not be shot, and the
//! way to fuel. And the lines of the key that say what they are.

use super::{KEEP_KEY, ZONE_KEY};
use crate::map::{Kind, LevelView, Line};
use crate::tactics::Tactics;
use mdpages::map::Point;
use mdpages::ui::{Colour, Pen};
use shared::marks::{mark, Look, Shape};
use std::collections::HashSet;

const WHITE: Colour = [255; 4];
const WAY: Colour = [0xff, 0xd6, 0x0a, 255];
const ENEMIES: [Colour; 5] =
    [[0xff, 0x5a, 0x4d, 255], [0xff, 0x9f, 0x1a, 255], [0xff, 0x6f, 0xcf, 255], [0xc7, 0x7d, 0xff, 255], [0xff, 0xd0, 0xc8, 255]];

pub fn look(legend: &[Line], line: usize) -> Look {
    let look = |shape, [r, g, b]: [u8; 3], size| Look { shape, colour: [r, g, b, 255], size };
    match legend[line].r#type {
        Kind::Goal => look(Shape::Diamond, [0xff, 0x2d, 0x2d], 2.5),
        Kind::Enemy => {
            let before = legend[..line].iter().filter(|l| l.r#type == Kind::Enemy).count();
            Look { shape: Shape::Triangle, colour: ENEMIES[before % ENEMIES.len()], size: 1.9 }
        }
        Kind::Fuel => look(Shape::Circle, [0xff, 0xd6, 0x0a], 1.9),
        Kind::Ammo => look(Shape::Circle, [0x4c, 0xc9, 0xf0], 1.9),
        Kind::Armour => look(Shape::Cross, [0x7c, 0xfc, 0x5a], 2.1),
        Kind::People => look(Shape::Circle, [255; 3], 1.5),
        Kind::Landing => look(Shape::Pad, [0x2f, 0x6b, 0xff], 2.6),
        Kind::Structure => look(Shape::Square, [0x45, 0x49, 0x53], 0.9),
    }
}

/// The marks of the map. `place` turns tenths of a square into pixels, `size` gives a mark's width for that of its look. A
/// line shown alone (`only`) has a white ring round each mark, and is shown even if its mission is not revealed yet. Of what
/// is gone only missions and buildings are marked.
pub fn marks(pen: &mut Pen, map: &LevelView, place: &dyn Fn(i32, i32) -> Point, size: &dyn Fn(f32) -> f32, hides: &HashSet<&str>, only: Option<usize>) {
    let (Some(legend), Some(marks)) = (&map.legend, &map.marks) else { return };
    let looks: Vec<(Look, bool, i32)> = (0..legend.len())
        .map(|n| {
            let kind = legend[n].r#type;
            let layer = if kind == Kind::Structure { 0 } else { 1 + (kind == Kind::Goal || kind == Kind::Landing) as i32 };
            (look(legend, n), only.map_or_else(|| !hides.contains(&legend[n].key()[..]), |only| only == n), layer)
        })
        .collect();
    let (wide, high) = (pen.width, pen.height);
    for layer in 0..3 {
        for m in marks {
            let alone = only == Some(m.line);
            let hidden = legend[m.line].is_hidden() && !alone;
            let Some(line) = (if hidden { m.other } else { Some(m.line) }) else { continue };
            let (look, shown, own) = looks[line];
            let kept = matches!(legend[line].r#type, Kind::Goal | Kind::Structure);
            if own != layer || !shown || m.gone && !alone && !kept {
                continue;
            }
            let [x, y] = place(m.x, m.y);
            let across = size(look.size);
            if x < -across || y < -across || x > wide + across || y > high + across {
                continue;
            }
            if alone && !m.gone {
                ring(pen, [x, y], across * 0.95, (across / 5.0).round().max(2.0), WHITE);
            }
            mark(pen, look, [x, y], across, m.gone);
        }
    }
}

fn ring(pen: &mut Pen, [x, y]: Point, radius: f32, thick: f32, colour: Colour) {
    pen.circle(x, y, radius + thick / 2.0, thick, colour);
}

/// A red cross: not to be shot.
pub fn keep(pen: &mut Pen, [x, y]: Point, across: f32) {
    let r = across / 2.0;
    for (thick, colour) in [(across / 2.4, WHITE), (across / 5.0, [0xe0, 0, 0, 255])] {
        for side in [r, -r] {
            pen.line([x - side, y - r], [x + side, y + r], thick.round().max(1.0), colour);
        }
    }
}

pub const ZONE: Colour = [255, 40, 0, 77];

/// The danger zones, under the marks.
pub fn zones(pen: &mut Pen, t: &Tactics, place: &dyn Fn(i32, i32) -> Point, hides: &HashSet<&str>) {
    if hides.contains(ZONE_KEY) {
        return;
    }
    // A zone is 512 world pixels, 80 tenths of a square.
    for [x, y] in t.zones.iter().map(|z| z.map(|n| n * 80)) {
        let ([x0, y0], [x1, y1]) = (place(x, y), place(x + 80, y + 80));
        pen.fill(x0, y0, x1 - x0, y1 - y0, ZONE);
    }
}

/// Over the marks: what makes the zones, what must not be shot, what the mission shown alone counts, and the way to fuel
/// when it is time to go there. `unit` is a mark's size.
pub fn over(pen: &mut Pen, map: &LevelView, t: &Tactics, place: &dyn Fn(i32, i32) -> Point, unit: f32, hides: &HashSet<&str>, only: Option<usize>) {
    let line = (unit / 4.0).round().max(2.0);
    let at = |&[x, y]: &[i32; 2]| place(x, y);
    if !hides.contains(ZONE_KEY) && only.is_none() {
        t.zone_at.iter().for_each(|to| ring(pen, at(to), unit * 1.5, line, [0xff, 0x80, 0, 255]));
    }
    if !hides.contains(KEEP_KEY) {
        t.keep.iter().for_each(|to| keep(pen, at(to), unit * 1.2));
    }
    let alone = only.and_then(|n| map.legend.as_ref()?.get(n)).map_or(0, |l| l.mission);
    for goal in t.goals.iter().filter(|g| alone > 0 && g.mission == alone) {
        goal.at.iter().for_each(|to| ring(pen, at(to), unit * 1.4, line, WHITE));
    }
    if let (Some(fuel), Some(here), 1..) = (&t.fuel, map.at, t.fuel_low) {
        let to = place(crate::map::tenths(fuel.x), crate::map::tenths(fuel.y));
        pen.line(place(here.x, here.y), to, line, WAY);
        ring(pen, to, unit * 1.5, line, WAY);
    }
}

/// The lines of the key in the order they are listed, the missions first. `revealed`: only missions the game has revealed.
pub fn lines(map: &LevelView, revealed: bool) -> Vec<(usize, &Line)> {
    let all = || map.legend.iter().flatten().enumerate();
    let missions = all().filter(|(_, l)| l.mission > 0 && !(revealed && l.is_hidden()));
    missions.chain(all().filter(|(_, l)| l.mission == 0)).collect()
}

pub fn title(line: &Line) -> String {
    if line.mission > 0 { format!("{}. {}", line.mission, line.name) } else { line.name.clone() }
}

/// By the game's own test where it is known, else when no target is left of what is not to be kept.
pub fn is_done(line: &Line) -> bool {
    line.mission > 0 && line.done.unwrap_or(line.total > 0 && line.left == 0 && line.protect.is_none())
}

/// How many are left of a line.
pub fn count(line: &Line) -> String {
    if line.total == 0 {
        String::new()
    } else if is_done(line) {
        "done".into()
    } else if line.left == line.total {
        line.total.to_string()
    } else {
        format!("{}/{}", line.left, line.total)
    }
}
