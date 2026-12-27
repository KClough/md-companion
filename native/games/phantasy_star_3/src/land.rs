// SPDX-License-Identifier: GPL-3.0-only
//! The game's maps for the second screen, in its own tiles.

use crate::ram::{free, in_battle};
use crate::wideview::LAYOUT;
use mdpages::artmap::brightness;
use mdpages::Console;
use shared::blockmap::{Layout, MapCopy, Walked};

pub const NAME: &str = "ps3";

#[derive(Default)]
pub struct Land;

impl Walked for Land {
    const LAYOUT: Layout = LAYOUT;
    const NAME: &'static str = NAME;

    /// A battle's background passes for a map.
    fn in_play(ram: &[u8], map: &MapCopy) -> bool {
        map.on_map && free(ram) && !in_battle(ram)
    }

    /// Colours of palette line 0 change all the time, on the field and in towns; the other lines hold still and still fade.
    fn colours(c: &Console) -> u32 {
        brightness(&c.vdp.cram[16..])
    }
}
