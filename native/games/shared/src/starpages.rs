// SPDX-License-Identifier: GPL-3.0-only
//! What the second screens of the Phantasy Star games share: the look of their pages, the marks on their maps, and, for II
//! and III, the map page and the party's cards.

pub mod cards;
pub mod look;
pub mod map;
pub mod marks;

/// What the game is doing, which decides the page shown.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Scene {
    Battle,
    Walking,
    Other,
}

impl say::Say for Scene {
    fn say(&self, at: &str, out: &mut String) {
        ["battle", "walking", "other"][*self as usize].say(at, out);
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Member {
    pub name: String,
    pub level: i32,
    pub hp: i32,
    pub hp_max: i32,
    pub tp: i32,
    pub tp_max: i32,
    pub poisoned: bool,
    pub down: bool,
    /// Others, in words; None when there is none.
    pub conditions: Option<Vec<&'static str>>,
}
say::fields!(Member { name, level, hp, hp_max, tp, tp_max, poisoned, down, conditions });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Enemy {
    pub name: String,
    pub hp: i32,
    pub hp_max: i32,
}
say::fields!(Enemy { name, hp, hp_max });

/// Where the party stands, in cells of an area.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Here {
    pub x: i32,
    pub y: i32,
    /// 0 down, 4 up, 8 right, 12 left.
    pub facing: i32,
}
say::fields!(Here { x, y, facing });

/// A map in cells of `cell_pixels` pixels.
#[derive(Clone, Debug, PartialEq)]
pub struct Area {
    pub on: bool,
    pub map: i32,
    pub width: i32,
    pub height: i32,
    /// A digit for each cell, row by row: 0 unseen, 1 open, 2 blocked, 3 a way in or out, 4 seen and no more known.
    pub cells: String,
    pub party: Option<Here>,
    pub field: bool,
    pub cell_pixels: i32,
    pub places: Vec<marks::Place>,
}
say::fields!(Area { on, map, width, height, cells, party, field, cell_pixels, places });

impl Area {
    pub fn off(map: i32, cell_pixels: i32) -> Area {
        Area { on: false, map, width: 0, height: 0, cells: String::new(), party: None, field: false, cell_pixels, places: Vec::new() }
    }
}

/// What is shown on the map in the game's own tiles.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Art {
    /// There is a picture of this map.
    pub on: bool,
    pub key: String,
    pub width: i32,
    pub height: i32,
    pub party: Option<marks::Stands>,
    pub screen: Option<marks::Screen>,
    pub chests: Vec<marks::Chest>,
    pub places: Vec<marks::Place>,
}
say::fields!(Art { on, key, width, height, party, screen, chests, places });
