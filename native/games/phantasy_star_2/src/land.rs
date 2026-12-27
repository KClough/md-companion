// SPDX-License-Identifier: GPL-3.0-only
//! The game's maps for the second screen, in its own tiles.
//!
//! On a dungeon's floor plane B's layout is the floor, scrolled by the words that are plane A's camera in a town; plane A
//! holds pipes and rails that are in no layout. So the picture of a floor is plane B's layout alone.

use crate::pages::read::floors::is_dungeon;
use crate::ram::on_map;
use crate::wideview::LAYOUT;
use shared::blockmap::{Layout, MapCopy, Walked};

pub const NAME: &str = "ps2";

#[derive(Default)]
pub struct Land;

impl Walked for Land {
    const LAYOUT: Layout = LAYOUT;
    const NAME: &'static str = NAME;

    fn in_play(ram: &[u8], _map: &MapCopy) -> bool {
        on_map(ram)
    }

    fn back_only(map: i32) -> bool {
        is_dungeon(map)
    }
}
