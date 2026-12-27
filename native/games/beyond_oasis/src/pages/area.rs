// SPDX-License-Identifier: GPL-3.0-only
//! The two maps: the room Ali is in, and the rooms of the island or of a dungeon joined.

use super::{guide_button, Ask, Sight, LETTERS, P};
use crate::atlas::{AreaView, Sign};
use crate::guide::WayView;
use crate::status::{RoomView, SPIRITS};
use mdpages::map::Point;
use mdpages::ui::{Colour, Pen};
use mdpages::Act;
use shared::writer::{Letters, Writer, GAIN, GOLD, LOSS};
use shared::zoom::{Land, Zoom};

const WHITE: Colour = [255; 4];
const DARK: Colour = [0x0b, 0x09, 0x11, 255];

/// Nothing, floor, a thing such as a boat or a rock, water, a wall or cliff.
const CELLS: [Colour; 5] =
    [[0x0b, 0x0d, 0x12, 255], [0xc9, 0xb0, 0x7a, 255], [0x7a, 0x6a, 0x58, 255], [0x2a, 0x5a, 0x9a, 255], [0x3a, 0x3f, 0x4a, 255]];
/// The largest cell of the room, in layout units.
const LARGEST: f32 = 3.0;

pub fn room<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let views = s.views;
    let count = views.visited.len();
    let seen = format!("{count} room{} seen", if count == 1 { "" } else { "s" });
    p.el("div", &["oasis page"], |p| {
        let caption = match &views.room {
            Some(_) => seen,
            None if views.on => "No room grid".into(),
            None => format!("Not in play. {seen}"),
        };
        p.say("div", &[], &caption);
        if let Some(v) = &views.room {
            let most = LARGEST * s.room.unit;
            p.drawing(&["sheet"], move |pen| draw_room(pen, v, most));
            p.say("div", &[], "Tan floor, blue water, grey walls. White Ali, red others, box the screen");
        }
    });
}

fn draw_room(pen: &mut Pen, v: &RoomView, most: f32) {
    let (w, h) = (v.width as f32, v.height as f32);
    let cell = (pen.width / w).min(pen.height / h).min(most).floor().max(1.0);
    let left = ((pen.width - w * cell) / 2.0).round();
    for (y, row) in v.cells.as_bytes().chunks(v.width as usize).enumerate() {
        let mut x = 0;
        for run in row.chunk_by(|a, b| a == b) {
            let colour = CELLS[usize::from(run[0] - b'0').min(4)];
            pen.fill(left + x as f32 * cell, y as f32 * cell, run.len() as f32 * cell, cell, colour);
            x += run.len();
        }
    }
    let at = |x: f64, y: f64| [left + x as f32 * cell, y as f32 * cell];
    let dot = (cell * 2.0).max(3.0);
    for o in &v.others {
        let [x, y] = at(o.x, o.y);
        pen.fill((x - dot / 2.0).round(), (y - dot).round(), dot, dot, [0xff, 0x4a, 0x4a, 255]);
    }
    if let Some(seen) = v.view {
        let [x, y] = at(seen.x, seen.y).map(f32::round);
        pen.edge(x, y, seen.width as f32 * cell, seen.height as f32 * cell, (cell / 3.0).round().max(1.0), WHITE);
    }
    let [x, y] = at(v.ali.x, v.ali.y);
    pen.circle(x, y - dot / 2.0, (cell * 1.3).max(2.5), 0.0, WHITE);
}

/// Nothing, floor, a thing, water, a wall, a drop; the room Ali is in is lighter than the rest.
const GROUND: [Colour; 5] = [[0x8f, 0x7d, 0x56, 255], [0x64, 0x56, 0x3f, 255], [0x24, 0x48, 0x7a, 255], [0x35, 0x3a, 0x45, 255], [0x16, 0x0f, 0x1c, 255]];
const GROUND_HERE: [Colour; 5] =
    [[0xd2, 0xb8, 0x7e, 255], [0x8a, 0x76, 0x58, 255], [0x3a, 0x72, 0xbd, 255], [0x52, 0x5a, 0x69, 255], [0x1f, 0x15, 0x28, 255]];
const UNSEEN: Colour = [0x1c, 0x1a, 0x24, 255];
/// Doors to rooms not seen yet, and those that leave the map.
const FRESH: Colour = [0x5c, 0xe1, 0xe6, 255];
const LEAVES: Colour = [0xc9, 0xb3, 0xff, 255];

/// One colour a spirit, for its places and its gems.
pub const SPIRIT_COLOURS: [Colour; 4] = [[0x5f, 0xb4, 0xff, 255], [0xff, 0x6a, 0x4d, 255], [0xc9, 0xa6, 0xff, 255], [0x7b, 0xe0, 0x7b, 255]];

/// The signs in the key's order, with their colours and names. A spirit's is a letter.
const SIGNS: [(Sign, Colour, &str, &str); 11] = [
    (Sign::Chest, GOLD, "chest", ""),
    (Sign::Opened, GOLD, "opened", ""),
    (Sign::Key, WHITE, "key", ""),
    (Sign::Gem, [0xff, 0x89, 0xca, 255], "gem", ""),
    (Sign::Lock, LOSS, "locked", ""),
    (Sign::Shut, WHITE, "shut", ""),
    (Sign::Switch, [0xff, 0x9f, 0x4a, 255], "switch", ""),
    (Sign::Water, SPIRIT_COLOURS[0], SPIRITS[0], "W"),
    (Sign::Fire, SPIRIT_COLOURS[1], SPIRITS[1], "F"),
    (Sign::Mirror, SPIRIT_COLOURS[2], SPIRITS[2], "S"),
    (Sign::Plant, SPIRIT_COLOURS[3], SPIRITS[3], "P"),
];

pub fn area<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a AreaView) {
    let letters = Letters::of(&s.room, LETTERS);
    p.el("div", &["oasis page"], |p| {
        p.grip(&["sheet"], Act::Do(Ask::Area), move |pen| draw_area(pen, letters, s, v));
        p.el("div", &["buttons"], |p| {
            p.button(&[], Act::Do(Ask::Whole), |p| p.text(if s.pages.is_near.get() { "Whole map" } else { "Round Ali" }));
            guide_button(p, Ask::Signs, s.guide.signs, "Show signs", "Hide signs");
            guide_button(p, Ask::Way, s.guide.way, "Show way", "Hide way");
        });
    });
}

/// How the area lies in a window of this size.
fn land(v: &AreaView, room: Point) -> Land {
    const MARGIN: i32 = 2;
    let side = |of: fn(&crate::atlas::AreaRoom) -> i32| v.rooms.iter().map(of).min().unwrap_or(0) - MARGIN;
    let sides = [side(|r| r.x), side(|r| r.y), -side(|r| -r.x - r.w), -side(|r| -r.y - r.h)].map(|n| n as f32);
    Land { sides, here: v.ali.map(|ali| [ali.x as f32, ali.y as f32]), room, most: room[0] / 40.0 }
}

/// The zoom that shows the rooms round Ali; none where all of the area shows about as large.
pub fn near(land: &Land) -> Option<Zoom> {
    land.near((land.room[0] / 130.0).round())
}

/// What stands before a name in the key.
#[derive(Clone, Copy)]
enum Before {
    Nothing,
    Door(Colour),
    Sign(Sign),
}

struct Word {
    words: &'static str,
    before: Before,
    x: f32,
    line: usize,
}

/// The key, only for what is on the map.
fn key(p: &mut Writer, v: &AreaView) -> Vec<Word> {
    let doors = [
        (v.ways.iter().any(|w| !w.out), "not seen", Before::Door(FRESH)),
        (v.ways.iter().any(|w| w.out), "leaves here", Before::Door(LEAVES)),
        (!v.links.is_empty(), "1-1: same door", Before::Nothing),
    ];
    let signs = SIGNS.iter().map(|&(sign, _, words, _)| (v.signs.iter().any(|m| m.kind == sign), words, Before::Sign(sign)));
    let (mut x, mut line) = (0.0, 0);
    let mut key = Vec::new();
    for (_, words, before) in doors.into_iter().chain(signs).filter(|word| word.0) {
        let wide = p.measure(words) + if matches!(before, Before::Nothing) { 0.0 } else { p.body() };
        if x > 0.0 && x + wide > p.width() {
            (x, line) = (0.0, line + 1);
        }
        key.push(Word { words, before, x, line });
        x += wide + p.body() * 0.6;
    }
    key
}

/// The way in words, as lines under the map.
fn way_lines(p: &mut Writer, way: Option<&WayView>) -> Vec<String> {
    let Some(way) = way else { return Vec::new() };
    let words = if way.way.is_empty() { way.goal.into() } else { way.way.join(" ") };
    let (width, size) = (p.width(), p.body());
    p.lines(&words, width, size)
}

fn draw_area(pen: &mut Pen, letters: Letters, s: Sight, v: &AreaView) {
    let p = &mut Writer::new(pen, letters);
    let (body, head, line) = (p.body(), p.head(), p.line());
    let lines = way_lines(p, s.views.way.as_ref());
    let key = key(p, v);
    let under = lines.len() + key.last().map_or(0, |word| word.line + 1);
    let top = (head * 1.35).round();
    let [wide, high] = [p.width(), (p.height() - top - under as f32 * line - body * 0.4).max(40.0)];
    let land = land(v, [wide, high]);
    let zoom = s.pages.zoom.unwrap_or_else(|| near(&land));
    s.pages.show_lie(land, top, zoom.is_some());
    p.fill(0.0, top, wide, high, DARK);
    p.pen.within([0.0, top, wide, high], |pen| draw_land(&mut Writer::new(pen, letters), v, &land, top, zoom));

    let end = p.sized(&format!("{} ", v.name), 0.0, 0.0, None, head);
    let told = format!("{} of {} rooms seen", v.seen, v.total);
    if end + p.measure(&told) <= wide {
        p.right(&told, wide, ((head - body) * 0.7).round(), Some(GOLD));
    }
    let under = top + high + body * 0.4;
    for (i, words) in lines.iter().enumerate() {
        p.text(words, 0.0, under + i as f32 * line, Some(GAIN));
    }
    for word in key {
        let y = under + (lines.len() + word.line) as f32 * line;
        let at = [word.x + body * 0.36, y + body * 0.36];
        let (x, colour) = match word.before {
            Before::Nothing => (word.x, None),
            Before::Door(colour) => {
                block(p.pen, at, body * 0.24, colour);
                (word.x + body, Some(colour))
            }
            Before::Sign(sign) => (word.x + body, Some(draw_sign(p, sign, at, body * 0.3, true))),
        };
        p.text(word.words, x, y, colour);
    }
}

/// The rooms and what is on them, in the map's box.
fn draw_land(p: &mut Writer, v: &AreaView, land: &Land, top: f32, zoom: Option<Zoom>) {
    let plan = land.plan(zoom);
    let k = plan.cell;
    let ([wide, high], body) = (land.room, p.body());
    let at = |x: f64, y: f64| [wide / 2.0 + (x as f32 - plan.centre[0]) * k, top + high / 2.0 + (y as f32 - plan.centre[1]) * k];
    let corner = |x: i32, y: i32| at(f64::from(x), f64::from(y));
    let mut rooms: Vec<_> = v.rooms.iter().collect();
    // Ali's last, over a neighbour that shares a wall with it.
    rooms.sort_by_key(|r| (r.rows.is_some(), r.here));
    for r in rooms {
        let ([x0, y0], [x1, y1]) = (corner(r.x, r.y), corner(r.x + r.w, r.y + r.h));
        if x1 < 0.0 || x0 > wide || y1 < top || y0 > top + high {
            continue;
        }
        let Some(rows) = &r.rows else {
            p.fill(x0 + 1.0, y0 + 1.0, x1 - x0 - 2.0, y1 - y0 - 2.0, UNSEEN);
            continue;
        };
        let colours = if r.here { GROUND_HERE } else { GROUND };
        for (y, row) in (r.y..).zip(&**rows) {
            let mut x = r.x;
            for run in row.as_bytes().chunks_exact(2) {
                let long = i32::from(run[1]) - 48;
                // Edges on whole pixels, or a seam would show between the rows.
                let ([x0, y0], [x1, y1]) = (corner(x, y).map(f32::round), corner(x + long, y + 1).map(f32::round));
                if run[0] != b'0' {
                    p.fill(x0, y0, x1 - x0, y1 - y0, colours[usize::from(run[0] - b'1')]);
                }
                x += long;
            }
        }
    }

    let m = (k * 1.3).min(body * 0.36).max(body * 0.18);
    let inside = |[x, y]: Point, r: f32| x >= r && x <= wide - r && y >= top + r && y <= top + high - r;
    for w in &v.ways {
        let c = at(w.x, w.y);
        if inside(c, m) {
            block(p.pen, c, m * 0.9 + 2.0, DARK);
            block(p.pen, c, m * 0.9, if w.out { LEAVES } else { FRESH });
        }
    }
    for hop in &v.path {
        let (from, to) = (at(hop.from[0], hop.from[1]), at(hop.to[0], hop.to[1]));
        p.pen.line(from, to, (m * 0.8).max(8.0), DARK);
        p.pen.line(from, to, (m * 0.45).max(4.0), GAIN);
    }
    let roomy = m >= body * 0.3;
    for sign in &v.signs {
        let c = at(sign.x, sign.y);
        if inside(c, m) {
            draw_sign(p, sign.kind, c, m, roomy);
        }
    }
    for l in v.links.iter().filter(|_| k >= body / 14.0) {
        let [x, y] = at(l.x, l.y);
        if inside([x, y], body * 0.6) {
            let words = l.n.to_string();
            let long = p.measure(&words);
            p.fill(x - long / 2.0 - 4.0, y - body * 0.6, long + 8.0, body * 1.15, DARK);
            p.text(&words, x - long / 2.0, y - body * 0.45, Some(WHITE));
        }
    }
    if let Some(first) = v.path.first() {
        let ([x, y], thick) = (at(first.to[0], first.to[1]), (m * 0.45).max(4.0));
        p.pen.circle(x, y, m * 1.8 + thick / 2.0, thick, GAIN);
    }
    if let Some(ali) = v.ali {
        let [x, y] = at(ali.x, ali.y);
        p.pen.circle(x, y, m * 1.5, 0.0, DARK);
        p.pen.circle(x, y, m * 1.15, 0.0, WHITE);
    }
}

fn block(pen: &mut Pen, [x, y]: Point, half: f32, colour: Colour) {
    pen.fill((x - half).round(), (y - half).round(), (half * 2.0).round(), (half * 2.0).round(), colour);
}

/// Draws a sign whose half is `m`, and returns its colour. `roomy`: a letter finds room in it.
fn draw_sign(p: &mut Writer, sign: Sign, [x, y]: Point, m: f32, roomy: bool) -> Colour {
    let Some(&(_, colour, _, letter)) = SIGNS.iter().find(|s| s.0 == sign) else { return WHITE };
    match sign {
        Sign::Lock => {
            for (thick, colour) in [(m, DARK), (m * 0.5, colour)] {
                p.pen.line([x - m, y - m], [x + m, y + m], thick, colour);
                p.pen.line([x - m, y + m], [x + m, y - m], thick, colour);
            }
        }
        Sign::Shut => {
            p.fill(x - m * 1.3 - 2.0, y - m * 0.4 - 2.0, m * 2.6 + 4.0, m * 0.8 + 4.0, DARK);
            p.fill(x - m * 1.3, y - m * 0.4, m * 2.6, m * 0.8, colour);
        }
        _ if !letter.is_empty() && roomy => {
            p.pen.circle(x, y, m * 1.35 + 2.0, 0.0, DARK);
            let (long, body) = (p.measure(letter), p.body());
            p.text(letter, x - long / 2.0, y - body * 0.4, Some(colour));
        }
        Sign::Switch | Sign::Water | Sign::Fire | Sign::Mirror | Sign::Plant => {
            p.pen.circle(x, y, m + 2.0, 0.0, DARK);
            p.pen.circle(x, y, m, 0.0, colour);
        }
        _ => {
            block(p.pen, [x, y], m + 2.0, DARK);
            block(p.pen, [x, y], m, colour);
            if sign == Sign::Opened {
                block(p.pen, [x, y], m * 0.55, DARK);
            }
        }
    }
    colour
}
