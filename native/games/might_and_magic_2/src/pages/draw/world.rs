// SPDX-License-Identifier: GPL-3.0-only
//! The World page: the 20 sectors, five across and four down, with the squares seen, the entrances of towns, castles
//! and caves, and the party.

use super::style::{Sight, P};
use crate::pages::Ask;
use crate::panels::SIZE;
use crate::places::{sector_at, sector_label, SECTOR_GRID};
use crate::world::ground_colour;
use mdpages::map::{At, Map, Open, Point, UNSEEN};
use mdpages::ui::{when, Colour, Land, Own};
use mdpages::Act;

const COLUMNS: usize = 5;
const ROWS: usize = 4;
const SIDE: usize = SIZE as usize;
const LINE: Colour = [0x3a, 0x42, 0x58, 255];
const LABEL: Colour = [0x9a, 0xa4, 0xbc, 255];
const UNDER: Colour = [0x10, 0x10, 0x10, 255];
const RING: Colour = [0xff, 0x40, 0x40, 255];

fn mark_colour(kind: &str) -> Colour {
    match kind {
        "town" => [0xff, 0xe0, 0x66, 255],
        "castle" => [0xe0, 0x6f, 0xb0, 255],
        _ => [0xf0, 0x90, 0x40, 255],
    }
}

/// A pixel for each square, north up, from the cells of the sectors row by row.
fn land(sectors: &[Vec<i32>]) -> Option<Land> {
    Land::from_picture(COLUMNS * SIDE, ROWS * SIDE, |x, y| {
        let sector = sectors.get(y / SIDE * COLUMNS + x / SIDE);
        let cell = sector.and_then(|cells| cells.get((SIDE - 1 - y % SIDE) * SIDE + x % SIDE));
        cell.filter(|c| **c >= 0).map_or(UNSEEN, |&c| ground_colour(c))
    })
}

/// The map position of a square's north-west corner.
fn place(area: i32, x: i32, y: i32) -> Option<Point> {
    let (col, row) = sector_at(area)?;
    Some([(col as i32 * SIZE + x) as f32, (row as i32 * SIZE + SIZE - 1 - y) as f32])
}

fn chart<'a>(p: &mut P<'a>, s: Sight<'a>, high: f32) {
    let v = s.world();
    let cells = v.sectors.iter().map(|sector| sector.cells.clone()).collect();
    let Some(land) = s.pages.world_land.from(cells, |cells| land(cells)) else { return };
    let own = Own { width: Some(high * COLUMNS as f32 / ROWS as f32), height: Some(high), ..Own::default() };
    p.sized("div", &["chart"], own, |p| {
        p.grip(&[], Act::Do(Ask::World), move |pen| {
            let party = v.party.as_ref().and_then(|w| place(w.area, w.x, w.y));
            let target = party.map(|at| at.map(|n| n + 0.5));
            s.pages.world.draw(pen, s.room.now, &Map::new("world", &land, target, Open::Fit), |pen, at| {
                let to = |at: &At, x: usize, y: usize| at.to([(x * SIDE) as f32, (y * SIDE) as f32]).map(f32::round);
                let ([left, top], [right, bottom]) = (to(at, 0, 0), to(at, COLUMNS, ROWS));
                for col in 1..COLUMNS {
                    pen.fill(to(at, col, 0)[0], top, 1.0, bottom - top, LINE);
                }
                for row in 1..ROWS {
                    pen.fill(left, to(at, 0, row)[1], right - left, 1.0, LINE);
                }
                let (size, gap) = (pen.size, (pen.size * 0.15).round());
                for (row, areas) in SECTOR_GRID.iter().enumerate() {
                    for col in 0..areas.len() {
                        let [x, y] = to(at, col, row);
                        pen.text(&sector_label(col, row), x + gap, y + gap + size * 0.7, size, LABEL);
                    }
                }
                // A mark is one square of the map, but never too small to be seen.
                let side = at.scale[0].max(1.2 * s.room.unit).round();
                let corner = |of: Point| at.to(of.map(|n| n + 0.5)).map(|n| (n - side / 2.0).round());
                for (of, colour) in v.marks.iter().filter_map(|m| Some((place(m.area, m.x, m.y)?, mark_colour(m.mark)))) {
                    let [x, y] = corner(of);
                    pen.fill(x - 1.0, y - 1.0, side + 2.0, side + 2.0, UNDER);
                    pen.fill(x, y, side, side, colour);
                }
                if let Some(of) = party {
                    let [x, y] = corner(of);
                    pen.edge(x - side, y - side, side * 3.0, side * 3.0, (0.3 * s.room.unit).round().max(2.0), RING);
                    pen.fill(x + 1.0, y + 1.0, side - 2.0, side - 2.0, [255; 4]);
                }
            });
        });
    });
}

pub fn world<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let v = s.world();
    let (width, height, unit) = (s.room.width, s.room.height, s.room.unit);
    let wide = width >= height * 1.6;
    let high = if wide { height.min((width - unit * 28.0) * 0.8) } else { (width * 0.8).min(height - unit * 24.0) }.floor();
    p.el("div", &["mm2 world", when(!wide, "tall")], |p| {
        if v.on && high >= 64.0 {
            chart(p, s, high);
        }
        p.el("div", &["side"], |p| {
            p.say("div", &["title"], if v.on { &v.r#where } else { "World map" });
            p.say("div", &["small"], v.why);
            p.say("div", &["small"], "Party: white, red ring. Town: yellow. Castle: pink. Cave: orange.");
        });
    });
}
