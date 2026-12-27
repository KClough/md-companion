// SPDX-License-Identifier: GPL-3.0-only
//! The Map page. The sheet is always the game's whole 16 by 16, so the map never changes size as it fills in.

use super::records::notices;
use super::{Ask, Pages, P};
use crate::companion::{BuckViews, MapView};
use crate::guide::ShownNote;
use mdpages::crawl::{How, Look, Party, Sheet, Shown, Square, Way};
use mdpages::ui::when;
use mdpages::{Act, Room};

const SIZE: i32 = 16;
const COLOURS: Look = Look {
    paper: [0x07, 0x0a, 0x0e, 255],
    line: [0x1a, 0x26, 0x32, 255],
    walked: [0x3f, 0x61, 0x77, 255],
    seen: [0x22, 0x32, 0x3f, 255],
    layout: [0x18, 0x23, 0x2d, 255],
    wall: [0xee, 0xf3, 0xf7, 255],
    faint_wall: [0x83, 0x95, 0xa3, 255],
    door: [0xf0, 0xb0, 0x4c, 255],
    hidden: [0xc7, 0x9b, 0xf0, 255],
    stairs: [0x7f, 0xd6, 0xa2, 255],
    pin: [0xfc, 0x88, 0x6a, 255],
    party: [0xff, 0xdf, 0x5e, 255],
    letter: [0xff, 0xff, 0xff, 255],
    way: [0xff, 0xdf, 0x5e, 255],
};

/// The letter of each note on the map: those whose square it shows have one. Letters, as a printed guide may number its
/// places in another order.
fn letters(map: &MapView, notes: &[ShownNote]) -> Vec<Option<String>> {
    let mut next = b'A';
    let letter = |n: &ShownNote| {
        let shown = !n.name.is_empty() && map.squares.iter().any(|s| s.x == n.x && s.y == n.y);
        shown.then(|| {
            next += 1;
            char::from(next - 1).to_string()
        })
    };
    notes.iter().map(letter).collect()
}

/// The floor as the shared map takes it. The ways on that the team took stand where another game has its stairs: they
/// are where this floor can be left.
fn sheet_of(map: &MapView, notes: &[ShownNote]) -> Sheet {
    let square = |q: &crate::companion::MapSquare| Square {
        x: q.x,
        y: q.y,
        how: if q.walked { How::Walked } else { How::Layout },
        sides: q.w.as_bytes().try_into().ok(),
    };
    let lettered = notes.iter().zip(letters(map, notes)).filter_map(|(n, letter)| Some(([n.x, n.y], letter?)));
    Sheet {
        w: SIZE,
        h: SIZE,
        squares: map.squares.iter().map(square).collect(),
        party: map.party.map(|p| Party { x: p.x, y: p.y, facing: p.facing }),
        stairs: map.squares.iter().filter(|q| q.to.is_some()).map(|q| [q.x, q.y]).collect(),
        pins: vec![],
        letters: lettered.collect(),
    }
}

/// The way back and where it leads: the nearest square the team went on from before, named by the place it led to; with
/// none on record, the square the team first stood on here.
fn way_of(map: &MapView, sheet: &Sheet) -> (Option<Way>, String) {
    if sheet.stairs.is_empty() {
        let first = map.squares.iter().find(|q| q.walked);
        return (first.and_then(|q| sheet.way_back(&[[q.x, q.y]])), "where you came in".into());
    }
    let way = sheet.way_back(&sheet.stairs);
    let last = way.as_ref().and_then(|w| w.path.last());
    let to = last.and_then(|at| map.squares.iter().find(|q| [q.x, q.y] == *at)?.to.as_ref());
    let end = to.map_or("the way on".into(), |to| format!("the way to {to}"));
    (way, end)
}

pub fn map<'a>(p: &mut P<'a>, pages: &'a Pages, v: &'a BuckViews, room: Room<'a>) {
    if !v.on {
        return p.el("div", &["buck", "map"], |p| {
            p.say("div", &["sub"], "Begin or restore a game to see the map.");
            notices(p, "div", v);
        });
    }
    let sheet = v.map.as_ref().map(|map| sheet_of(map, &v.notes));
    let (way, end) = v.map.as_ref().zip(sheet.as_ref()).map_or((None, String::new()), |(map, sheet)| way_of(map, sheet));
    let wide = room.width >= room.height * 1.15;
    p.el("div", &["buck", "map", when(wide, "wide")], |p| {
        if let (Some(map), Some(sheet)) = (&v.map, &sheet) {
            let turn = if pages.facing { sheet.facing() } else { 0 };
            let shown = sheet.turn(turn);
            // The dots lead where the words say: turned with the sheet.
            let way = way.as_ref().map(|way| sheet.turn_way(way, turn));
            p.el("div", &["chart"], |p| {
                p.grip(&[], Act::Do(Ask::Map), move |pen| {
                    let (sheet, way, track) = (&shown, way.as_ref(), pages.track);
                    pages.chart.draw(pen, &Shown { key: &map.key, sheet, turn, way, look: &COLOURS, track, whole: false });
                });
            });
        }
        p.el("div", &["side"], |p| side(p, pages, v, sheet.as_ref(), way.as_ref(), &end));
    });
}

fn side<'a>(p: &mut P<'a>, pages: &Pages, v: &'a BuckViews, sheet: Option<&Sheet>, way: Option<&Way>, end: &str) {
    let map = v.map.as_ref();
    p.say("h3", &[], map.map(|m| &*m.title).or(v.elsewhere.as_deref()).unwrap_or("Map"));
    // Where the team stands is the arrow on the sheet; only its absence needs words.
    let absent = match map {
        Some(m) if m.party.is_some() => "",
        Some(_) if v.here.is_none() && v.elsewhere.is_none() => "Your team's place on it shows from its next step.",
        Some(_) => "Your team is not here now.",
        None if v.elsewhere.is_some() => "There is no floor plan out here.",
        None => "The map starts when the team can walk.",
    };
    if !absent.is_empty() {
        p.say("div", &["sub"], absent);
    }
    if let Some(sheet) = sheet.filter(|s| s.party.is_some()) {
        p.say("div", &["fact"], &format!("Ahead: {}.", sheet.ahead()));
        if let Some(way) = way.filter(|w| w.steps() > 0) {
            p.say("div", &["fact"], &format!("Way back: {}", way.words(end)));
        }
    }
    if let Some(m) = map {
        if m.layer == "full" && !(m.checked && m.party.is_none()) {
            p.say("div", &["sub"], if m.checked { "Full layout shown." } else { "No checked layout for this floor." });
        }
        p.el("div", &["floors"], |p| {
            p.button(&[], Act::Do(Ask::Track), |p| p.text(if pages.track { "Track: On" } else { "Track: Off" }));
            if m.party.is_some() {
                p.button(&[], Act::Do(Ask::Heading), |p| p.text(if pages.facing { "Facing up" } else { "North up" }));
            }
        });
    }
    if v.plans.len() > 1 || (map.is_none() && !v.plans.is_empty()) {
        // The floor before or after the one on show; the last one while none is.
        let at = map.and_then(|m| v.plans.iter().position(|f| f.key == m.key));
        let beside = |step: isize| match at {
            Some(at) => at.checked_add_signed(step).and_then(|n| v.plans.get(n)),
            None => v.plans.last(),
        };
        p.el("div", &["floors"], |p| {
            let button = |p: &mut P, text: &str, ask: Option<Ask>| match ask {
                Some(ask) => p.button(&[], Act::Do(ask), |p| p.text(text)),
                None => p.el("button", &["off"], |p| p.text(text)),
            };
            let floor = |step| beside(step).map(|f| Ask::Floor(Some(f.key.clone())));
            button(p, "‹", floor(-1));
            button(p, "›", floor(1));
            button(p, "Here", map.filter(|m| m.party.is_none()).map(|_| Ask::Floor(None)));
        });
    }
    if let Some(m) = map.filter(|_| v.note_level != "off") {
        let empty = match v.note_level {
            "seen" => "No notes for the places reached here.",
            "hints" => "No hints for this floor.",
            _ => "No notes for this floor.",
        };
        if v.notes.is_empty() {
            p.say("div", &["sub"], empty);
        } else {
            p.el("div", &["list"], |p| {
                for (n, letter) in v.notes.iter().zip(letters(m, &v.notes)) {
                    let letter = letter.map_or(String::new(), |l| format!("{l}. "));
                    let name = if n.name.is_empty() { "Hint. ".into() } else { format!("{letter}{}. ", n.name) };
                    p.el("div", &[], |p| {
                        p.say("b", &[], &name);
                        p.text(n.text);
                    });
                }
            });
        }
    }
    let key = sheet.map_or(String::new(), |s| s.key(way, "a way to another place"));
    if !key.is_empty() {
        p.say("div", &["sub"], &key);
    }
    notices(p, "div", v);
}
