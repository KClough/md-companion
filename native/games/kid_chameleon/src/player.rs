// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: Kid, the helmet he wears, where he is, and the ways out of the levels.

use crate::levels::{Chart, Way, HELMETS, LAST, NAMES};
use crate::marks::{marks, Mark};
use crate::wideview::{CAMERA_X, CAMERA_Y, GAME_MODE, HEIGHT_BLOCKS, LAYOUT, LEVEL, PLAY, WIDTH_BLOCKS};
use shared::{Bytes, View};

pub const KID_X: i32 = 0xfa2c;
pub const KID_Y: i32 = 0xfa2e;
const HELMET: i32 = 0xfc46;
/// The number of the game's own Controls option, and the hits a power has added.
const CONTROL_CHOICE: i32 = 0xfdca;
const EXTRA_HITS: i32 = 0xfc4a;

/// The console's buttons for running, jumping and the special move, by that option.
pub static CONTROLS: [[&str; 3]; 6] =
    [["A", "B", "C"], ["A", "C", "B"], ["B", "A", "C"], ["C", "A", "B"], ["B", "C", "A"], ["C", "B", "A"]];

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Point {
    pub x: i32,
    pub y: i32,
}
say::fields!(Point { x, y });

/// All in pixels of the level.
#[derive(Clone, Debug, PartialEq)]
pub struct Whereabouts {
    pub level: i32,
    pub size: [i32; 2],
    pub kid: Point,
    /// The corner of the console's picture.
    pub screen: Point,
}
say::fields!(Whereabouts { level, size, kid, screen });

pub fn whereabouts(ram: &[u8]) -> Option<Whereabouts> {
    let (width, height) = (ram.u16(WIDTH_BLOCKS), ram.u16(HEIGHT_BLOCKS));
    if ram.u16(GAME_MODE) != PLAY || width == 0 || height == 0 || LAYOUT + width * height * 2 > 0x10000 {
        return None;
    }
    Some(Whereabouts {
        level: ram.u16(LEVEL),
        size: [width * 16, height * 16],
        kid: Point { x: ram.u16(KID_X), y: ram.u16(KID_Y) },
        screen: Point { x: ram.s16(CAMERA_X), y: ram.s16(CAMERA_Y) },
    })
}

#[derive(Clone, Debug, PartialEq)]
pub struct Player {
    pub level: i32,
    pub name: String,
    /// By `HELMETS`.
    pub helmet: i32,
    pub form: &'static str,
    pub time: String,
    pub hp: i32,
    pub most: i32,
    pub lives: i32,
    pub diamonds: i32,
    /// By `CONTROLS`.
    pub controls: i32,
    pub goal: &'static str,
}
say::fields!(Player { level, name, helmet, form, time, hp, most, lives, diamonds, controls, goal });

fn goal(level: i32, x: i32, y: i32, helmet: i32) -> &'static str {
    match level {
        LAST => "Defeat the boss to reveal the flag at the lower left.",
        0 => "Cross the slopes and bridges to the flag on the right.",
        1 if y > 400 && x < 1840 => "Follow the cave to the right.",
        1 if y > 510 && x < 1940 => "Break the low ceiling with jumps. Leave room for a running jump.",
        1 if y > 400 => "Jump onto the pad at the right end and press Down.",
        1 if x < 384 => "Drop down the well before the rock wall.",
        1 => "Cross the woods to the flag on the right.",
        2 if y > 1500 && x < 160 && helmet == 7 => "Run right through the wall.",
        2 if y > 1500 && x < 160 => "Jump under the prize blocks for the Berzerker helmet.",
        _ => "",
    }
}

fn player(ram: &[u8], at: &Whereabouts) -> Player {
    let helmet = ram.u16(HELMET);
    let worn = HELMETS.get(helmet as usize);
    let controls = ram.u16(CONTROL_CHOICE);
    Player {
        level: at.level,
        name: NAMES.get(at.level as usize).map_or_else(|| format!("Level {}", at.level + 1), |name| name.to_string()),
        helmet: if worn.is_some() { helmet } else { 0 },
        form: worn.map_or("Changing helmet", |h| h.name),
        time: format!("{}:{}{}", ram.u16(0xfc22), ram.u16(0xfc20), ram.u16(0xfc1e)),
        hp: ram.u16(0xfc40),
        most: worn.map_or(3, |h| h.hits) + ram.u16(EXTRA_HITS),
        lives: ram.u16(0xfc3e),
        diamonds: ram.u16(0xfc42),
        controls: if controls < CONTROLS.len() as i32 { controls } else { 0 },
        goal: goal(at.level, at.kid.x, at.kid.y, helmet),
    }
}

/// What the player has asked to see.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Asked {
    /// The signs on the map.
    pub signs: bool,
    /// The ways between the levels.
    pub ways: bool,
    /// The whole level, or what is round Kid.
    pub whole: bool,
}
say::fields!(Asked { signs, ways, whole });

impl Default for Asked {
    fn default() -> Self {
        Asked { signs: false, ways: false, whole: true }
    }
}

pub struct Views {
    pub player: Option<Player>,
    /// Counts the goals: with a new one the hint is hidden again.
    pub hint_revision: i32,
    /// Counts the levels and the jumps in time.
    pub scene: i32,
    pub at: Option<Whereabouts>,
    pub marks: Vec<Mark>,
    /// The ways out of the level being played.
    pub here: Vec<Way>,
    /// The level picked on the chart, and its ways.
    pub picked: i32,
    pub ways: Vec<Way>,
    pub asked: Asked,
}
say::fields!(Views { player, hint_revision, scene, at, marks, here, picked, ways, asked });

#[derive(Default)]
pub struct Reader {
    chart: Option<Chart>,
    pub asked: Asked,
    pub picked: i32,
    /// Of the last look.
    level: Option<i32>,
    goal: Option<&'static str>,
    frame: Option<u64>,
    hint_revision: i32,
    scene: i32,
}

/// Frames after which a look is late: another moment was loaded.
const LATE: u64 = 60;

impl Reader {
    pub fn new(asked: Asked) -> Reader {
        Reader { asked, ..Reader::default() }
    }
}

impl View for Reader {
    type Seen = Views;

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Views {
        let at = whereabouts(ram);
        let player = at.as_ref().map(|at| player(ram, at));
        let level = player.as_ref().map(|p| p.level);
        let goal = player.as_ref().map(|p| p.goal);
        let jumped = self.frame.replace(frame).is_some_and(|last| !(last..last + LATE).contains(&frame));
        let new = jumped || level != self.level;
        self.scene += new as i32;
        self.hint_revision += (new || goal != self.goal) as i32;
        if new {
            self.picked = level.unwrap_or(0);
        }
        (self.level, self.goal) = (level, goal);
        let chart = self.chart.get_or_insert_with(|| Chart::new(rom));
        let picked = if self.asked.ways { self.picked } else { level.unwrap_or(0) };
        Views {
            hint_revision: self.hint_revision,
            scene: self.scene,
            marks: if player.is_some() { marks(ram, rom, chart) } else { Vec::new() },
            here: chart.ways(level.unwrap_or(0)).into(),
            picked,
            ways: chart.ways(picked).into(),
            asked: self.asked,
            player,
            at,
        }
    }
}
