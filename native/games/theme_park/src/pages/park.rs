// SPDX-License-Identifier: GPL-3.0-only
//! The Park, Rides and Bank pages, and the map of the plot.

use super::{Ask, Pages, P};
use crate::guide::Guide;
use crate::park::{Park, SIDE};
use mdpages::ui::{thousands, when, Colour, Pen};
use mdpages::{Act, Room};

pub const SHEET: &str = "
.tp.map { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); overflow: hidden; }
.tp .field { flex: 1; min-height: 0; display: flex; gap: calc(var(--mm) * 3); }
.tp .plot { flex: 1; min-width: 0; height: 100%; background: #101f2a; }
.tp .key { flex: none; display: flex; flex-direction: column; justify-content: center; gap: calc(var(--mm) * 1.2); }
.tp .key button { display: flex; flex-direction: row; align-items: center; gap: calc(var(--mm) * 2); min-height: calc(var(--mm) * 12); }
.tp .key button.off { opacity: 0.6; text-decoration: line-through; }
.tp .sign { flex: none; width: calc(var(--mm) * 3.6); height: calc(var(--mm) * 3.6); }
";

const KEY: [(char, &str, Colour); 6] = [
    ('P', "Path", [0xf6, 0xd3, 0x88, 255]),
    ('Q', "Queue", [0x82, 0xdf, 0xff, 255]),
    ('R', "Ride", [0xfc, 0x82, 0x69, 255]),
    ('S', "Shop", [0xd4, 0xab, 0xfe, 255]),
    ('E', "Entrance", [0xff, 0xfc, 0xf2, 255]),
    ('G', "Gate", [0xee, 0xa7, 0xbe, 255]),
];
const GRASS: Colour = [0x17, 0x40, 0x36, 255];
const RULE: Colour = [0x22, 0x50, 0x44, 255];
const DARK: Colour = [0x0c, 0x1a, 0x23, 255];
const WHITE: Colour = [255; 4];
const RING: Colour = [0xff, 0xe1, 0x4d, 255];

/// Squares to ring on the map, and the words above it.
pub struct Marked<'a> {
    pub title: String,
    pub at: &'a [i32],
}

fn rows(p: &mut P, rows: &[(&str, i64)]) {
    for &(label, value) in rows {
        p.el("div", &["row"], |p| {
            p.say("span", &[], label);
            p.say("b", &[], &thousands(value));
        });
    }
}

/// The first of the park's figures.
fn state(p: &mut P, park: &Park) {
    let number = |label, value: i32| (label, i64::from(value));
    rows(p, &[number("Cash", park.cash), number("Visitors", park.visitors), number("Ticket", park.ticket)]);
    p.el("div", &["row"], |p| {
        p.say("span", &[], "Mood score");
        p.say("b", &[], &park.mood.map_or("—".into(), thousands));
    });
    rows(p, &[number("Rides", park.rides.len() as i32), number("Pending", park.pending)]);
}

/// Beside the game's picture on a device with one screen.
pub fn dashboard(p: &mut P, park: &Park) {
    p.el("div", &["tp", "small"], |p| {
        p.say("h3", &[], if park.open { "Park open" } else { "Park closed" });
        state(p, park);
    });
}

pub fn figures(p: &mut P, park: &Park) {
    p.el("div", &["tp"], |p| {
        p.el("h3", &["heading"], |p| {
            p.text(if park.open { "Park open" } else { "Park closed" });
            p.button(&[], Act::Do(Ask::Figures), |p| p.text("Map"));
        });
        state(p, park);
        rows(p, &[("Admissions", park.admissions.into()), ("Staff", park.staff.into())]);
        p.say("p", &[], "Pending costs still come out of cash. Mood score averages the visitors’ internal scores. The game shows a face.");
    });
}

pub fn bank(p: &mut P, park: &Park) {
    p.el("div", &["tp"], |p| {
        p.say("h3", &[], "Bank");
        rows(
            p,
            &[
                ("Cash", park.cash.into()),
                ("Park value", park.value.into()),
                ("Loan", park.loan.into()),
                ("Monthly research", park.research.into()),
                ("Ticket", park.ticket.into()),
            ],
        );
    });
}

pub fn rides(p: &mut P, park: &Park, guide: Option<&Guide>) {
    p.el("div", &["tp"], |p| {
        p.say("h3", &[], &format!("Pointer · {}, {}", park.cursor.x, park.cursor.y));
        for (i, ride) in park.rides.iter().enumerate() {
            let what = if ride.kind == 14 { "Bouncy castle" } else { "Ride" };
            let link = if ride.entrance { "Entrance linked" } else { "No entrance" };
            p.el("div", &["row"], |p| {
                p.say("span", &[], &format!("{}. {what} · {}, {}", i + 1, ride.x, ride.y));
                p.say("b", &[], &format!("{} · {link}", thousands(ride.cost)));
                if let Some(w) = guide.and_then(|g| g.rides.get(i)) {
                    let until = if w.mending {
                        "A mechanic is on it.".into()
                    } else {
                        let turns = if w.left == 1 { "turn" } else { "turns" };
                        format!("About {} {turns} until it blows up.", w.left)
                    };
                    let words = format!("Wear {} of {}. {until}", w.wear, w.end);
                    p.say("div", &["wear", when(w.left <= 6 && !w.mending, "bad")], &words);
                }
            });
        }
        let note = if park.rides.is_empty() {
            "No rides yet. Open the icons with Start and choose Rides."
        } else {
            "Each ride shows its position, cost and entrance link."
        };
        p.say("p", &[], note);
    });
}

/// The corners of what the console shows, as squares of the plot: its sides lean with the ground's shear.
fn view(park: &Park) -> [[f32; 2]; 4] {
    let at = [park.cursor.x as f32 - 8.0, park.cursor.y as f32 - 6.0];
    [[0.0, 0.0], [320.0, 0.0], [320.0, 192.0], [0.0, 192.0]]
        .map(|[x, y]: [f32; 2]| [at[0] + (x + 104.0 - y / 2.0) / 24.0, at[1] + y / 16.0])
}

fn plot(pen: &mut Pen, park: &Park, hidden: &str, marked: &[i32], [left, top, side]: [f32; 3]) {
    let whole = side * SIDE as f32;
    let at = |x: f32, y: f32| [left + x * side, top + y * side];
    pen.fill(left, top, whole, whole, GRASS);
    for i in (0..SIDE).step_by(4) {
        let [x, y] = at(i as f32, i as f32);
        pen.fill(x, top, 1.0, whole, RULE);
        pen.fill(left, y, whole, 1.0, RULE);
    }
    for (i, ground) in (0..).zip(park.plan.chars()) {
        let Some((id, _, colour)) = KEY.iter().find(|k| k.0 == ground) else { continue };
        if !hidden.contains(*id) {
            let [x, y] = at((i % SIDE) as f32, (i / SIDE) as f32);
            pen.fill(x, y, side, side, *colour);
        }
    }
    let corners = view(park).map(|[x, y]| at(x, y));
    let [x, y] = at(park.cursor.x as f32, park.cursor.y as f32);
    for (colour, thick) in [(DARK, 4.0), (WHITE, 2.0)] {
        for (n, &from) in corners.iter().enumerate() {
            pen.line(from, corners[(n + 1) % 4], thick, colour);
        }
        pen.edge(x - thick / 2.0, y - thick / 2.0, side + thick, side + thick, thick, colour);
    }
    // A ring three squares wide round each place, dark outside and yellow inside, over any colour of the plot.
    for (colour, thick) in [(DARK, 6.0), (RING, 3.0)] {
        for &i in marked {
            let [x, y] = at((i % SIDE - 1) as f32, (i / SIDE - 1) as f32);
            let wide = 3.0 * side + thick;
            pen.edge(x - thick / 2.0, y - thick / 2.0, wide, wide, thick, colour);
        }
    }
}

pub fn map<'a>(p: &mut P<'a>, pages: &'a Pages, park: &'a Park, marked: Option<Marked<'a>>, _room: Room<'a>) {
    let title = match &marked {
        Some(m) => m.title.clone(),
        None if park.can_pan => format!("Park · {}, {}", park.cursor.x, park.cursor.y),
        None => "Park · Close menus and put tools away to pan".into(),
    };
    let at = marked.as_ref().map_or(&[][..], |m| m.at);
    let (back, label) = if marked.is_some() { (Ask::Back, "Back") } else { (Ask::Figures, "Figures") };
    p.el("div", &["tp", "map"], |p| {
        p.el("h3", &["heading"], |p| {
            p.say("span", &[], &title);
            p.button(&[], Act::Do(back), |p| p.text(label));
        });
        p.el("div", &["field"], |p| {
            p.grip(&["plot"], Act::Do(Ask::Map), move |pen| {
                // Whole pixels a square, in the middle.
                let side = (pen.width.min(pen.height) / SIDE as f32).floor().max(1.0);
                let whole = side * SIDE as f32;
                let place = [((pen.width - whole) / 2.0).floor(), ((pen.height - whole) / 2.0).floor(), side];
                pages.plot.set(place);
                // What the console shows may reach past the plot.
                pen.within([place[0], place[1], whole, whole], |pen| plot(pen, park, &pages.hidden, at, place));
            });
            p.el("div", &["key"], |p| {
                p.say("strong", &[], "Key");
                for (id, label, colour) in KEY {
                    let hidden = pages.hidden.contains(id);
                    p.button(&[when(hidden, "off")], Act::Do(Ask::Key(id)), |p| {
                        p.drawing(&["sign"], move |pen| pen.fill(0.0, 0.0, pen.width, pen.height, colour));
                        p.text(label);
                    });
                }
            });
        });
    });
}
