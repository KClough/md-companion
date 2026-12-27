// SPDX-License-Identifier: GPL-3.0-only
//! The map of a floor: the rooms David has been in, joined where the game says they are.
//!
//! The cartridge keeps a 16 by 16 grid for each floor, from which the game draws its own menu map ($022070 in the US
//! release). A cell holds a room's number (6 bits, `NOWHERE` for none), bit 7 for a way through its side towards x - 1 and
//! bit 6 for one towards y - 1. Every one of those marks has a pair of doors behind it in the game's table of doors;
//! secret doors, stairs and doors between places drawn apart have none, on the game's map or here. The rooms visited are
//! bits in work RAM, from floor B1 down; the castle and the town are always shown. The map's stairs and teleporters are a
//! short list for each floor ($0222AA), each shown once its room is seen, some only from a point in the story on.

use crate::status::STORY;
use mdpages::say::{self, Say};
use shared::Bytes;

/// In the cartridge: the address of the floors' grids, a word for each, counted from itself.
const GRIDS_AT: i32 = 0x2803e;
/// In work RAM: rooms visited, eight bytes for each floor.
const VISITED: i32 = 0xf180;
pub const SIZE: i32 = 16;
const FLOORS: i32 = 7;
const NOWHERE: i32 = 0x3f;
/// How the routine that draws the marks begins, and how far behind that its list is.
const MARKS_CODE: [u8; 9] = [0x49, 0xfb, 0x00, 0x6e, 0xd8, 0xd4, 0x18, 0x1c, 0x67];
const MARKS_AFTER: usize = 0x70;

/// Marks and things: the names say what they are.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Up,
    Down,
    Teleporter,
    Chest,
    Opened,
    Key,
    Switch,
    Lock,
    Save,
    Fountain,
}

impl Say for Kind {
    fn say(&self, at: &str, out: &mut String) {
        format!("{self:?}").to_lowercase().say(at, out);
    }
}

/// Places are in cells.
#[derive(Clone, Debug, PartialEq)]
pub struct Spot {
    pub kind: Kind,
    pub x: f64,
    pub y: f64,
}
say::fields!(Spot { kind, x, y });

#[derive(Clone, Debug, PartialEq)]
pub struct Here {
    /// As in `FloorMapView::cells`.
    pub room: i32,
    pub x: f64,
    pub y: f64,
}
say::fields!(Here { room, x, y });

#[derive(Clone, Debug, PartialEq)]
pub struct FloorMapView {
    pub floor: i32,
    /// Row by row: the room's number plus one, 0 where there is nothing seen.
    pub cells: Vec<i32>,
    /// Ways through, for each cell: 1 towards x - 1, 2 towards y - 1. Only on the side of a seen room.
    pub ways: Vec<i32>,
    pub marks: Vec<Spot>,
    /// None in a room that the game's map leaves out.
    pub here: Option<Here>,
    /// What stands in the rooms seen, once asked for.
    pub things: Option<Vec<Spot>>,
    /// The way to the goal from door to door, once asked for.
    pub path: Option<Vec<[f64; 2]>>,
}
say::fields!(FloorMapView { floor, cells, ways, marks, here, things, path });

struct Floor {
    cells: Vec<u8>,
    /// Each with the point of the story it is shown from.
    marks: Vec<(Spot, i32)>,
}

pub struct Floors(Vec<Floor>);

pub fn visited(ram: &[u8], room: i32) -> bool {
    room < 0x100 || ram.u8(VISITED + (room >> 8) * 8 + ((room & 0x3f) >> 3)) & 1 << (room & 7) != 0
}

impl Floors {
    /// None for a cartridge that does not keep them here.
    pub fn read(rom: &[u8]) -> Option<Floors> {
        let code: Vec<usize> = (0x21000..0x23000).step_by(2).filter(|&at| rom.get(at..at + 9) == Some(&MARKS_CODE)).collect();
        let &[code] = &code[..] else { return None };
        let list = (code + MARKS_AFTER) as i32;
        let table = rom.address(GRIDS_AT);
        if rom.len() < 0x200000 || !(0x200..=rom.len() as i32 - 0x1000).contains(&table) {
            return None;
        }
        let floor = |f: i32| {
            let at = usize::try_from(table + f * 2 + rom.s16(table + f * 2)).ok()?;
            let mut p = list + f * 2 + rom.s16(list + f * 2);
            let mut marks = Vec::new();
            for _ in 0..32 {
                if rom.u8(p) == 0 {
                    break;
                }
                let mut from = 0;
                if rom.u8(p) & 0x80 != 0 {
                    from = rom.u8(p + 1);
                    p += 2;
                }
                let kind = match rom.u8(p) {
                    0x74 => Some(Kind::Up),
                    0x75 => Some(Kind::Down),
                    0x76 => Some(Kind::Teleporter),
                    _ => None,
                };
                let half = |at: i32| f64::from(rom.u8(at)) / 2.0;
                marks.extend(kind.map(|kind| (Spot { kind, x: half(p + 1), y: half(p + 2) }, from)));
                p += 3;
            }
            Some(Floor { cells: rom.get(at..at + 256)?.to_vec(), marks })
        };
        Some(Floors((0..FLOORS).map(floor).collect::<Option<_>>()?))
    }

    /// A place in a room as a place on its floor's map; the middle of the room for one below 0. None when the map leaves
    /// the room out. A cell is 128 across in the room's own measure, whose floor starts at 64.
    pub fn place(&self, room: i32, [x, y]: [i32; 2]) -> Option<[f64; 2]> {
        let cells = &self.0.get(room as usize >> 8)?.cells;
        let own: Vec<[i32; 2]> =
            (0..).zip(cells).filter(|(_, c)| i32::from(**c) & NOWHERE == room & 0xff).map(|(i, _): (i32, _)| [i & 15, i >> 4]).collect();
        let along = |axis: usize, at: i32| {
            let own = own.iter().map(|cell| cell[axis]);
            if x >= 0 {
                return Some(f64::from(own.min()?) + f64::from(at - 64) / 128.0);
            }
            let count = own.len();
            (count > 0).then(|| f64::from(own.sum::<i32>()) / count as f64 + 0.5)
        };
        Some([along(0, x)?, along(1, y)?])
    }

    /// The map of the floor David is on.
    pub fn map(&self, ram: &[u8], room: i32, x: i32, y: i32) -> Option<FloorMapView> {
        let floor = self.0.get(room as usize >> 8)?;
        let seen = |r: i32| r != NOWHERE && visited(ram, room & 0xff00 | r);
        let at = |x: i32, y: i32| {
            if (0..SIZE).contains(&x) && (0..SIZE).contains(&y) { i32::from(floor.cells[(y * SIZE + x) as usize]) & NOWHERE } else { NOWHERE }
        };
        let (mut cells, mut ways) = (Vec::new(), Vec::new());
        for (i, c) in (0..).zip(&floor.cells) {
            let (cx, cy) = (i % SIZE, i / SIZE);
            let r = at(cx, cy);
            cells.push(if seen(r) { r + 1 } else { 0 });
            let way = |bit: u8, beyond: i32| c & bit != 0 && (seen(r) || seen(beyond));
            ways.push(i32::from(way(0x80, at(cx - 1, cy))) | i32::from(way(0x40, at(cx, cy - 1))) << 1);
        }
        let shown = |(m, from): &&(Spot, i32)| ram.u8(STORY) >= *from && seen(at(m.x as i32, m.y as i32));
        Some(FloorMapView {
            floor: room >> 8,
            cells,
            ways,
            marks: floor.marks.iter().filter(shown).map(|m| m.0.clone()).collect(),
            here: self.place(room, [x, y]).map(|[x, y]| Here { room: (room & 0xff) + 1, x, y }),
            things: None,
            path: None,
        })
    }
}
