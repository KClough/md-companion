// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: the act in the game's own art with what is to be reached, and the player's figures.

use crate::status::{Reader, Seen, Status, ACT};
use crate::things::single;
use crate::wideview::{in_play, ACT_SIZE};
use mdpages::artmap::{Builder, Facts, Pace, Picture};
use mdpages::console::is_dark;
use mdpages::gamestyle::{StyleFacts, StyleWatch};
use mdpages::map::{At, Follow, Map, MapView, Open};
use mdpages::ui::{when, Colour, Gesture, Look, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::watched::Watched;
use shared::Bytes;
use widescreen::Machine;

const STYLE: &str = "
.cd { display: flex; flex-direction: column; height: 100%; overflow: auto; background: #0c1115; color: #f2f3e9; font-size: calc(var(--mm) * 4); line-height: 1.3; text-align: center; }
.cd h2 { margin: 0.35em 0; color: #ffe98c; font-size: 1.1em; font-weight: bold; }
.cd b { font-weight: bold; font-size: 1.45em; color: #5cedf2; }
.cd .room { flex: 1; min-height: 0; }
.cd .key { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.2em 1.2em; margin: 0.45em auto; color: #bed2d8; }
.cd .chip { display: flex; align-items: center; gap: 0.35em; }
.cd .ink { width: 0.52em; height: 0.52em; }
.cd .you { border-radius: 0.26em; background: #4bf2ff; }
.cd .view { background: #ffffff; }
.cd .supplies { background: #ffdb61; }
.cd .marks { background: #ff565b; }
.cd .exits { background: #68ffad; }
.cd .totals { flex: 1; display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.35em; margin: 0.5em; }
.cd .totals div { display: flex; flex-direction: column; justify-content: center; align-items: center; padding: 0.15em; background: #17252b; border-bottom: 0.1em solid #58828d; }
.cd.narrow .totals { grid-template-columns: repeat(2, 1fr); margin: 0.15em; gap: 0.15em; }
";

const LOOK: &str = "
.look .cd { background: var(--gs-back); color: var(--gs-text); font-size: var(--gs-body); }
.look .cd h2, .look .cd b { color: var(--gs-text); font-size: var(--gs-head); font-weight: normal; }
.look .cd .key { color: var(--gs-text); }
.look .cd .totals div { background: var(--gs-back); border-bottom: 0.1em solid var(--gs-light); }
";
/// Narrower than this many layout units, the figures stand two in a row.
const NARROW: f32 = 85.0;
const WAITING: &str = "Waiting for one-player action";

/// The frame and the letters of the lower counter box. The digits are the tiles from 1, then the capitals, the small
/// letters and a few signs. Only the lines of colours that do not cycle are waited for.
const FACTS: StyleFacts = StyleFacts {
    text: 14,
    back: 15,
    frame: Some([0xba, 0xbb, 0xbc, 0xb7, 0x3f, 0xb8, 0xc4, 0xcb, 0xc5]),
    still_lines: &[0, 1, 2],
    accept: |look| look.text[..3] == [0xcc; 3] && look.back[..3] == [0; 3],
    ..StyleFacts::new(0, 0x44, letter)
};

fn letter(code: usize) -> Option<char> {
    let code = code as u8;
    match code {
        1..=10 => Some((b'0' + code - 1) as char),
        11..=36 => Some((b'A' + code - 11) as char),
        37..=62 => Some((b'a' + code - 37) as char),
        64 => Some('.'),
        66 => Some('!'),
        67 => Some(','),
        68 => Some('-'),
        _ => None,
    }
}

/// Plane B as it is shown: it holds the whole act.
struct Land;

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        format!("act-{}", c.ram.u16(ACT))
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        Some(ACT_SIZE.map(|n| n as usize))
    }

    fn in_play(&mut self, c: &Console) -> bool {
        in_play(&Machine { rom: c.rom, ram: c.ram, vdp: c.vdp }) && single(c.ram)
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        c.vdp.vram[..].u16(0xc000 + 2 * (64 * y + x)) as u16
    }

    /// Colours of the fourth line cycle even at rest.
    fn colours(&self, c: &Console) -> u32 {
        c.vdp.cram[..48].iter().map(|&colour| u32::from(colour)).sum()
    }
}

/// The map: dragged and pinched.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ask;

type P<'a> = Page<'a, Act<Ask>>;

pub struct Pages {
    pub watched: Watched<Reader>,
    look: StyleWatch,
    land: Builder<Land>,
    view: MapView,
}

fn goal(s: &Status) -> String {
    match s.remaining {
        0 if s.exits.is_empty() => "Find the exit".into(),
        0 => "Leave by a green exit".into(),
        _ if s.marks.iter().all(|m| m.kind != 0) => "Last mark reached".into(),
        1 => "1 mark left".into(),
        n => format!("{n} marks left"),
    }
}

/// What lies on the act: the console's opening, the exits, the places and the player. Sizes are in the act's pixels.
fn marks(pen: &mut Pen, at: &At, s: &Status) {
    let dot = at.to([1.0, 0.0])[0] - at.to([0.0, 0.0])[0];
    let dark: Colour = [0x10, 0x0e, 0x19, 255];
    at.frame(pen, [s.camera_x as f32, s.camera_y as f32, 152.0, 136.0], dot, [255; 4]);
    for p in &s.exits {
        at.frame(pen, [p.x, p.y, p.w, p.h].map(|n| n as f32), 3.0 * dot, [0x68, 0xff, 0xad, 255]);
    }
    for p in &s.marks {
        let [x, y] = at.to([p.x as f32 + 8.0, p.y as f32 + 8.0]);
        let ink = if p.kind == 0 { [0xff, 0x56, 0x5b, 255] } else { [0xff, 0xdb, 0x61, 255] };
        for (thick, colour) in [(5.0, dark), (3.0, ink)] {
            if p.kind == 0 {
                let arm = 5.0 * dot;
                pen.line([x - arm, y - arm], [x + arm, y + arm], thick * dot, colour);
                pen.line([x - arm, y + arm], [x + arm, y - arm], thick * dot, colour);
            } else {
                let half = (4.0 + thick / 2.0) * dot;
                pen.edge(x - half, y - half, 2.0 * half, 2.0 * half, thick * dot, colour);
            }
        }
    }
    let [x, y] = at.to([s.x as f32, s.y as f32]);
    pen.circle(x, y, 7.0 * dot, 0.0, [0x00, 0x17, 0x1b, 255]);
    pen.circle(x, y, 5.0 * dot, 0.0, [0x4b, 0xf2, 0xff, 255]);
}

fn figures(p: &mut P, s: &Status) {
    let supplies = s.marks.iter().filter(|m| m.kind != 0).count() as i32;
    p.el("div", &["totals"], |p| {
        for (label, n) in [
            ("Lives", s.lives),
            ("Credits", s.credits),
            ("Specials", s.special),
            ("Rounds", s.ammo),
            ("Shells", s.reserve),
            ("Supplies", supplies),
        ] {
            p.el("div", &[], |p| {
                p.say("span", &[], label);
                p.say("b", &[], &n.to_string());
            });
        }
    });
    p.say("div", &["key"], if s.remaining > 0 { "Find the marks on Map." } else { "See Map for exits." });
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader::default()),
            look: StyleWatch::default(),
            land: Builder::new(Land, Pace { rows: 32, ..Pace::default() }, run),
            view: MapView::new(ratio),
        }
    }

    fn map<'a>(&'a self, p: &mut P<'a>, s: &'a Status, made: Option<&'a Picture>, now: f64) {
        let area = format!("act-{}", s.act - 1);
        let Some(made) = made.filter(|made| made.key.split('#').next() == Some(&area)) else {
            return p.say("div", &["key"], "Loading map…");
        };
        p.grip(&["room"], Act::Do(Ask), move |pen| {
            let map = Map { follow: Follow::Never, ..Map::new(&made.key, &made.land, None, Open::Fit) };
            self.view.draw(pen, now, &map, |pen, at| marks(pen, at, s));
        });
        p.el("div", &["key"], |p| {
            let last = if s.remaining > 0 { ("marks", "Marks") } else { ("exits", "Exits") };
            for (ink, label) in [("you", "You"), ("view", "View"), ("supplies", "Supplies"), last] {
                p.el("span", &["chip"], |p| {
                    p.el("span", &["ink", ink], |_| {});
                    p.say("span", &[], label);
                });
            }
        });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[LOOK] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.look.after_frame(&FACTS, c);
        self.watched.view.playing = !is_dark(c.vdp) && self.land.facts.in_play(c);
        self.land.after_frame(c);
        self.watched.after_frame(c);
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map"), Entry::new("status", "Status")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(Seen { status }) = self.watched.seen() else { return };
        p.el("div", &["cd", when(room.units() < NARROW, "narrow")], |p| {
            let Some(s) = status else { return p.say("div", &[], WAITING) };
            p.say("h2", &[], &format!("Act {} · {} · {}", s.act, s.time, goal(s)));
            if id == "map" {
                self.map(p, s, self.land.picture(), room.now);
            } else {
                figures(p, s);
            }
        });
    }

    fn ask(&mut self, _ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.land.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
