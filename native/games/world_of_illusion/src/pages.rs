// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: the stage's figures, and a map of the room in the game's own art.

use crate::level::{is_filled, room, Rooms};
use crate::status::{has_map, room_key, Reader, Status};
use mdpages::artmap::Facts;
use mdpages::ui::{Gesture, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::chunked::Level;
use shared::stagemap::{self, StageMap};
use shared::watched::Watched;
use widescreen::Machine;

const STYLE: &str = "
.world { overflow: auto; height: 100%; font-size: calc(5 * var(--mm)); line-height: 1.6; }
.world .row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 1em; }
.world b { font-weight: 700; white-space: nowrap; }
";

/// The foreground alone: what is behind it moves at a speed of its own.
struct Ground;

impl Facts for Ground {
    fn key(&mut self, c: &Console) -> String {
        room_key(c.ram)
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        let [left, right, top, bottom] = room(c.ram);
        is_filled(c.ram, 0).then(|| [right - left, bottom - top].map(|cells| cells as usize * 8))
    }

    fn in_play(&mut self, c: &Console) -> bool {
        has_map(c.ram) && Rooms::in_act(&Machine { rom: c.rom, ram: c.ram, vdp: c.vdp })
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        let [left, _, top, _] = room(c.ram);
        let mut cell = [0];
        Rooms::layout(c.ram, 0, left + x, top + y, &mut cell);
        cell[0] as u16
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    map: StageMap<Ground>,
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(ratio: f32, run: u32) -> Pages {
        Pages { watched: Watched::new(Reader), map: StageMap::new(Ground, ratio, run) }
    }
}

fn status(p: &mut Page<Act<()>>, status: Option<&Status>) {
    p.el("div", &["world"], |p| {
        let Some(s) = status else {
            return p.say("div", &[], "Start a one-player stage to see your status.");
        };
        p.say("b", &[], &format!("Stage {}", s.stage));
        for (label, value) in [("Lives", s.lives.to_string()), ("Health cards", format!("{} / 8", s.cards))] {
            p.el("div", &["row"], |p| {
                p.say("span", &[], label);
                p.say("b", &[], &value);
            });
        }
    });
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
        let Some(views) = self.watched.seen() else { return };
        match id {
            "status" => status(p, views.status.as_ref()),
            _ => self.map.page(p, room, views.at.as_ref(), ()),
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
