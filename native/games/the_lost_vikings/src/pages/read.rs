// SPDX-License-Identifier: GPL-3.0-only
//! The party, what each carries, and what is placed in the level.

use mdengine::vdp::Vdp;
use mdpages::console::colour;
use mdpages::ui::Colour;
use shared::hash_bytes;
use shared::Bytes;

/// Twice the number of the Viking being played.
pub const ACTIVE: i32 = 0x839e;
/// A word for each Viking: two to a heart.
pub const HEALTH: i32 = 0x908e;
const X: i32 = 0x8e86;
const Y: i32 = 0x8eae;
/// Four item words for each Viking.
const ITEMS: i32 = 0x83ce;
/// The level as the cartridge describes it, copied to memory: its size in blocks at +46, its placements from +74.
const LEVEL: i32 = 0x9a9e;
/// Where the window holds the picture of the first bag's first item, in video memory.
const ICONS: usize = 0xd114;

pub const NAMES: [&str; 3] = ["Erik", "Baleog", "Olaf"];
/// An item's picture is this wide and tall.
pub const ICON: usize = 16;
/// Its name, which changes with what it shows, and its dots.
pub type Icon = (String, Box<[Colour]>);

#[derive(PartialEq)]
pub struct Viking {
    pub name: &'static str,
    pub x: i32,
    pub y: i32,
    pub active: bool,
    pub health: i32,
    pub items: [i32; 4],
}
say::fields!(Viking { name, x, y, active, health, items });

#[derive(PartialEq)]
pub struct Marker {
    pub kind: &'static str,
    /// Of a key or a lock: red, blue or yellow.
    pub colour: Option<i32>,
    pub x: i32,
    pub y: i32,
}
say::fields!(Marker { kind, colour, x, y });

#[derive(PartialEq)]
pub struct Seen {
    pub party: [Viking; 3],
    pub markers: Vec<Marker>,
}
say::fields!(Seen { party, markers });

pub fn bags(ram: &[u8]) -> [u8; 24] {
    std::array::from_fn(|i| ram.u8(ITEMS + i as i32) as u8)
}

fn party(ram: &[u8]) -> [Viking; 3] {
    std::array::from_fn(|i| {
        let n = i as i32;
        Viking {
            name: NAMES[i],
            x: ram.u16(X + 2 * n),
            y: ram.u16(Y + 2 * n),
            active: ram.u16(ACTIVE) == 2 * n,
            health: ram.u16(HEALTH + 2 * n),
            items: std::array::from_fn(|j| ram.u16(ITEMS + 8 * n + 2 * j as i32)),
        }
    })
}

/// The level's placements, those with no actor yet included.
fn markers(ram: &[u8]) -> Vec<Marker> {
    let (width, height) = (ram.u16(LEVEL + 46) * 16, ram.u16(LEVEL + 48) * 16);
    let records = (LEVEL + 74..ram.len() as i32 - 13).step_by(14);
    records
        .take_while(|&at| ram.u16(at) != 0xffff)
        .filter_map(|at| {
            let (x, y, kind, item) = (ram.u16(at), ram.u16(at + 2), ram.u16(at + 8), ram.u16(at + 12));
            let (kind, colour) = match kind {
                0x40 | 0x43 => ("Exit", None),
                0x1d if (6..=8).contains(&item) => ("Key", Some(item - 6)),
                0x1a..=0x1c => ("Lock", Some(kind - 0x1a)),
                0x13 | 0x16 | 0x17 => ("Switch", None),
                _ => return None,
            };
            (x < width && y < height).then_some(Marker { kind, colour, x, y })
        })
        .collect()
}

pub fn read(ram: &[u8]) -> Seen {
    Seen { party: party(ram), markers: markers(ram) }
}

/// The pictures of what is carried, four for each Viking, from the window that shows the bags.
pub fn icons(vdp: &Vdp, ram: &[u8]) -> [Option<Icon>; 12] {
    std::array::from_fn(|slot| {
        let (i, j) = (slot / 4, slot % 4);
        if ram.u16(ITEMS + 2 * slot as i32) == 0 {
            return None;
        }
        let origin = ICONS + i * 18 + (j & 1) * 4 + (j >> 1) * 256;
        let dots: Box<[Colour]> = (0..ICON * ICON)
            .map(|dot| {
                let (x, y) = (dot % ICON, dot / ICON);
                // A cell of the plane, then the dot of its tile.
                let entry = vdp.vram[..].u16((origin + x / 8 * 2 + y / 8 * 128) as i32);
                let x = if entry & 0x800 != 0 { 7 - x % 8 } else { x % 8 };
                let y = if entry & 0x1000 != 0 { 7 - y % 8 } else { y % 8 };
                let two = vdp.vram[((entry as usize & 0x7ff) * 32 + y * 4 + x / 2) & 0xffff];
                let index = i32::from(if x % 2 == 0 { two >> 4 } else { two & 15 });
                let index = if index == 0 { 0 } else { (entry >> 13 & 3) * 16 + index };
                colour(vdp.cram[index as usize])
            })
            .collect();
        let name = format!("vikings-{}", hash_bytes(dots.iter().flatten().copied()));
        Some((name, dots))
    })
}
