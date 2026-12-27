// SPDX-License-Identifier: GPL-3.0-only
//! What the game keeps in work RAM about the brother on his way: his place, his figures and what he carries. The figures'
//! meaning is the cartridge's own code's.

use crate::items::{ITEMS, STATUE};
use crate::memory::*;
use crate::world::{Place, World, INSIDE_Y};
use shared::{Bytes, View};
use std::rc::Rc;

/// Where his bag is pointed to, and each brother's own, 36 bytes from the last.
const BAG: i32 = 0xefc0;
const BAGS: [i32; 3] = [0xefc4, 0xefe8, 0xf00c];
const VITALITY: i32 = 0xa58e;
const WEAPON: i32 = 0xa588;
const DOING: i32 = 0xa58c;

fn bag_at(ram: &[u8]) -> Option<i32> {
    let at = (ram.u32(BAG) & 0xffff) as i32;
    BAGS.contains(&at).then_some(at)
}

pub fn in_play(ram: &[u8]) -> bool {
    (1..=3).contains(&ram.u16(BROTHER)) && bag_at(ram).is_some()
}

pub fn dead(ram: &[u8]) -> bool {
    ram.u8(DOING) == DEAD
}

#[derive(Clone, Copy, Default, PartialEq)]
pub struct Spot {
    pub x: i32,
    pub y: i32,
}
say::fields!(Spot { x, y });

#[derive(Clone, Default, PartialEq)]
pub struct Figures {
    pub brother: &'static str,
    pub vitality: i32,
    /// 15 and a quarter of the bravery.
    pub most: i32,
    pub bravery: i32,
    pub luck: i32,
    pub kindness: i32,
    pub wealth: i32,
    pub hunger: i32,
    pub tiredness: i32,
    /// The weapon in hand as a place in `ITEMS`, or -1.
    pub weapon: i32,
    pub arrows: i32,
    pub time: &'static str,
}
say::fields!(Figures { brother, vitality, most, bravery, luck, kindness, wealth, hunger, tiredness, weapon, arrows, time });

#[derive(Clone, Copy, Default, PartialEq)]
pub struct Carried {
    pub item: i32,
    pub count: i32,
    /// The Items menu would use it now: for a weapon only the one that menu draws next.
    pub usable: bool,
}
say::fields!(Carried { item, count, usable });

fn figures(ram: &[u8], bag: i32) -> Figures {
    let bravery = ram.s16(BRAVERY).max(0);
    let held = ram.u8(WEAPON);
    Figures {
        brother: BROTHERS.get(ram.u16(BROTHER) as usize).copied().unwrap_or(""),
        vitality: ram.s16(VITALITY).max(0),
        most: 15 + (bravery >> 2),
        bravery,
        luck: ram.s16(LUCK).max(0),
        kindness: ram.s16(KINDNESS).max(0),
        wealth: ram.s16(WEALTH).max(0),
        hunger: ram.u16(HUNGER),
        tiredness: ram.u16(TIREDNESS),
        weapon: if (1..=5).contains(&held) { held - 1 } else { -1 },
        arrows: ram.u8(bag + 8),
        time: TIMES[match ram.u16(CLOCK) / 1000 {
            0..8 => 0,
            8..12 => 1,
            12..18 => 2,
            _ => 3,
        }],
    }
}

pub fn carried(ram: &[u8]) -> Vec<Carried> {
    let Some(at) = bag_at(ram) else { return Vec::new() };
    let next = ram.u16(NEXT_WEAPON);
    let held = ITEMS.iter().zip(0..).filter_map(|(thing, item)| {
        let count = ram.u8(at + item);
        let usable = match thing.r#use {
            Some(0) => item == next && ram.u8(WEAPON) != item + 1,
            used => used.is_some(),
        };
        (count != 0).then_some(Carried { item, count, usable })
    });
    held.collect()
}

#[derive(Clone, Default)]
pub struct Seen {
    pub on: bool,
    pub dead: bool,
    pub hero: Spot,
    /// The game's picture: its top left corner.
    pub view: Spot,
    /// Where he last stood outside, and where the fairy brings him back to.
    pub outside: Option<Spot>,
    pub wake: Option<Spot>,
    /// The name of where he is.
    pub r#where: String,
    /// The hidden city can be entered, and so shows.
    pub city: bool,
    /// The places reached, and where each was reached.
    pub found: Vec<Found>,
    pub figures: Option<Figures>,
    pub bag: Vec<Carried>,
}
say::fields!(Seen { on, hero, view, outside, wake, r#where, city, found, figures, bag });

#[derive(Clone, Copy, Default)]
pub struct Found {
    pub id: i32,
    pub x: i32,
    pub y: i32,
}
say::fields!(Found { id, x, y });

/// Reads the game. What has been explored is the pages' to keep: `found` and `outside` under a roof are filled in there.
#[derive(Default)]
pub struct Reader {
    pub world: Option<Rc<World>>,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        if !in_play(ram) || !crate::known(rom) {
            return Seen::default();
        }
        let world = self.world.get_or_insert_with(|| Rc::new(World::new(rom))).clone();
        let spot = |x: i32, y: i32| Spot { x: ram.u16(x), y: ram.u16(y) };
        let (hero, view) = (spot(HERO_X, HERO_Y), spot(VIEW_X, VIEW_Y));
        let inside = hero.y >= INSIDE_Y;
        let place: Option<Place> = world.place(hero.x, hero.y);
        let bag = carried(ram);
        let wake = spot(WAKE_X, WAKE_Y);
        Seen {
            on: true,
            dead: dead(ram),
            hero,
            view,
            outside: (!inside).then_some(hero),
            wake: (wake.x != 0 || wake.y != 0).then_some(wake),
            r#where: match place {
                _ if inside => world.inside_name(hero.x, hero.y).to_string(),
                Some(place) => place.name,
                None => "Open country".to_string(),
            },
            city: bag.iter().any(|b| b.item == STATUE && b.count >= 5),
            found: Vec::new(),
            figures: bag_at(ram).map(|at| figures(ram, at)),
            bag,
        }
    }
}
