// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the floor as far as the player has found it, with what the menu's choices add, and beside it a list of
//! what is on it. It opens round the party; a pinch and a drag move it.

use super::caps::{larger, Caps};
use super::written::{mark_colour, side, Side, BACK};
use super::{guide_button, Ask, Pages, P};
use crate::panels::{AutomapView, SitdViews, FACING_NAMES};
use mdpages::crawl::{Plain, Sheet};
use mdpages::map::Point;
use mdpages::ui::{when, Colour, Own, Pen};
use mdpages::{Act, Room};
use shared::writer::{Letters, Writer};

const PAPER: Colour = [0x0b, 0x0d, 0x12, 255];
const WALL: Colour = [0x7a, 0x85, 0x9c, 255];
const WALL_EDGE: Colour = [0x98, 0xa3, 0xba, 255];
const FAR_WALL: Colour = [0x26, 0x2b, 0x36, 255];
const WALKED: Colour = [0x3e, 0x6b, 0xb0, 255];
/// Floor that was never walked: nearly black.
const UNWALKED: Colour = [0x0d, 0x10, 0x16, 255];
pub const OPEN: Colour = [0x5b, 0xb4, 0xe5, 255];
pub const SHUT: Colour = [0xe0, 0x98, 0x40, 255];
pub const UP: Colour = [0x5f, 0xd0, 0x7a, 255];
pub const DOWN: Colour = [0xe5, 0x73, 0x50, 255];
pub const CHEST: Colour = [0xf0, 0xc4, 0x46, 255];
pub const OPENED: Colour = [0x8a, 0x7f, 0x5c, 255];
pub const FOUNTAIN: Colour = [0x48, 0xd8, 0xe8, 255];
pub const PIT: Colour = [0x98, 0x58, 0xc8, 255];
pub const OTHER: Colour = [0x95, 0x86, 0xc4, 255];

pub fn map<'a>(p: &mut P<'a>, pages: &'a Pages, v: &'a SitdViews, room: Room<'a>) {
    let m = &v.automap;
    let toggle = |p: &mut P| {
        let hidden = v.unexplored == "hidden";
        p.button(&["fog", when(hidden, "on")], Act::Do(Ask::Unexplored), |p| p.text(if hidden { "Unexplored: Hidden" } else { "Unexplored: Shown" }));
    };
    let Some(party) = &m.party else {
        p.el("div", &["sitd", "map"], |p| {
            p.el("div", &["info"], |p| {
                p.say("div", &["sub"], "Enter the Labyrinth to show the floor map.");
                toggle(p);
            });
        });
        return;
    };
    let wide = room.width >= room.height * 1.15;
    let (width, height) = if wide {
        ((room.width - 44.0 * room.unit).min(room.height * 1.2), room.height)
    } else {
        (room.width, room.width.min(room.height - 40.0 * room.unit))
    };
    let turn = if pages.facing { FACING_NAMES.iter().position(|f| *f == party.facing).unwrap_or(0) as i32 } else { 0 };
    let letters = Letters::of(&room, super::style::STYLE.letters);
    p.el("div", &["sitd", "map", when(wide, "wide")], |p| {
        let own = Own { width: Some(width.max(96.0).floor()), height: Some(height.max(96.0).floor()), ..Own::default() };
        p.sized("div", &["chart"], own, |p| p.grip(&["floor"], Act::Do(Ask::Map), move |pen| chart(pen, pages, v, turn)));
        p.el("div", &["info"], |p| {
            p.say("div", &["sub"], &format!("X {}, Y {}, {}", party.x, party.y, party.facing));
            p.drawing(&["key"], move |pen| beside(pen, v, letters));
            guide_button(p, v.guide, super::BACK_WAY);
            p.button(&["up"], Act::Do(Ask::Heading), |p| p.text(if pages.facing { "Facing up" } else { "North up" }));
            toggle(p);
        });
    });
}

/// The list beside it, a size larger where all of it fits.
fn beside(pen: &mut Pen, v: &SitdViews, letters: Letters) {
    let way = v.way.as_ref().map(|way| (&*way.words, mark_colour("way")));
    let back = v.back.as_ref().map(|back| (&*back.words, BACK));
    let list = Side {
        cells: &v.automap.cells,
        marks: v.marks.as_deref().unwrap_or(&[]),
        ways: way.into_iter().chain(back).collect(),
        party: v.automap.party.as_ref(),
    };
    let large = larger(letters);
    let fits = side(&mut Caps(&mut Writer { pen: &mut *pen, letters: large, y: 0.0, trial: true }), &list, true);
    let usual = Letters { line: large.line, ..letters };
    side(&mut Caps(&mut Writer::new(pen, if fits { large } else { usual })), &list, fits);
}

fn chart(pen: &mut Pen, pages: &Pages, v: &SitdViews, turn: i32) {
    let m = &v.automap;
    // Only for where its squares go when it is turned.
    let sheet = Sheet { w: m.width, h: m.height, ..Sheet::default() };
    let party = m.party.as_ref().map(|p| sheet.turned([p.x, p.y], turn));
    let key = format!("{}:{}", m.floor, v.map_view);
    let whole = v.map_view == "whole";
    // The view goes back to the party at its next step; another floor, or another way to open, starts afresh.
    let plain = Plain { key: &key, size: [m.width, m.height], party, turn, track: true, whole, paper: PAPER };
    pages.floor.draw_own(pen, &plain, |pen, corner, cell| {
        let at = |x: i32, y: i32| {
            let [x, y] = sheet.turned([x, y], turn);
            [corner[0] + x as f32 * cell, corner[1] + y as f32 * cell]
        };
        squares(pen, m, cell, &at);
        places(pen, v, cell, &at);
        if let (Some(p), Some([x, y])) = (&m.party, party) {
            let facing = FACING_NAMES.iter().position(|f| *f == p.facing).unwrap_or(0) as i32;
            arrow(pen, [corner[0] + (x as f32 + 0.5) * cell, corner[1] + (y as f32 + 0.5) * cell], cell, (facing - turn) & 3);
        }
    });
}

fn squares(pen: &mut Pen, m: &AutomapView, cell: f32, at: &impl Fn(i32, i32) -> Point) {
    let cells = m.cells.as_bytes();
    let code = |x: i32, y: i32| cells.get((y * m.width + x) as usize).copied().unwrap_or(b' ');
    // A wall is seen once a square beside it, or at its corner, has been walked.
    let seen = |x: i32, y: i32| (-1..=1).any(|dy| (-1..=1).any(|dx| (0..m.width).contains(&(x + dx)) && y + dy >= 0 && code(x + dx, y + dy) == b','));
    let pad = (cell * 0.16).floor().max(1.0);
    let inner = (cell - pad * 2.0).max(1.0);
    for (x, y) in (0..m.height).flat_map(|y| (0..m.width).map(move |x| (x, y))) {
        let [px, py] = at(x, y);
        let kind = code(x, y);
        if kind == b' ' || px + cell <= 0.0 || py + cell <= 0.0 || px >= pen.width || py >= pen.height {
            continue;
        }
        if kind == b'#' {
            let near = seen(x, y);
            pen.fill(px, py, cell, cell, if near { WALL } else { FAR_WALL });
            if near && cell >= 4.0 {
                pen.fill(px, py, cell, 1.0, WALL_EDGE);
                pen.fill(px, py, 1.0, cell, WALL_EDGE);
            }
            continue;
        }
        pen.fill(px, py, cell, cell, if kind == b',' { WALKED } else { UNWALKED });
        let mut mark = |colour| pen.fill(px + pad, py + pad, inner, inner, colour);
        let (left, right) = (px + pad + 1.0, px + cell - pad - 1.0);
        let (top, foot, middle) = (py + pad + 1.0, py + cell - pad - 1.0, px + cell / 2.0);
        let centre = [middle, py + cell / 2.0];
        match kind {
            b'd' => mark(OPEN),
            b'l' => mark(SHUT),
            b'u' => {
                mark(UP);
                pen.polygon(&[[middle, top], [right, foot], [left, foot]], PAPER);
            }
            b'v' => {
                mark(DOWN);
                pen.polygon(&[[middle, foot], [right, top], [left, top]], PAPER);
            }
            b'c' => mark(CHEST),
            b'o' => pen.edge(px + pad, py + pad, inner, inner, (cell * 0.12).floor().max(1.0), OPENED),
            b'f' => pen.circle(centre[0], centre[1], (cell * 0.34).max(1.5), 0.0, FOUNTAIN),
            b'p' => pen.circle(centre[0], centre[1], (cell * 0.32).max(1.5), 0.0, PIT),
            b's' => mark(OTHER),
            _ => {}
        }
    }
}

/// The way as a green line through the squares, the way back as gold steps, and each mark's letter on its colour.
fn places(pen: &mut Pen, v: &SitdViews, cell: f32, at: &impl Fn(i32, i32) -> Point) {
    let thick = (cell * 0.3).round().max(2.0);
    let edge = ((cell - thick) / 2.0).floor();
    if let Some(way) = &v.way {
        for (i, from) in way.path.iter().enumerate() {
            let to = way.path.get(i + 1).unwrap_or(from);
            let (a, b) = (at(from.x, from.y), at(to.x, to.y));
            let (x, y) = (a[0].min(b[0]), a[1].min(b[1]));
            pen.fill(x + edge, y + edge, (a[0] - b[0]).abs() + thick, (a[1] - b[1]).abs() + thick, mark_colour("way"));
        }
    }
    for step in v.back.iter().flat_map(|back| back.path.iter().skip(1)) {
        let [x, y] = at(step.x, step.y);
        pen.fill(x + edge, y + edge, thick, thick, BACK);
    }
    // Whole steps of the game's letters, as tall as the square takes.
    let size = (cell / 7.0).floor().max(1.0) * 10.0;
    for m in v.marks.iter().flatten() {
        let [x, y] = at(m.x, m.y);
        pen.fill(x, y, cell, cell, mark_colour(m.kind));
        let wide = pen.width_of(m.letter, size);
        pen.text(m.letter, (x + (cell - wide) / 2.0).round(), (y + (cell - size * 0.8) / 2.0 + size * 0.7).round(), size, [0, 0, 0, 255]);
    }
}

/// The party, pointing where it faces: 0 is up.
fn arrow(pen: &mut Pen, [x, y]: Point, cell: f32, facing: i32) {
    let long = (cell * 0.42).max(2.0);
    let [tx, ty] = [[0.0, -long], [long, 0.0], [0.0, long], [-long, 0.0]][facing as usize & 3];
    let corners = [[x + tx, y + ty], [x - tx - ty * 0.72, y - ty + tx * 0.72], [x - tx + ty * 0.72, y - ty - tx * 0.72]];
    pen.polygon(&corners, [255; 4]);
    let thick = (cell * 0.12).max(1.0);
    for i in 0..3 {
        pen.line(corners[i], corners[(i + 1) % 3], thick, PAPER);
    }
}
