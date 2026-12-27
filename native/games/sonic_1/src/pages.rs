// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: a map of the ground with Sonic on it, and the act's figures.

use crate::look;
use crate::status::{ActView, Ground, Reader};
use mdpages::map::{Follow, Map, MapView, Open};
use mdpages::ui::{when, Colour, Gesture, Land, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::fnv;
use shared::watched::Watched;
use std::sync::Arc;

const NO_ACT: &str = "Start an act to see the level.";
/// Pixels of the level to one of the map, and pixels of the map along a chunk.
const STEP: f32 = 4.0;
const CHUNK: usize = 64;
/// Seconds until the map goes back to Sonic.
const HOLD: f64 = 3.0;
/// So many seconds of air, or fewer, are a warning.
const LOW_AIR: i32 = 10;

const SKY: Colour = [0x10, 0x20, 0x39, 255];
const GROUND: Colour = [0x56, 0xd8, 0xb3, 255];
const SONIC: Colour = [0xff, 0xd5, 0x36, 255];
const EDGE: Colour = [0x13, 0x15, 0x23, 255];

const STYLE: &str = "
.s1 { display: flex; flex-direction: column; width: 100%; height: 100%; font-size: calc(var(--mm) * 5); line-height: 1.45; color: #cfdef2; }
.s1 .map { flex: 1; min-height: 0; }
.s1 .air { flex: none; text-align: center; }
.s1-status { overflow: auto; }
.s1-status b { color: #ffda52; font-weight: 700; }
.s1-status .row { display: flex; justify-content: space-between; flex-wrap: wrap; padding: calc(var(--mm) * 1) 0; border-bottom: 1px solid #344762; }
.s1-status strong { color: #ffffff; font-weight: 700; }
.s1-status .warning strong { color: #ff956e; }
";

/// The game draws no windows, so buttons and the bottom row have plain borders.
const LOOK: &str = "
.themed .pp-nav .pp-name, .themed .pp-nav .pp-chev, .themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-body); border: 2px solid var(--gs-sky); border-radius: calc(var(--mm) * 1.4); frame: none; }
.themed .pp-list button.on { border-color: var(--gs-yellow); color: var(--gs-text); }
.look .s1 { color: var(--gs-text); line-height: 1.4; }
.look .s1-status b { color: var(--gs-yellow); font-size: var(--gs-head); }
.look .s1-status .row { border-bottom: 1px solid var(--gs-sky); align-items: baseline; }
.look .s1-status span { color: var(--gs-yellow); }
.look .s1-status strong { color: var(--gs-text); font-size: var(--gs-large); }
.look .s1-status .warning strong { color: #ff956e; }
";

pub struct Pages {
    pub watched: Watched<Reader>,
    look: Option<Look>,
    view: MapView,
    /// The ground's picture, by the act's name and what it was made from.
    land: Option<(String, Arc<Land>)>,
}

type P<'a> = Page<'a, Act<()>>;

impl Pages {
    /// `ratio` is that of the screen.
    pub fn new(ratio: f32) -> Pages {
        Pages { watched: Watched::new(Reader), look: None, view: MapView::new(ratio), land: None }
    }

    fn act(&self) -> Option<&ActView> {
        self.watched.seen()?.act.as_ref()
    }

    fn map<'a>(&'a self, p: &mut P<'a>, room: Room<'a>) {
        let (Some(act), Some((_, land))) = (self.act(), &self.land) else {
            return p.el("div", &["s1"], |p| p.say("div", &[], NO_ACT));
        };
        p.el("div", &["s1"], |p| {
            p.grip(&["map"], Act::Do(()), move |pen| {
                let at = [act.x, act.y].map(|n| n as f32 / STEP);
                // A game that is about running: the map returns to Sonic by itself, whether he moves or not.
                let map = Map { follow: Follow::After(HOLD), ..Map::new(&act.name, land, Some(at), Open::At(room.ratio)) };
                self.view.draw(pen, room.now, &map, |pen, at| {
                    let screen = [act.camera_x as f32, act.camera_y as f32, 320.0, 224.0].map(|n| n / STEP);
                    at.frame(pen, screen, 2.0 * room.ratio.round().max(1.0), [255; 4]);
                    if let Some(target) = at.target {
                        let ([x, y], radius) = (at.to(target), 1.6 * room.unit);
                        let edge = room.ratio.max(1.0);
                        pen.circle(x, y, radius, 0.0, SONIC);
                        pen.circle(x, y, radius + edge / 2.0, edge, EDGE);
                    }
                });
            });
            if let Some(air) = act.air {
                p.say("div", &["air"], &format!("Air {air} s"));
            }
        });
    }

    fn status(&self, p: &mut P) {
        let Some(act) = self.act() else {
            return p.el("div", &["s1 s1-status"], |p| p.say("b", &[], NO_ACT));
        };
        p.el("div", &["s1 s1-status"], |p| {
            p.say("b", &[], &act.name);
            let mut row = |label: &str, value: &str, warns: bool| {
                p.el("div", &["row", when(warns, "warning")], |p| {
                    p.say("span", &[], label);
                    p.say("strong", &[], value);
                });
            };
            if let Some(air) = act.air {
                row("Air", &format!("{air} s"), air <= LOW_AIR);
            }
            row("Rings", &act.rings.to_string(), act.rings == 0);
            row("Time", &act.time, false);
            row("Lives", &act.lives.to_string(), false);
            row("Score", &act.score.to_string(), false);
        });
    }
}

/// The ground, four pixels to a block of 16.
fn picture(ground: &Ground) -> Option<Land> {
    Land::from_picture(ground.width * CHUNK, ground.height * CHUNK, |x, y| {
        let number = ground.layout[y / CHUNK * 64 + x / CHUNK];
        let rows = ground.chunks.get(&number);
        let is_ground = rows.is_some_and(|rows| rows[y % CHUNK / 4] >> (x % CHUNK / 4) & 1 != 0);
        if is_ground { GROUND } else { SKY }
    })
}

impl Game for Pages {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[LOOK] };
    const FIRST: &'static str = "map";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        if self.look.is_none() {
            self.look = look::read(c.rom);
        }
        if !self.watched.after_frame(c) {
            return;
        }
        let act = self.watched.seen().and_then(|v| v.act.as_ref());
        let Some(act) = act.filter(|a| a.terrain.width != 0) else {
            self.land = None;
            return;
        };
        let ground = &act.terrain;
        let chunks = ground.chunks.values().flatten().flat_map(|row| row.to_be_bytes());
        let key = format!("{} {:08x}", act.name, fnv(ground.layout.iter().copied().chain(chunks)));
        if self.land.as_ref().is_none_or(|(of, _)| *of != key) {
            self.land = picture(ground).map(|land| (key, Arc::new(land)));
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("status", "Status"), Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        if id == "status" { self.status(p) } else { self.map(p, room) }
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }

    fn moved(&mut self, _ask: (), gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
