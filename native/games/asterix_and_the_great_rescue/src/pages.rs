// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: lives, energy and the stage clock, and the stage in the game's own art.

use crate::status::{delta, stage, status, Reader, Seen};
use crate::wideview::{entry, shows_stage, size};
use mdpages::artmap::Facts;
use mdpages::ui::{Gesture, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::stagemap::{self, StageMap};
use shared::watched::Watched;
use widescreen::Machine;

const STYLE: &str = "
.rescue { overflow: auto; height: 100%; font-size: calc(var(--mm) * 4.5); line-height: 1.6; }
.rescue div { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 1em; }
.rescue b { font-weight: bold; white-space: nowrap; }
";
const NO_MAP: &str = "The map shows here in a stage. A room of one screen has none.";

/// The foreground alone: what is behind it moves at a speed of its own.
struct Land;

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        stage(c.ram)
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        size(c.ram, delta(c.ram)?).map(|cells| cells.map(|n| n as usize * 8))
    }

    fn in_play(&mut self, c: &Console) -> bool {
        let m = Machine { rom: c.rom, ram: c.ram, vdp: c.vdp };
        status(c.ram).is_some() && delta(c.ram).is_some_and(|delta| shows_stage(&m, delta))
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        delta(c.ram).map_or(0, |delta| entry(c.rom, c.ram, delta, 0, x, y) as u16)
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    map: StageMap<Land>,
}

fn status_page(p: &mut Page<Act<()>>, v: &Seen) {
    p.el("div", &["rescue"], |p| {
        let Some(s) = &v.status else { return p.say("div", &[], "Enter a stage to see your status.") };
        let energy = format!("{} / 6", s.energy);
        for (label, value) in [("Lives", s.lives.to_string()), ("Energy", energy), ("Timer", s.timer.clone())] {
            p.el("div", &[], |p| {
                p.say("span", &[], label);
                p.say("b", &[], &value);
            });
        }
    });
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(ratio: f32, run: u32) -> Pages {
        let mut map = StageMap::new(Land, ratio, run);
        map.words = [NO_MAP, NO_MAP];
        Pages { watched: Watched::new(Reader), map }
    }
}

impl Game for Pages {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[stagemap::STYLE, STYLE], letters: [5.0, 6.0], look: &[] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.map.after_frame(c);
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("status", "Status"), Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<()>>) {
        let Some(v) = self.watched.seen() else { return };
        if id == "map" {
            self.map.page(p, room, v.at.as_ref(), ());
        } else {
            status_page(p, v);
        }
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }

    fn moved(&mut self, _ask: (), gesture: Gesture, now: f64) {
        self.map.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.map.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.map.moving(now)
    }
}
