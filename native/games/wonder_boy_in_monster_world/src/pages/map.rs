// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the room in the game's own art with Shion and a landmark, the parts not seen dark, and the rooms
//! visited.

use super::cards::{heading, pager};
use super::{Ask, List, Sight, P};
use crate::guide;
use crate::view::{room_key, MapView as Room, Views, CHUNK};
use mdpages::map::{At, Map, Open};
use mdpages::ui::{when, Colour, Pen};
use mdpages::Act;

const BLACK: Colour = [0, 0, 0, 255];
const WHITE: Colour = [255; 4];
const LANDMARK: Colour = [0xff, 0xea, 0x36, 255];
/// The least sizes of the marks, in layout units.
const RING: f32 = 3.0;
const DIAMOND: f32 = 3.6;
/// Rooms' rows on a page.
const ROWS: usize = 4;

/// Whether the landmark may show: inside the room and, in the dark, on a part already seen.
fn shows(room: &Room, x: i32, y: i32) -> bool {
    x < room.width && y < room.height && (!room.hidden || room.seen.contains(&(y / CHUNK[1] * room.across + x / CHUNK[0])))
}

fn marks(pen: &mut Pen, at: &At, shion: [i32; 2], landmark: Option<[i32; 2]>, unit: f32, ratio: f32) {
    let k = at.to([1.0, 0.0])[0] - at.to([0.0, 0.0])[0];
    if let Some(place) = landmark {
        let [x, y] = at.to(place.map(|v| v as f32));
        let d = (DIAMOND * unit).max(10.0 * k);
        let corners = [[x, y], [x - d, y - d], [x, y - 2.0 * d], [x + d, y - d]];
        pen.polygon(&corners, LANDMARK);
        for (i, from) in corners.into_iter().enumerate() {
            pen.line(from, corners[(i + 1) % 4], 3.0 * ratio, BLACK);
        }
    }
    let [x, y] = at.to(shion.map(|v| v as f32));
    let radius = (RING * unit).max(14.0 * k);
    for (colour, grow) in [(BLACK, 1.5), (WHITE, 0.0)] {
        let thick = 3.0 * ratio;
        pen.circle(x, y, radius + grow * ratio + thick / 2.0, thick, colour);
    }
}

fn rooms<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a Views) {
    let status = &v.status;
    pager(p, s, List::Rooms, &status.visited, ROWS, |p, part| {
        p.el("div", &["stock"], |p| {
            for visited in part {
                p.el("div", &["record line"], |p| {
                    let name = guide::area_name(visited.area).map_or_else(|| format!("Area {}", visited.area), str::to_string);
                    p.say("span", &["gold"], &format!("{name}  {}", visited.area));
                    let rooms: Vec<String> = visited.rooms.iter().map(i32::to_string).collect();
                    p.say("span", &["quiet"], &format!("Rooms  {}", rooms.join("  ")));
                });
            }
        });
    });
    p.say("div", &[], &format!("Here   {} / {}", status.area, status.room));
}

pub fn map<'a>(p: &mut P<'a>, s: Sight<'a>, v: &'a Views) {
    let Sight { pages, room: page, .. } = s;
    let history = pages.rooms;
    let place = v.guide.as_ref().map_or_else(|| format!("Area {}", v.status.area), |guide| guide.place.clone());
    p.el("div", &["line"], |p| {
        heading(p, &place);
        p.el("div", &["actions"], |p| {
            if let Some(room) = v.map.as_ref().filter(|_| !history) {
                let fog = if room.hidden { "Fog on" } else { "Fog off" };
                p.button(&[when(room.hidden, "on")], Act::Do(Ask::Fog), |p| p.text(fog));
            }
            p.button(&[], Act::Do(Ask::Rooms), |p| p.text(if history { "Map" } else { "Rooms" }));
        });
    });
    if history {
        return rooms(p, s, v);
    }
    let picture = v.map.as_ref().and_then(|_| pages.art.of(&room_key(v.status.area, v.status.room)));
    let target = v.guide.as_ref().and_then(|guide| guide.target);
    let landmark = target.filter(|t| v.map.as_ref().is_some_and(|room| shows(room, t.x, t.y)));
    match (&v.map, picture) {
        (Some(room), Some(picture)) => p.grip(&["map"], Act::Do(Ask::Map), move |pen| {
            let shion = [room.x, room.y];
            let unseen = pages.unseen.as_ref().filter(|_| room.hidden);
            let map = Map { unseen, ..Map::new(&picture.key, &picture.land, Some(shion.map(|v| v as f32)), Open::Fit) };
            let at = landmark.map(|t| [t.x, t.y]);
            pages.view.draw(pen, page.now, &map, |pen, to| marks(pen, to, shion, at, page.unit, page.ratio));
        }),
        _ => p.say("div", &["map"], "The room's picture comes once Shion has stood in it a moment."),
    }
    p.el("div", &["line"], |p| {
        p.say("span", &["quiet"], &format!("Room {}   White ring = you", v.status.room));
        if let Some(mark) = landmark {
            p.el("span", &["label gold"], |p| {
                p.ornament(&["diamond"], |pen| {
                    let [x, y] = [pen.width / 2.0, pen.height / 2.0];
                    pen.polygon(&[[x, 0.0], [x + x, y], [x, y + y], [0.0, y]], LANDMARK);
                });
                p.text(mark.label);
            });
        }
    });
    if v.status.goal.is_some() {
        super::cards::goal(p, v, false);
    }
}
