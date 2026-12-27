// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the floor David is on, lying as in the game's own menu, with the rooms he has seen, the ways through
//! their walls and his place.

use super::{Ask, Sight, P};
use crate::floormap::{FloorMapView, Kind, SIZE};
use crate::status::room_label;
use mdpages::map::Point;
use mdpages::ui::{Colour, Pen};
use mdpages::Act;
use shared::zoom::{Land, Zoom};

const DARK: Colour = [0x0b, 0x0d, 0x12, 255];
const ROOM: Colour = [0x33, 0x3d, 0x52, 255];
const HERE: Colour = [0x4f, 0x62, 0x88, 255];
const WALL: Colour = [0xe8, 0xc8, 0x60, 255];
const AHEAD: Colour = [0x5c, 0xe1, 0xe6, 255];
const GOAL: Colour = [0x8b, 0xe9, 0xa0, 255];
const WHITE: Colour = [255; 4];

/// Each thing's colour and its words in the key.
const THINGS: [(Kind, Colour, &str); 7] = [
    (Kind::Chest, [0xff, 0xd2, 0x00, 255], "Gold: chest"),
    (Kind::Opened, [0xff, 0xd2, 0x00, 255], "Empty: opened"),
    (Kind::Key, WHITE, "White box: key"),
    (Kind::Switch, [0xff, 0x9f, 0x4a, 255], "Orange: switch"),
    (Kind::Lock, [0xff, 0x6b, 0x5e, 255], "Red: shut"),
    (Kind::Save, [0xc9, 0xb3, 0xff, 255], "S: save"),
    (Kind::Fountain, [0xff, 0x9a, 0xd5, 255], "+: heals"),
];

fn cell(v: &FloorMapView, x: i32, y: i32) -> i32 {
    if (0..SIZE).contains(&x) && (0..SIZE).contains(&y) { v.cells[(y * SIZE + x) as usize] } else { 0 }
}

/// The key under the map, only for what is on it.
fn key(v: &FloorMapView) -> impl Iterator<Item = &'static str> + '_ {
    let ahead = (0..).zip(&v.ways).any(|(i, w): (i32, _)| {
        let (x, y) = (i % SIZE, i / SIZE);
        let open = |x2: i32, y2: i32| cell(v, x, y) == 0 || cell(v, x2, y2) == 0;
        w & 1 != 0 && open(x - 1, y) || w & 2 != 0 && open(x, y - 1)
    });
    let is_pad = |kind: Kind| kind == Kind::Teleporter;
    let parts = [
        (true, if v.here.is_some() { "White: David" } else { "This room is not on the game's map" }),
        (ahead, "Blue: a way not taken yet"),
        (v.marks.iter().any(|m| !is_pad(m.kind)), "Arrow: stairs"),
        (v.marks.iter().any(|m| is_pad(m.kind)), "Ring: teleporter"),
        (v.path.as_ref().is_some_and(|path| !path.is_empty()), "Green: to your goal"),
    ];
    let things = THINGS.iter().map(move |&(kind, _, words)| (v.things.iter().flatten().any(|t| t.kind == kind), words));
    parts.into_iter().chain(things).filter(|part| part.0).map(|part| part.1)
}

pub fn map<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a FloorMapView) {
    p.el("div", &["lc"], |p| {
        p.say("div", &["place"], &room_label(v.floor << 8));
        p.grip(&["plan"], Act::Do(Ask::Map), move |pen| {
            let lie = land(v, [pen.width, pen.height]);
            s.pages.lie.set(Some(lie));
            draw(pen, v, lie, s.pages.zoom);
        });
        super::key(p, key(v));
        p.el("div", &["bar"], |p| super::guide_button(p, Ask::Marks, s.guide.marks, "Show chests and switches", "Hide chests and switches"));
    });
}

/// Units of the map in half a room's width, so that the largest zoom is a close one.
const FINE: f32 = 4.0;

/// Where a place in cells lies, in the map's units.
fn lay([x, y]: [f64; 2]) -> Point {
    [(x - y) as f32 * FINE, (x + y) as f32 * FINE / 2.0]
}

/// How the map lies in its box.
fn land(v: &FloorMapView, room: Point) -> Land {
    let middle = |i: i32| [f64::from(i % SIZE) + 0.5, f64::from(i / SIZE) + 0.5];
    let seen = (0..).zip(&v.cells).filter(|(_, room)| **room != 0).map(|(i, _)| middle(i));
    let mut land = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
    for at in seen.chain(v.path.iter().flatten().copied()) {
        let [x, y] = lay(at);
        land = [land[0].min(x), land[1].min(y), land[2].max(x), land[3].max(y)];
    }
    if land[0] > land[2] {
        land = [0.0, 0.0, SIZE as f32 * FINE, SIZE as f32 * FINE / 2.0];
    }
    let edge = [1.4 * FINE, 0.7 * FINE];
    let sides = [land[0] - edge[0], land[1] - edge[1], land[2] + edge[0], land[3] + edge[1]];
    Land { sides, here: v.here.as_ref().map(|here| lay([here.x, here.y])), room, most: room[0] * 0.08 / FINE }
}

/// A circle's line of this thickness, half of it outside.
fn ring(pen: &mut Pen, [x, y]: Point, radius: f32, thick: f32, colour: Colour) {
    pen.circle(x, y, radius + thick / 2.0, thick, colour);
}

fn draw(pen: &mut Pen, v: &FloorMapView, lie: Land, zoom: Option<Zoom>) {
    let (w, h) = (pen.width, pen.height);
    let plan = lie.plan(zoom);
    // Half a room's width.
    let half = plan.cell * FINE;
    let at = |x: f64, y: f64| -> Point {
        let [a, b] = lay([x, y]);
        [w / 2.0 + (a - plan.centre[0]) * plan.cell, h / 2.0 + (b - plan.centre[1]) * plan.cell]
    };
    pen.fill(0.0, 0.0, w, h, DARK);
    // A cell reaches a little under the next, or the dark would show between two of one room.
    let lap = f64::from(0.7 / half);
    for (i, &room) in (0..).zip(&v.cells).filter(|(_, room)| **room != 0) {
        let (x, y) = (f64::from(i % SIZE), f64::from(i / SIZE));
        let colour = if v.here.as_ref().is_some_and(|here| here.room == room) { HERE } else { ROOM };
        pen.polygon(&[at(x, y), at(x + 1.0 + lap, y), at(x + 1.0 + lap, y + 1.0 + lap), at(x, y + 1.0 + lap)], colour);
    }

    // The walls, left open in the middle where there is a way through.
    let thick = (half * 0.09).max(2.0);
    let mut wall = |x: i32, y: i32, [dx, dy]: [f64; 2], [a, b]: [i32; 2], way: bool| {
        if a == b {
            return;
        }
        let along = |t: f64| [f64::from(x) + dx * t, f64::from(y) + dy * t];
        let mut line = |from: [f64; 2], to: [f64; 2], thick: f32, colour| pen.line(at(from[0], from[1]), at(to[0], to[1]), thick, colour);
        let parts: &[(f64, f64)] = if way { &[(0.0, 0.28), (0.72, 1.0)] } else { &[(0.0, 1.0)] };
        parts.iter().for_each(|&(from, to)| line(along(from), along(to), thick, WALL));
        if way && (a == 0 || b == 0) {
            // Into a room not seen yet: a short tongue out of the opening.
            let out = if a != 0 { 0.34 } else { -0.34 };
            let [mx, my] = along(0.5);
            line([mx, my], [mx + dy * out, my + dx * out], (half * 0.2).max(3.0), AHEAD);
        }
    };
    for y in 0..=SIZE {
        for x in 0..=SIZE {
            let ways = if x < SIZE && y < SIZE { v.ways[(y * SIZE + x) as usize] } else { 0 };
            wall(x, y, [0.0, 1.0], [cell(v, x - 1, y), cell(v, x, y)], ways & 1 != 0);
            wall(x, y, [1.0, 0.0], [cell(v, x, y - 1), cell(v, x, y)], ways & 2 != 0);
        }
    }

    let size = (half * 0.32).max(5.0);
    for m in &v.marks {
        let [x, y] = at(m.x, m.y);
        for (thick, colour) in [(thick + 3.0, DARK), (thick, WALL)] {
            if m.kind == Kind::Teleporter {
                ring(pen, [x, y], size * 0.8, thick, colour);
                continue;
            }
            let d = if m.kind == Kind::Up { -1.0 } else { 1.0 };
            let corners = [[x, y + size * d], [x + size, y - size * 0.7 * d], [x - size, y - size * 0.7 * d]];
            (0..3).for_each(|i| pen.line(corners[i], corners[(i + 1) % 3], thick, colour));
        }
    }

    if let Some(path) = v.path.as_deref().filter(|path| !path.is_empty()) {
        let thick = (half * 0.1).max(3.0);
        path.windows(2).for_each(|two| pen.line(at(two[0][0], two[0][1]), at(two[1][0], two[1][1]), thick, GOAL));
        let [x, y] = path[path.len() - 1];
        ring(pen, at(x, y), (half * 0.34).max(7.0), thick, GOAL);
    }
    for t in v.things.iter().flatten() {
        draw_thing(pen, t.kind, at(t.x, t.y), (half * 0.17).max(4.0), thick);
    }
    if let Some(here) = &v.here {
        let ([x, y], r) = (at(here.x, here.y), (half * 0.2).max(4.0));
        pen.circle(x, y, r + 2.0, 0.0, DARK);
        pen.circle(x, y, r, 0.0, WHITE);
    }
}

/// `m` is about half its size.
fn draw_thing(pen: &mut Pen, kind: Kind, [x, y]: Point, m: f32, thick: f32) {
    let colour = THINGS.iter().find(|t| t.0 == kind).map_or(WHITE, |t| t.1);
    match kind {
        Kind::Switch => {
            pen.circle(x, y, m + 1.0, 0.0, DARK);
            return pen.circle(x, y, m, 0.0, colour);
        }
        Kind::Lock => {
            for (thick, colour) in [(thick + 4.0, DARK), (thick + 1.0, colour)] {
                pen.line([x - m, y - m], [x + m, y + m], thick, colour);
                pen.line([x + m, y - m], [x - m, y + m], thick, colour);
            }
            return;
        }
        _ => {}
    }
    let mut block = |dx: f32, dy: f32, w: f32, h: f32, colour| pen.fill(x + dx - w / 2.0, y + dy - h / 2.0, w, h, colour);
    block(0.0, 0.0, m * 2.2 + 4.0, m * 2.2 + 4.0, DARK);
    match kind {
        Kind::Save => {
            // An S of five bars.
            let (wide, bar) = (m * 1.7, m * 0.42);
            [-0.85, 0.0, 0.85].into_iter().for_each(|row| block(0.0, row * m, wide, bar, colour));
            block(-wide / 2.0 + bar / 2.0, -m * 0.42, bar, m * 0.85, colour);
            block(wide / 2.0 - bar / 2.0, m * 0.42, bar, m * 0.85, colour);
        }
        Kind::Fountain => {
            block(0.0, 0.0, m * 2.2, m * 0.8, colour);
            block(0.0, 0.0, m * 0.8, m * 2.2, colour);
        }
        _ => {
            block(0.0, 0.0, m * 2.2, m * 2.2, colour);
            if kind == Kind::Opened {
                block(0.0, 0.0, m * 1.2, m * 1.2, DARK);
            }
        }
    }
}
