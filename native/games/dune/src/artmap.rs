// SPDX-License-Identifier: GPL-3.0-only
//! What Dune's pages show, gathered from work RAM, the cartridge and the video chip.
//!
//! The map in the game's own art uses the same cells as widescreen: both planes of the grid's squares
//! (`wideview::cell_row`), over the mission's part of the grid only. Ground, buildings (tiles in the ground plane) and
//! shroud look exactly as the game draws them, and ground never uncovered is black. Units are sprites and are not in it:
//! once a second every unit is drawn as the game's sprite routine would (sprites.rs: its frame, flips and house colour,
//! from the tiles in video memory). Other houses' units show only on uncovered squares, as in the game.
//!
//! Pictures are made only while the battlefield is in play (the layout of play, the screen lit, both planes on the
//! console's picture equal to the grid). `area_key` changes with the ground and the shroud: a building put down, damaged
//! or destroyed, ground uncovered.

use crate::build::*;
use crate::figures::{read_figures, Figures};
use crate::mission::{read_goal, GoalView, Warning, WarningWatch};
use crate::panels::*;
use crate::sprites::{copied_sources, units_picture, UnitsPicture, UNITS_MAGIC};
use crate::status::{read_status, DuneStatusView};
use crate::wideview::{pictures_known, play_layout, shows_grid};
use shared::{fnv, Bytes, View};
use std::cell::OnceCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;
use widescreen::{is_dark, Machine};

/// Frames between two drawings of the units' pictures (a second).
pub const UNITS_EVERY: i32 = 60;

/// True when the screen is lit and both planes on it match the grid, so not in a menu or a briefing.
pub fn battlefield_in_play(m: &Machine) -> bool {
    let known = pictures_known(m.rom) && !is_dark(m.vdp) && play_layout(m);
    known && shows_grid(m, m.ram.u16(CAMERA_X), m.ram.u16(CAMERA_Y))
}

/// Key of the map in the game's own art: the mission's bounds and a hash (FNV-1a) of its squares' ground and shroud
/// pictures. The map's first cell is the grid's cell (left, top) x 4.
pub fn area_key(ram: &[u8]) -> Option<String> {
    let b = mission_bounds(ram)?;
    let squares = (b.top..b.top + b.height).flat_map(|y| (b.left..b.left + b.width).map(move |x| square_at(x, y)));
    let sum = fnv(squares.flat_map(|at| (ram.u16(at) as u16).to_be_bytes()));
    Some(format!("{}{sum:x}", place_key(b)))
}

fn place_key(b: Bounds) -> String {
    format!("dune:{},{},{}x{}:", b.left, b.top, b.width, b.height)
}

pub struct DuneUnitsView {
    pub key: String,
    pub picture: UnitsPicture,
}

/// Writes the pictures as base64, to compare them as text.
impl say::Say for DuneUnitsView {
    fn say(&self, at: &str, out: &mut String) {
        let p = &self.picture;
        let mut bytes: Vec<u8> = UNITS_MAGIC.iter().map(|&b| b as u8).collect();
        let mut put = |v: i32| bytes.extend((v as u16).to_be_bytes());
        put(p.images.len() as i32);
        put(p.places.len() as i32);
        p.cram.iter().for_each(|&c| put(c as i32));
        for i in &p.images {
            bytes.extend([i.width as u8, i.height as u8]);
            bytes.extend(&i.pixels);
        }
        for &(x, y, image) in &p.places {
            [x, y, image as i32].into_iter().for_each(|v| bytes.extend((v as u16).to_be_bytes()));
        }
        const DIGITS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let text = |part: &[u8]| {
            let three = [0, 1, 2].map(|n| *part.get(n).unwrap_or(&0) as usize);
            let bits = three[0] << 16 | three[1] << 8 | three[2];
            [0, 1, 2, 3].map(|n| if n <= part.len() { DIGITS[bits >> (18 - 6 * n) & 63] as char } else { '=' })
        };
        let b64: String = bytes.chunks(3).flat_map(text).collect();
        let all: [(&str, &dyn say::Say); 4] = [("key", &self.key), ("b64", &b64), ("drawn", &p.places.len()), ("missing", &p.missing)];
        say::named(all.into_iter().map(|(name, v)| (name.to_string(), v)).collect(), at, out);
    }
}

/// World pixels.
#[derive(Default)]
pub struct Origin {
    pub x: i32,
    pub y: i32,
}
say::fields!(Origin { x, y });

pub struct DuneFacts {
    pub figures: Rc<Figures>,
    /// The campaign's number, 0 on mission 1.
    pub campaign: i32,
    /// What each structure adds to the yard's list once it stands, by structure type.
    pub opens: Vec<Vec<String>>,
}

impl say::Say for DuneFacts {
    fn say(&self, at: &str, out: &mut String) {
        let f = &self.figures;
        let all: [(&str, &dyn say::Say); 4] =
            [("units", &f.units), ("buildings", &f.buildings), ("campaign", &self.campaign), ("opens", &self.opens)];
        say::named(all.into_iter().map(|(name, v)| (name.to_string(), v)).collect(), at, out);
    }
}

pub struct DuneBuildView {
    /// False on a cartridge whose tables are not known: no buttons.
    pub known: bool,
    pub menu: BuildMenuView,
    /// With no menu open: the player's buildings that can build, a construction yard with its options.
    pub factories: Vec<PlayerBuilding>,
}
say::fields!(DuneBuildView { known, menu, factories });

pub struct DuneViews {
    pub map: DuneMapView,
    /// Prefix of the keys of this battlefield's pictures; empty with no mission.
    pub place: String,
    /// The console's picture, in pixels from the mission's top left; None with no mission.
    pub screen: Option<Rect>,
    /// The last unit pictures made for this battlefield; None before the first.
    pub units: Option<Rc<DuneUnitsView>>,
    /// The world pixel of the mission's top left.
    pub origin: Origin,
    /// True while the battlefield is in play: a tap on the map may move the view then.
    pub playing: bool,
    /// The game's radar is on (an Outpost built and enough power).
    pub radar: bool,
    pub build: DuneBuildView,
    /// The Status page: credits, power, units and buildings by house, and the quota.
    pub status: DuneStatusView,
    /// What the units and buildings do; None on another cartridge or off the battlefield.
    pub facts: Option<DuneFacts>,
    /// The Goal page: what the mission asks for, how far it is and what the enemy has.
    pub goal: GoalView,
    /// What needs the player now, the most urgent first; the places in the mission's pixels.
    pub warnings: Vec<Warning>,
}

impl say::Say for DuneViews {
    fn say(&self, at: &str, out: &mut String) {
        let units = self.units.as_deref();
        let all: [(&str, &dyn say::Say); 11] = [
            ("map", &self.map),
            ("screen", &self.screen),
            ("units", &units),
            ("origin", &self.origin),
            ("playing", &self.playing),
            ("radar", &self.radar),
            ("build", &self.build),
            ("status", &self.status),
            ("facts", &self.facts),
            ("goal", &self.goal),
            ("warnings", &self.warnings),
        ];
        say::named(all.into_iter().map(|(name, v)| (name.to_string(), v)).collect(), at, out);
    }
}

/// Read from the cartridge once.
struct Known {
    catalogue: Option<(Catalogue, Rc<Figures>)>,
    copied: HashMap<i32, HashSet<i32>>,
}

impl Known {
    fn read(rom: &[u8]) -> Known {
        let catalogue = read_catalogue(rom).filter(|_| pictures_known(rom));
        let figures = |c| {
            let figures = Rc::new(read_figures(rom, &c));
            (c, figures)
        };
        Known { catalogue: catalogue.map(figures), copied: copied_sources(rom) }
    }
}

#[derive(Default)]
pub struct Reader {
    known: OnceCell<Known>,
    /// Frames since the units' pictures were made; None: make them at the next frame of play.
    age: Option<i32>,
    made: i32,
    units: Option<Rc<DuneUnitsView>>,
    /// As of the last frame it was asked for.
    playing: bool,
    /// Frames since the last read.
    unread: u32,
    last: u64,
    origin: (i32, i32),
    warnings: WarningWatch,
}

impl View for Reader {
    type Seen = DuneViews;

    fn after_frame(&mut self, m: &Machine) {
        self.age = self.age.map(|age| age + 1);
        self.unread += 1;
        let due = self.age.is_none_or(|age| age >= UNITS_EVERY);
        // The question is costly, and a read comes only every fourth frame.
        if due || self.unread % 4 == 0 {
            self.playing = battlefield_in_play(m);
        }
        if !due || !self.playing {
            return;
        }
        self.age = Some(0);
        if let Some(b) = mission_bounds(m.ram) {
            let copied = &self.known.get_or_init(|| Known::read(m.rom)).copied;
            let picture = units_picture(m, (b.left * SQUARE_PIXELS, b.top * SQUARE_PIXELS), copied);
            self.made += 1;
            self.units = Some(Rc::new(DuneUnitsView { key: format!("{}{}", place_key(b), self.made), picture }));
        }
    }

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> DuneViews {
        if !(self.last..=self.last + UNITS_EVERY as u64).contains(&frame) {
            // The frame number jumped: a saved state was loaded, or the game was rewound.
            self.age = None;
            self.warnings = WarningWatch::default();
        }
        self.last = frame;
        self.unread = 0;
        let known = self.known.get_or_init(|| Known::read(rom)).catalogue.as_ref();
        let catalogue = known.map(|k| &k.0);
        let bounds = mission_bounds(ram);
        let menu = read_build_menu(ram, catalogue);
        let mut view = DuneViews {
            map: read_map(ram),
            place: bounds.map(place_key).unwrap_or_default(),
            screen: None,
            units: None,
            origin: Origin::default(),
            playing: self.playing && bounds.is_some(),
            radar: radar_on(ram),
            build: DuneBuildView { known: catalogue.is_some(), menu, factories: Vec::new() },
            status: DuneStatusView::default(),
            facts: None,
            goal: GoalView::default(),
            warnings: Vec::new(),
        };
        if let Some(b) = bounds {
            self.origin = (b.left * SQUARE_PIXELS, b.top * SQUARE_PIXELS);
            let at = |camera: i32, origin: i32| (ram.u16(camera) - origin) as f64;
            let (x, y) = (at(CAMERA_X, self.origin.0), at(CAMERA_Y, self.origin.1));
            view.screen = Some(Rect { x, y, width: 320.0, height: 224.0 });
            view.units = self.units.clone().filter(|u| u.key.starts_with(&view.place));
            view.status = read_status(ram);
            if let Some((catalogue, figures)) = known {
                if !view.build.menu.open {
                    view.build.factories = player_factories(ram, rom, catalogue);
                }
                view.goal = read_goal(ram, catalogue);
                view.warnings = self.warnings.update(ram, catalogue, b);
                let opens = yard_opens(ram, rom, catalogue);
                view.facts = Some(DuneFacts { figures: figures.clone(), campaign: ram.u16(CAMPAIGN), opens });
            }
        }
        view.origin = Origin { x: self.origin.0, y: self.origin.1 };
        view
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(bytes: &mut [u8], at: i32, value: &[u8]) {
        bytes[at as usize..][..value.len()].copy_from_slice(value);
    }

    /// A cartridge on which everything has the same record, at $200, and the name "Yard".
    fn cartridge() -> Vec<u8> {
        let mut rom = vec![0; 0x70000];
        put(&mut rom, 0x202, &[0, 0, 3, 0]);
        put(&mut rom, 0x300, b"Yard");
        for (table, count) in [(STRUCTURE_TABLE, STRUCTURE_TYPES), (UNIT_TABLE, UNIT_TYPES)] {
            (0..count).for_each(|n| put(&mut rom, table + n * 4, &[0, 0, 2, 0]));
        }
        rom
    }

    /// Whether the building is said to be under attack when it stands at 200 of 400 at `then`, after 400 at frame 103.
    fn attacked(rom: &[u8], then: u64) -> bool {
        let catalogue = read_catalogue(rom).unwrap();
        let figures = Rc::new(read_figures(rom, &catalogue));
        let known = Known { catalogue: Some((catalogue, figures)), copied: HashMap::new() };
        let mut reader = Reader { known: OnceCell::from(known), ..Reader::default() };
        let mut ram = vec![0; 0x10000];
        for (x, y) in [(16, 16), (47, 47)] {
            put(&mut ram, square_at(x, y), &[0, 0x7f]);
        }
        put(&mut ram, BUILDINGS + 2, &[YARD as u8, 0, 1, 0]);
        put(&mut ram, BUILDINGS + 0x5e, &400u16.to_be_bytes());
        let mut warned = |frame, life: u16| {
            put(&mut ram, BUILDINGS + 0x12, &life.to_be_bytes());
            reader.read(rom, &ram, frame).warnings.iter().any(|w| w.text == "Yard under attack")
        };
        warned(103, 400);
        warned(then, 200)
    }

    #[test]
    fn strength_lost_between_two_moments_loaded_is_no_attack() {
        let rom = cartridge();
        assert!(attacked(&rom, 107));
        assert!(!attacked(&rom, 5003));
    }
}
