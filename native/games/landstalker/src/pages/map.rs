// SPDX-License-Identifier: GPL-3.0-only
//! The two maps: the plan of the room Nigel is in, and the place around it with its rooms joined. Both lie tilted as the
//! game shows them, or are seen from straight above. From above the grid is the room's own, so the top of the map is
//! up-right in the game: a pad whose Up walks up-right moves Nigel up the map.

use super::write::beside;
use super::{Ask, Sight, P};
use crate::area::{AreaView, Mark, MarkKind};
use crate::status::{step_kind, Diamond, RoomView, Step};
use mdpages::map::Point;
use mdpages::ui::{Colour, Pen};
use mdpages::Act;
use shared::writer::{Letters, Writer, GAIN, GOLD};
use shared::zoom::{Land, Zoom};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Look {
    #[default]
    Tilted,
    Top,
}

impl Look {
    pub fn read(words: Option<&str>) -> Look {
        if words == Some("top") { Look::Top } else { Look::Tilted }
    }

    pub fn name(self) -> &'static str {
        if self == Look::Top { "top" } else { "tilted" }
    }

    /// Where a place in cells lies on the map, in the map's own units: a cell is one unit square from above, and a diamond
    /// four units wide and two high when tilted.
    fn lay(self, x: f32, y: f32) -> Point {
        if self == Look::Top { [x, y] } else { [2.0 * (x - y), x + y] }
    }
}

/// A colour from its hue in degrees, and how strong and how light it is, from 0 to 1.
pub fn shade(hue: f32, strong: f32, light: f32) -> Colour {
    let a = strong * light.min(1.0 - light);
    let part = |t: f32| {
        let k = (t + hue / 30.0) % 12.0;
        (255.0 * (light - a * (k - 3.0).min(9.0 - k).clamp(-1.0, 1.0))).round() as u8
    };
    [part(0.0), part(8.0), part(4.0), 255]
}

const NIGEL: Colour = [0xff, 0xd3, 0x58, 255];
const WHITE: Colour = [255; 4];

/// The floors in the colours of "From Nigel".
fn step_colour(step: Step) -> Colour {
    match step {
        Step::Level => shade(170.0, 0.36, 0.42),
        Step::Up => shade(105.0, 0.6, 0.52),
        Step::Wall => shade(20.0, 0.25, 0.2),
        Step::Drop => shade(215.0, 0.4, 0.34),
    }
}

/// Four arrows on the view from above, each pointing the way the game's picture has for that side.
fn compass(pen: &mut Pen) {
    let (w, h) = (pen.width, pen.height);
    let colour = pen.colour;
    let mut arrow = |x: f32, y: f32, dx: f32, dy: f32| {
        let long = w / 9.0;
        let (tip, tail) = ([x + dx * long, y + dy * long], [x - dx * long, y - dy * long]);
        pen.line(tail, tip, w / 28.0, colour);
        pen.line(tip, [tip[0] - dx * long * 1.2, tip[1]], w / 28.0, colour);
        pen.line(tip, [tip[0], tip[1] - dy * long * 1.2], w / 28.0, colour);
    };
    arrow(w / 2.0, h / 6.0, 1.0, -1.0);
    arrow(w / 6.0, h / 2.0, -1.0, -1.0);
    arrow(w * 5.0 / 6.0, h / 2.0, 1.0, 1.0);
    arrow(w / 2.0, h * 5.0 / 6.0, -1.0, 1.0);
}

pub fn room<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let Some(v) = &s.views.room else {
        return p.el("div", &["land"], |p| p.say("div", &["title"], super::WAITING_MAP));
    };
    let (look, from_nigel) = (s.pages.look, s.pages.from_nigel);
    let top = look == Look::Top;
    let mut notes = vec![if from_nigel {
        "Gold: Nigel. Teal: level with him. Green: one jump up. Dark: too high. Blue: lower. Outlines: things.".to_string()
    } else {
        "Gold marks Nigel. Lighter ground is higher. Outlines: things in the room.".to_string()
    }];
    if top {
        // The game's directions are named only where a hint uses them.
        let more = if v.guide.is_some() { " Directions below are the game's." } else { "" };
        notes.push(format!("Top of this map: up-right in the game.{more}"));
    }
    if let Some(way) = &v.guide {
        let item = way.item.as_ref().map(|item| format!("Pink: {}. ", item.name)).unwrap_or_default();
        notes.push(format!("White ring: way onward. {item}{}", way.hint));
    }
    p.el("div", &["land"], |p| {
        p.el("div", &["land-head"], |p| {
            p.say("div", &["title"], &format!("Room {}", v.room));
            if top {
                p.ornament(&["compass"], compass);
            }
            p.button(&[], Act::Do(Ask::Look), |p| p.text(if top { "View: Top-down" } else { "View: Tilted" }));
        });
        let unit = s.room.unit;
        p.drawing(&["plan"], move |pen| plan(pen, v, look, from_nigel, unit));
        p.el("div", &["notes"], |p| notes.iter().for_each(|words| p.say("div", &[], words)));
    });
}

/// The marks in the map's units: the ring's radius and line, half the item's square, Nigel's dot and its edge, the outline
/// of a thing.
struct Marks {
    ring: f32,
    ring_line: f32,
    item: f32,
    player: f32,
    player_line: f32,
    thing_line: f32,
}

const TILTED: Marks = Marks { ring: 2.0, ring_line: 0.7, item: 1.0, player: 1.5, player_line: 0.55, thing_line: 0.35 };
const FROM_ABOVE: Marks = Marks { ring: 0.8, ring_line: 0.25, item: 0.35, player: 0.5, player_line: 0.18, thing_line: 0.12 };

/// Left, top, width and height of the room in the map's units.
fn frame(v: &RoomView, look: Look) -> [f32; 4] {
    let (mut left, mut top, mut right, mut bottom) = (i32::MAX, i32::MAX, i32::MIN, i32::MIN);
    for [x, y] in v.cells().map(|(x, y, _)| [x, y]).chain([[v.x, v.y]]) {
        let [a, b] = if look == Look::Top { [x, y] } else { [x - y, x + y] };
        (left, right) = (left.min(a), right.max(a));
        (top, bottom) = (top.min(b), bottom.max(b));
    }
    let (wide, high) = ((right - left) as f32, (bottom - top) as f32);
    match look {
        Look::Top => [left as f32 - 1.0, top as f32 - 1.0, wide + 3.0, high + 3.0],
        Look::Tilted => [left as f32 * 2.0 - 3.0, top as f32 - 1.0, 2.0 * wide + 6.0, high + 4.0],
    }
}

/// Pixels to a unit: a whole number, and none larger than `most` layout units.
fn whole_scale(size: [f32; 2], pen: &Pen, most: f32) -> f32 {
    (pen.width / size[0]).min(pen.height / size[1]).min(most).floor().max(1.0)
}

fn plan(pen: &mut Pen, v: &RoomView, look: Look, from_nigel: bool, unit: f32) {
    let [left, top, wide, high] = frame(v, look);
    let from_above = look == Look::Top;
    // A tilted cell is four units wide, one from above a single unit: that one may grow as large.
    let k = whole_scale([wide, high], pen, if from_above { 16.0 } else { 4.0 } * unit);
    let corner = [((pen.width - wide * k) / 2.0).round(), ((pen.height - high * k) / 2.0).round()];
    let at = |x: f32, y: f32| {
        let [a, b] = look.lay(x, y);
        [corner[0] + (a - left) * k, corner[1] + (b - top) * k]
    };
    let marks = if from_above {
        // From above the squares of a big room are small, and its marks with them. They are never drawn smaller than the
        // tilted view would draw them here.
        let [_, _, w, h] = frame(v, Look::Tilted);
        let grow = (TILTED.player * whole_scale([w, h], pen, 4.0 * unit) / (FROM_ABOVE.player * k)).max(1.0);
        let m = FROM_ABOVE;
        Marks {
            ring: m.ring * grow,
            ring_line: m.ring_line * grow,
            item: m.item * grow,
            player: m.player * grow,
            player_line: m.player_line * grow,
            ..m
        }
    } else {
        TILTED
    };
    let height = |level: i32| if from_nigel { step_colour(step_kind(level * 16, v.ground)) } else { shade(170.0, 0.36, 0.27 + level as f32 * 0.03) };
    if from_above {
        // A thin dark line keeps the squares apart.
        let line = (k * 0.06).max(1.0).round();
        for (x, y, level) in v.cells() {
            let [a, b] = at(x as f32, y as f32);
            pen.fill(a, b, k, k, [0x16, 0x10, 0x1f, 255]);
            pen.fill(a, b, k - line, k - line, height(level));
        }
    } else {
        for (y, row) in (0..).zip(&v.rows) {
            // Cells of one height beside each other are one shape.
            let mut x = 0;
            for run in row.as_bytes().chunk_by(|a, b| a == b) {
                let from = x;
                x += run.len();
                if let Some(level) = char::from(run[0]).to_digit(16) {
                    let (x0, x1, y0) = (from as f32, x as f32 + LAP / k, y as f32);
                    let y1 = y0 + 1.0 + LAP / k;
                    pen.polygon(&[at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)], height(level as i32));
                }
            }
        }
    }
    for t in &v.things {
        let [x0, x1, y0, y1] = [t.x0, t.x1, t.y0, t.y1].map(|n| n as f32);
        let corners = [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
        if from_nigel {
            pen.polygon(&corners, step_colour(step_kind(t.top, v.ground)));
        }
        for i in 0..4 {
            pen.line(corners[i], corners[(i + 1) % 4], marks.thing_line * k, [0xf4, 0xf1, 0xff, 255]);
        }
    }
    let middle = |x: f32, y: f32| at(x + 0.5, y + 0.5);
    // The way onward and the marked item are kept on the tilted plan's own lines.
    let cell = |d: Diamond| middle((d.u + d.v) as f32 / 2.0, (d.v - d.u) as f32 / 2.0);
    if let Some(way) = &v.guide {
        let [x, y] = cell(way.target);
        ring(pen, [x, y], marks.ring * k, marks.ring_line * k, WHITE);
        if let Some(item) = &way.item {
            let ([x, y], half) = (cell(Diamond { u: item.u, v: item.v }), marks.item * k);
            pen.fill(x - half, y - half, half * 2.0, half * 2.0, [0xff, 0x89, 0xca, 255]);
        }
    }
    let [x, y] = middle(v.x as f32, v.y as f32);
    pen.circle(x, y, (marks.player + marks.player_line / 2.0) * k, 0.0, [0x26, 0x1b, 0x35, 255]);
    pen.circle(x, y, marks.player * k, 0.0, NIGEL);
}

/// Shapes beside each other have smooth sides, through which the ground would shine: each reaches this many pixels under
/// the ones drawn after it.
const LAP: f32 = 0.7;

/// A circle's line of this thickness, half of it outside.
fn ring(pen: &mut Pen, [x, y]: Point, radius: f32, thick: f32, colour: Colour) {
    pen.circle(x, y, radius + thick / 2.0, thick, colour);
}

/// The colour of each kind of mark on the area's map, and its line in the key, in the key's order.
const MARKS: [(MarkKind, Colour, &str); 7] = [
    (MarkKind::Chest, [0xff, 0xd2, 0x00, 255], "Yellow: chest"),
    (MarkKind::Opened, [0xff, 0xd2, 0x00, 255], "Empty box: opened"),
    (MarkKind::Key, WHITE, "White box: key"),
    (MarkKind::Switch, [0xff, 0x9f, 0x4a, 255], "Orange: switch"),
    (MarkKind::Lock, [0xff, 0x6b, 0x5e, 255], "Red cross: locked"),
    (MarkKind::Save, [0xc9, 0xb3, 0xff, 255], "Violet: priest"),
    (MarkKind::Life, [0xff, 0x89, 0xca, 255], "Pink: Life Stock"),
];
const FRESH: Colour = [0x5c, 0xe1, 0xe6, 255];
const AWAY: Colour = [0xc9, 0xb3, 0xff, 255];
const DARK: Colour = [0x0b, 0x09, 0x11, 255];

/// The lines under the map: only what is on it. `roomy`: numbers and the doors out of the place are shown.
fn key(p: &mut Writer, v: &AreaView, roomy: bool) -> Vec<String> {
    let parts = [
        (true, "Gold dot: Nigel"),
        (!v.path.is_empty(), "Green: the way"),
        (v.ways.iter().any(|w| w.fresh), "Blue: not taken yet"),
        (roomy && v.ways.iter().any(|w| !w.fresh), "Arrow: out of here"),
        (roomy && !v.links.is_empty(), "Same number: same door"),
    ];
    let marks = MARKS.iter().map(|&(kind, _, words)| (v.marks.iter().any(|m| m.kind == kind), words));
    let mut lines: Vec<String> = Vec::new();
    for (_, words) in parts.into_iter().chain(marks).filter(|part| part.0) {
        if let Some(last) = lines.last_mut() {
            let longer = format!("{last}, {words}");
            if p.measure(&longer) <= p.width() {
                *last = longer;
                continue;
            }
        }
        lines.push(words.into());
    }
    lines
}

/// How the area's map lies on the page. It is kept from one drawing to the next, for the fingers.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Lie {
    look: Look,
    /// The map's box on the page.
    pub at: Point,
    /// The rooms seen, in the map's units.
    pub land: Land,
}

impl Lie {
    fn new(v: &AreaView, look: Look, at: Point, room: Point) -> Lie {
        let step = v.step as f32;
        let mut land = [f32::INFINITY, f32::INFINITY, f32::NEG_INFINITY, f32::NEG_INFINITY];
        for r in &v.rooms {
            for (x, y, long, _) in runs(&r.rows) {
                let (x0, y0) = (r.x as f32 + x * step, r.y as f32 + y * step);
                for (x, y) in [(x0, y0), (x0 + long * step, y0), (x0, y0 + step), (x0 + long * step, y0 + step)] {
                    let [a, b] = look.lay(x, y);
                    land = [land[0].min(a), land[1].min(b), land[2].max(a), land[3].max(b)];
                }
            }
        }
        let (pad, across) = if look == Look::Top { (2.0, 24.0) } else { (5.0, 70.0) };
        let sides = [land[0] - pad, land[1] - pad, land[2] + pad, land[3] + pad];
        let nigel = look.lay(v.nigel.x as f32 + 0.5, v.nigel.y as f32 + 0.5);
        Lie { look, at, land: Land { sides, here: Some(nigel), room, most: room[0] / across } }
    }

    /// The zoom that shows the rooms round Nigel; none where all of the place shows as large.
    pub fn near(&self) -> Option<Zoom> {
        self.land.near((self.land.room[0] / if self.look == Look::Top { 56.0 } else { 170.0 }).round())
    }
}

/// The runs of a room's rows, without the empty ones: column, row, length and level.
fn runs(rows: &[String]) -> impl Iterator<Item = (f32, f32, f32, u32)> + '_ {
    (0..).zip(rows).flat_map(|(y, row)| {
        let mut x = 0;
        row.as_bytes().chunks_exact(2).filter_map(move |run| {
            let (from, long) = (x, i32::from(run[1]) - 48);
            x += long;
            char::from(run[0]).to_digit(16).map(|level| (from as f32, y as f32, long as f32, level))
        })
    })
}

pub fn area<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a AreaView) {
    let letters = s.letters();
    let guide = s.views.guide.unwrap_or_default();
    p.el("div", &["land"], |p| {
        p.grip(&["sheet"], Act::Do(Ask::Area), move |pen| draw_area(pen, letters, s, v));
        p.el("div", &["bar"], |p| {
            p.button(&[], Act::Do(Ask::Whole), |p| p.text(if s.pages.is_near.get() { "Whole place" } else { "Round Nigel" }));
            super::guide_button(p, Ask::Marks, guide.marks, "Show chests", "Hide chests");
            super::guide_button(p, Ask::How, guide.how, "Show way", "Hide way");
        });
    });
}

fn draw_area(pen: &mut Pen, letters: Letters, s: Sight, v: &AreaView) {
    let p = &mut Writer::new(pen, letters);
    let look = s.pages.look;
    let top = (p.head() * 1.35).round();
    let body = p.body();
    let lay = |p: &mut Writer, roomy: bool| {
        let key = key(p, v, roomy);
        let high = (p.height() - top - key.len() as f32 * p.line() - body * 0.3).max(40.0);
        (Lie::new(v, look, [0.0, top], [p.width(), high]), key)
    };
    let first = lay(p, true);
    let zoom = s.pages.zoom.unwrap_or_else(|| first.0.near());
    s.pages.show_lie(first.0, zoom.is_some());
    // Numbers and the doors out of the place only where they have room to stand apart.
    let roomy = first.0.land.plan(zoom).cell * if look == Look::Top { 8.0 } else { 16.0 } >= body * 1.4;
    let (lie, key) = if roomy { first } else { lay(p, false) };
    let plan = lie.land.plan(zoom);
    let [wide, high] = lie.land.room;
    let k = plan.cell;
    let at = |x: f32, y: f32| {
        let [a, b] = look.lay(x, y);
        [wide / 2.0 + (a - plan.centre[0]) * k, top + high / 2.0 + (b - plan.centre[1]) * k]
    };
    p.pen.fill(0.0, top, wide, high, DARK);
    p.pen.within([0.0, top, wide, high], |pen| {
        let p = &mut Writer::new(pen, letters);
        draw_floors(p.pen, v, look, k, &at, [wide, top, top + high]);
        // Seen from above the squares are one unit, tilted they are two high.
        let one = k * if look == Look::Top { 1.0 } else { 2.0 };
        let m = if roomy { (one * 0.9).min(body * 0.36).max(body * 0.2) } else { body * 0.17 };
        let inside = |[x, y]: Point, r: f32| x >= r && x <= wide - r && y >= top + r && y <= top + high - r;
        let block = |p: &mut Writer, [x, y]: Point, half: f32, colour| p.fill(x - half, y - half, half * 2.0, half * 2.0, colour);
        for w in &v.ways {
            let [x, y] = at(w.x as f32 + 0.5, w.y as f32 + 0.5);
            if !inside([x, y], m) {
                continue;
            }
            if w.fresh {
                block(p, [x, y], m + 2.0, DARK);
                block(p, [x, y], m, FRESH);
            } else if roomy {
                p.pen.polygon(&[[x, y - m * 1.2], [x + m * 1.2, y + m], [x - m * 1.2, y + m]], AWAY);
            }
        }
        let thick = (m * 0.5).max(4.0);
        for hop in &v.path {
            let end = |[x, y]: [f64; 2]| at(x as f32 + 0.5, y as f32 + 0.5);
            p.pen.line(end(hop.from), end(hop.to), thick, GAIN);
        }
        if let Some(next) = v.path.first().map(|hop| at(hop.to[0] as f32 + 0.5, hop.to[1] as f32 + 0.5)).filter(|&c| inside(c, m * 2.0)) {
            ring(p.pen, next, m * 1.8, thick, GAIN);
        }
        for t in &v.marks {
            let c = at(t.x as f32 + 0.5, t.y as f32 + 0.5);
            if inside(c, m) {
                draw_mark(p.pen, t, c, m);
            }
        }
        for l in v.links.iter().filter(|_| roomy) {
            let [x, y] = at(l.x as f32 + 0.5, l.y as f32 + 0.5);
            let words = l.n.to_string();
            let long = p.measure(&words);
            if inside([x, y], long.max(body) * 0.7) {
                p.fill(x - long / 2.0 - 4.0, y - body * 0.65, long + 8.0, body * 1.3, DARK);
                p.text(&words, x - long / 2.0, y - body * 0.55, Some(WHITE));
            }
        }
        let [x, y] = at(v.nigel.x as f32 + 0.5, v.nigel.y as f32 + 0.5);
        if inside([x, y], 0.0) {
            p.pen.circle(x, y, m * 1.35, 0.0, DARK);
            p.pen.circle(x, y, m, 0.0, NIGEL);
        }
    });
    let head = p.head();
    let end = p.sized(&format!("{} ", v.name), 0.0, 0.0, None, head);
    let told = format!("{} of {} rooms seen", v.seen, v.total);
    if end + p.measure(&told) <= wide {
        let y = beside(p);
        p.right(&told, wide, y, Some(GOLD));
    }
    for (i, line) in key.iter().enumerate() {
        let y = top + high + body * 0.3 + i as f32 * p.line();
        p.text(line, 0.0, y, None);
    }
}

/// The floors of the rooms seen: Nigel's last, over a neighbour that shares a wall with it. `sides` are the right end, the
/// top and the bottom of the map's box; what lies outside is left out.
fn draw_floors(pen: &mut Pen, v: &AreaView, look: Look, scale: f32, at: &dyn Fn(f32, f32) -> Point, sides: [f32; 3]) {
    let step = v.step as f32;
    let (others, here): (Vec<_>, Vec<_>) = v.rooms.iter().partition(|r| !r.here);
    for r in others.into_iter().chain(here) {
        for (x, y, long, level) in runs(&r.rows) {
            let (x, y) = (r.x as f32 + x * step, r.y as f32 + y * step);
            let level = level as f32;
            let colour = if r.here { shade(170.0, 0.36, 0.3 + level * 0.03) } else { shade(228.0, 0.24, 0.26 + level * 0.025) };
            let lap = if look == Look::Top { 0.0 } else { LAP / scale };
            let (x1, y1) = (x + long * step + lap, y + step + lap);
            let corners = [at(x, y), at(x1, y), at(x1, y1), at(x, y1)];
            let all = |out: &dyn Fn(&Point) -> bool| corners.iter().all(out);
            if all(&|c| c[1] < sides[1]) || all(&|c| c[1] > sides[2]) || all(&|c| c[0] < 0.0) || all(&|c| c[0] > sides[0]) {
                continue;
            }
            if look == Look::Top {
                let ([x0, y0], [x1, y1]) = (corners[0].map(f32::round), corners[2].map(f32::round));
                pen.fill(x0, y0, x1 - x0, y1 - y0, colour);
            } else {
                pen.polygon(&corners, colour);
            }
        }
    }
}

fn draw_mark(pen: &mut Pen, t: &Mark, [x, y]: Point, m: f32) {
    let colour = MARKS.iter().find(|k| k.0 == t.kind).map_or(WHITE, |k| k.1);
    let mut block = |half: f32, colour| pen.fill((x - half).round(), (y - half).round(), (half * 2.0).round(), (half * 2.0).round(), colour);
    match t.kind {
        MarkKind::Lock => {
            for (thick, colour) in [(m * 0.9, DARK), (m * 0.5, colour)] {
                pen.line([x - m, y - m], [x + m, y + m], thick, colour);
                pen.line([x + m, y - m], [x - m, y + m], thick, colour);
            }
        }
        MarkKind::Switch => {
            pen.circle(x, y, m + 2.0, 0.0, DARK);
            pen.circle(x, y, m, 0.0, colour);
        }
        // Round its chest.
        MarkKind::Life => block(m * 1.6, colour),
        kind => {
            block(m + 2.0, DARK);
            block(m, colour);
            if kind == MarkKind::Opened {
                block(m * 0.55, DARK);
            }
        }
    }
}
