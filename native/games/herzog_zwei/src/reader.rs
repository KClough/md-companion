// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show, read from work RAM and the cartridge.

use crate::figures::{computers_edge, figures, is_computer, Edge, Figures};
use crate::panels::{in_battle, read_battle, Battle, LAYOUT, MAP_NUMBER, SQUARES};
use crate::touch::{shop, ShopItem};
use mdpages::explored::base36;
use shared::{fnv, Bytes, View};
use std::rc::Rc;

pub struct HzViews {
    pub battle: Battle,
    /// What this battlefield's order menu sells.
    pub shop: Rc<Vec<ShopItem>>,
    /// Something a page asked for is under way, and how the last one went.
    pub busy: bool,
    pub note: String,
    /// What each unit can do, from the cartridge.
    pub figures: Rc<Vec<Figures>>,
    /// What the computer's shots gain now, and whether the other side is the computer.
    pub edge: Edge,
    pub computer: bool,
    /// The player asked to see what the other side can buy.
    pub purse: bool,
    /// On the Buy page a tap on an order explains it, and Buy buys; otherwise the tap buys.
    pub explain: bool,
}

struct Touch<'a>(&'a HzViews);

impl say::Say for Touch<'_> {
    fn say(&self, at: &str, out: &mut String) {
        let all: [(&str, &dyn say::Say); 3] = [("shop", &self.0.shop), ("busy", &self.0.busy), ("note", &self.0.note)];
        say::named(all.into_iter().map(|(name, v)| (name.into(), v)).collect(), at, out);
    }
}

impl say::Say for HzViews {
    fn say(&self, at: &str, out: &mut String) {
        let b = &self.battle;
        let touch = Touch(self);
        let all: [(&str, &dyn say::Say); 15] = [
            ("on", &b.on),
            ("demo", &b.demo),
            ("sides", &b.sides),
            ("carried", &b.carried),
            ("posts", &b.posts),
            ("units", &b.units),
            ("camera", &b.camera),
            ("menu", &b.menu),
            ("map", &b.map),
            ("touch", &touch),
            ("figures", &self.figures),
            ("edge", &self.edge),
            ("computer", &self.computer),
            ("purse", &self.purse),
            ("explain", &self.explain),
        ];
        say::named(all.into_iter().map(|(name, v)| (name.into(), v)).collect(), at, out);
    }
}

/// The battlefield's number and a sum of its layout: another map gives another key.
pub fn layout_key(ram: &[u8]) -> String {
    let layout = &ram[LAYOUT as usize..][..(SQUARES * SQUARES * 2) as usize];
    format!("hz:{}:{}", ram.u16(MAP_NUMBER), base36(fnv(layout.iter().copied()).into()))
}

#[derive(Default)]
pub struct Reader {
    figures: Option<Rc<Vec<Figures>>>,
    /// The battlefield's number, and what is sold there.
    shop: Option<(i32, Rc<Vec<ShopItem>>)>,
}

impl View for Reader {
    type Seen = HzViews;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> HzViews {
        let map = ram.u16(MAP_NUMBER);
        if in_battle(ram) && self.shop.as_ref().is_none_or(|s| s.0 != map) {
            self.shop = Some((map, Rc::new(shop(rom, map))));
        }
        HzViews {
            battle: read_battle(ram),
            shop: self.shop.as_ref().map_or_else(Rc::default, |s| s.1.clone()),
            busy: false,
            note: String::new(),
            figures: self.figures.get_or_insert_with(|| Rc::new(figures(rom))).clone(),
            edge: computers_edge(ram),
            computer: is_computer(ram),
            purse: false,
            explain: false,
        }
    }
}
