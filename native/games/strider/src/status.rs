// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show, read from work RAM, the cartridge and the status display.

use crate::parts::{gear, guardians, place, things, Gear, Guardian, Place, Thing};
use crate::wideview::{play_layout, CAMERA};
use mdengine::vdp::Vdp;
use shared::{Bytes, View};
use widescreen::{is_dark, Machine};

/// The first of the display's tiles: the digits.
const DIGITS: i32 = 0x680;
/// Its empty tile.
const EMPTY: i32 = 0x6ff;
/// Two others: the colon in the time, and the hero's picture before the spare lives.
const COLON: i32 = 0x68b;
const HERO: i32 = 0x698;

#[derive(Clone)]
pub(crate) struct Counters {
    score: String,
    time: String,
    spare: String,
}

/// The counters as the display has them: the time in memory counts frames, and can pass a second before the number does.
fn counters(vdp: &Vdp) -> Option<Counters> {
    let row = ((vdp.reg[3] as i32 & 0x3c) << 10) + 128;
    let tile = |x: i32| vdp.vram[..].u16(row + x * 2) & 0x7ff;
    let digits = |cells: std::ops::RangeInclusive<i32>| {
        let mut text = String::new();
        for tile in cells.map(tile).skip_while(|&tile| tile == EMPTY) {
            text.push(char::from_digit(u32::try_from(tile - DIGITS).ok()?, 10)?);
        }
        (!text.is_empty()).then_some(text)
    };
    if (tile(24), tile(14)) != (COLON, HERO) {
        return None;
    }
    let seconds = digits(25..=26).filter(|s| s.len() == 2)?;
    Some(Counters { score: digits(7..=12)?, time: format!("{}:{seconds}", digits(23..=23)?), spare: digits(16..=16)? })
}

/// Where the next part begins, on this part's map.
pub struct Way {
    pub to: i32,
    pub x: i32,
    pub y: i32,
}
say::fields!(Way { to, x, y });

pub struct Status {
    pub key: String,
    pub stage: i32,
    pub phase: i32,
    pub gear: Gear,
    /// Hiryu, and the corner of the console's picture, in pixels of the part.
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
    pub screen_y: i32,
    pub ways: Vec<Way>,
    pub things: Vec<Thing>,
    pub score: String,
    pub time: String,
    pub spare: String,
    pub guardians: Vec<Guardian>,
}

/// What the pages show only after a tap.
#[derive(Clone, Copy, Default)]
pub struct Shown {
    /// The way on, the pick-ups and the hidden ones on the map.
    pub marks: bool,
    /// How a guardian is beaten.
    pub how: bool,
}
say::fields!(Shown { marks, how });

pub struct Seen {
    pub status: Option<Status>,
    pub shown: Shown,
}
say::fields!(Seen { status, shown });

impl say::Say for Status {
    fn say(&self, at: &str, out: &mut String) {
        let g = &self.gear;
        let fields: Vec<(&str, &dyn say::Say)> = vec![
            ("key", &self.key),
            ("stage", &self.stage),
            ("phase", &self.phase),
            ("max", &g.max),
            ("health", &g.health),
            ("blows", &g.blows),
            ("safe", &g.safe),
            ("panther", &g.panther),
            ("robots", &g.robots),
            ("life_taken", &g.life_taken),
            ("next_life", &g.next_life),
            ("x", &self.x),
            ("y", &self.y),
            ("screen_x", &self.screen_x),
            ("screen_y", &self.screen_y),
            ("ways", &self.ways),
            ("things", &self.things),
            ("score", &self.score),
            ("time", &self.time),
            ("spare", &self.spare),
            ("guardians", &self.guardians),
        ];
        say::named(fields.into_iter().map(|(name, value)| (name.to_string(), value)).collect(), at, out)
    }
}

#[derive(Default)]
pub struct Reader {
    pub shown: Shown,
    /// None while no stage is played.
    pub(crate) counters: Option<Counters>,
}

fn status(rom: &[u8], ram: &[u8], shown: Counters) -> Option<Status> {
    let Place { stage, part, left, top, width, height, key, on } = place(ram)?;
    let on_map = |x: i32, y: i32| (x.clamp(0, width), y.clamp(0, height));
    let way = |&[to, x, y]: &[i32; 3]| {
        let (x, y) = on_map(x - left, y - top);
        Way { to, x, y }
    };
    // The game keeps those of the part before and after as well: a cell or two over the edge is this one's.
    let near = |t: &Thing| (-23..width + 24).contains(&(t.x - left)) && (-23..height + 24).contains(&(t.y - top));
    let thing = |t: Thing| {
        let (x, y) = on_map(t.x - left, t.y - top);
        Thing { x, y, ..t }
    };
    let gear = gear(ram);
    let Counters { score, time, spare } = shown;
    (1..=5).contains(&gear.max).then(|| Status {
        key,
        stage,
        phase: part,
        gear,
        x: ram.u16(0xa008) - left,
        y: ram.u16(0xa00c) - top,
        screen_x: ram.u16(CAMERA[0][0]) - left,
        screen_y: ram.u16(CAMERA[0][1]) - top,
        ways: on.iter().map(way).collect(),
        things: things(ram).filter(near).map(thing).collect(),
        score,
        time,
        spare,
        guardians: guardians(rom, ram),
    })
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        Seen { status: self.counters.clone().and_then(|counters| status(rom, ram, counters)), shown: self.shown }
    }

    fn after_frame(&mut self, m: &Machine) {
        self.counters = if play_layout(m.vdp) && !is_dark(m.vdp) { counters(m.vdp) } else { None };
    }
}
