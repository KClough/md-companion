// SPDX-License-Identifier: GPL-3.0-only
//! The act's figures and the land round the hero, and everything the pages read together.

use crate::act::{self, player, Emeralds, Field, Hero, Place, NAMED_ACT, RINGS};
use crate::level::{blocks, rings, ACT, GAME_MODE, LAYOUT, OBJECTS, ZONE};
use shared::{Bytes, View};

/// The land shown round the hero, in cells.
pub const WIDTH: i32 = 120;
pub const HEIGHT: i32 = 64;

/// As the title cards name them. The Sound Test calls both rows of zone $16 Lava Reef, but the second opens Hidden Palace.
const ZONES: [&str; 12] = [
    "Angel Island",
    "Hydrocity",
    "Marble Garden",
    "Carnival Night",
    "Flying Battery",
    "IceCap",
    "Launch Base",
    "Mushroom Hill",
    "Sandopolis",
    "Lava Reef",
    "Sky Sanctuary",
    "Death Egg",
];

pub struct Dot {
    pub x: f64,
    pub y: f64,
}
say::fields!(Dot { x, y });

pub struct ActView {
    pub place: String,
    pub lives: i32,
    pub rings: i32,
    pub time: String,
    /// "1" for a cell with ground in it.
    pub rows: Vec<String>,
    /// Rings, in cells from the corner of `rows`.
    pub dots: Vec<Dot>,
    pub hero: Dot,
}
say::fields!(ActView { place, lives, rings, time, rows, dots, hero });

fn act_view(rom: &[u8], ram: &[u8]) -> Option<ActView> {
    let (zone, act) = (ram.u8(ZONE), ram.u8(ZONE + 1));
    let has_layout = ram.u16(LAYOUT) != 0 && ram.u16(LAYOUT + 4) != 0;
    if ram.u8(GAME_MODE) != ACT || !has_layout || act > 1 || ram.u16(OBJECTS.first + 2) == 0 {
        return None;
    }
    let [x, y] = player(ram);
    let (left, top) = ((x >> 3) - WIDTH / 2, (y >> 3) - HEIGHT / 2);
    let row = |y: i32| {
        let block = blocks(ram, 0, y);
        // The upper bits of a block say what is solid. In Hydrocity even the open water has painted tiles.
        (left..left + WIDTH).map(|x| if block(x).unwrap_or(0) & 0xf000 != 0 { '1' } else { '0' }).collect()
    };
    let dot = |x: i32, y: i32| Dot { x: x as f64 / 8.0 - left as f64, y: y as f64 / 8.0 - top as f64 };
    let is_near = |d: &Dot| (0.0..WIDTH as f64).contains(&d.x) && (0.0..HEIGHT as f64).contains(&d.y);
    let name = ZONES.get(zone as usize).map_or_else(|| format!("Zone ${zone:X}"), |name| name.to_string());
    Some(ActView {
        place: match (zone, act) {
            (0x16, 1) => "Hidden Palace".into(),
            (0x16, _) => "Lava Reef · Act 2".into(),
            (10, _) => name,
            _ => format!("{name} · Act {}", act.min(ram.u8(NAMED_ACT)) + 1),
        },
        lives: ram.u8(0xfe12),
        rings: ram.u16(RINGS),
        time: format!("{}:{:02}", ram.u8(0xfe23), ram.u8(0xfe24)),
        rows: (top..top + HEIGHT).map(row).collect(),
        dots: rings(rom, ram).map(|ring| dot(ring.x, ring.y)).filter(is_near).collect(),
        hero: dot(x, y),
    })
}

pub struct Views {
    /// None outside an act.
    pub act: Option<ActView>,
    pub place: Option<Place>,
    pub field: Option<Field>,
    /// None outside an act.
    pub hero: Option<Hero>,
    pub gems: Emeralds,
    /// The page this moment asks for.
    pub wants: Option<&'static str>,
}
say::fields!(Views { act, place, field, hero, gems, wants });

#[derive(Default)]
pub struct Reader {
    /// Big rings and ways that break open are wanted too.
    pub secrets: bool,
}

impl View for Reader {
    type Seen = Views;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Views {
        let act = act_view(rom, ram);
        Views {
            place: act::place(rom, ram, self.secrets),
            field: act::field(ram),
            hero: act.is_some().then(|| act::hero(ram)),
            gems: act::emeralds(ram),
            wants: act::wants(ram),
            act,
        }
    }
}
