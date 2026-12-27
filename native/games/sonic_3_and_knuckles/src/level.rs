// SPDX-License-Identifier: GPL-3.0-only
//! Where Sonic 3 & Knuckles has its level, its objects and its rings, and what its widescreen does differently from the
//! other Sonic games.
//!
//! The layout begins with four words: chunks in a row of the foreground and of the background, and the rows of each. Then
//! come 32 pairs of addresses, a row of the foreground and one of the background, a byte for each chunk of 128 x 128
//! pixels. Chunks and blocks are those of Sonic the Hedgehog 2.

use shared::chunked::objects::{is_far, is_loaded, Objects, Pieces};
use shared::chunked::{blank, is_set_for_an_act, listed, near, Land, Level, SCREEN_HEIGHT, SCREEN_WIDTH};
use shared::Bytes;
use widescreen::{plane_row, Machine, Margins, Place, Round, Sprite};

pub const GAME_MODE: i32 = 0xf600;
pub const ACT: i32 = 0x0c;
/// The zone and the act, a byte each.
pub const ZONE: i32 = 0xfe10;
pub const LAYOUT: i32 = 0x8000;
pub const BLOCKS: i32 = 0x9000;
/// The least x of the camera, its least y, which is negative in an act that goes round from its foot to its top, and the mask
/// its y is kept to.
const LEAST_X: i32 = 0xee14;
const LEAST_Y: i32 = 0xee18;
const ROUND_Y: i32 = 0xeeaa;
/// Angel Island 1 opens with a flight over land of its own. At this x of the camera the game puts in the jungle's colours and
/// lets it go back no more ($1C488). The flight's land left of it would show in colours that are not its own.
pub const JUNGLE: i32 = 0x1308;
/// In cells: where the flight's land and the jungle begin, how far apart the rock wall at the jungle's edge is the same again,
/// and the rows of the flight's land, above and below which the game has nothing.
const FLIGHT: i32 = 18 * 16;
const JUNGLE_WALL: i32 = 38 * 16;
const WALL: i32 = 4 * 16;
const FLIGHT_ROWS: [i32; 2] = [7 * 16, 9 * 16];

pub const OBJECTS: Objects = Objects {
    first: 0xb000,
    count: 110,
    size: 0x4a,
    // A copy of the camera, made for the sprites.
    camera: CAMERA_COPY,
    pieces: Pieces::Six,
    render: 0x04,
    art: 0x0a,
    mappings: 0x0c,
    x: 0x10,
    y: 0x14,
    frame: 0x22,
    priority: |ram, record| ram.u16(record + 8),
    single: true,
    // A record begins with the address of the object's code.
    shown: |ram, record| ram.u32(record) != 0,
};
const CAMERA_COPY: [i32; 2] = [0xee80, 0xee84];

pub fn is_jungle(ram: &[u8]) -> bool {
    ram.u16(ZONE) != 0 || ram.u16(LEAST_X) >= JUNGLE
}

/// How many chunks a row of the background repeats over: those from the left up to the first empty one. Behind the sky of
/// Angel Island 1 follows, after empty chunks, another scene.
fn background_width(ram: &[u8], from: i32, columns: i32) -> i32 {
    let is_filled = |x: &i32| ram.u8(from + x & 0xffff) != 0;
    match (0..columns).take_while(is_filled).count() as i32 {
        0 => (0..columns).rev().find(is_filled).map_or(0, |x| x + 1),
        n => n,
    }
}

/// The word of the block at each column of cells, for row `y`; none where the layout has nothing.
pub fn blocks(ram: &[u8], layer: usize, y: i32) -> impl Fn(i32) -> Option<i32> + '_ {
    let round = if layer == 0 && ram.u16(LEAST_Y) & 0x8000 != 0 { (ram.u16(ROUND_Y) + 1) >> 3 } else { 0 };
    let y = if round != 0 { y.rem_euclid(round) } else { y };
    let (row, at) = (y >> 4, layer as i32 * 2);
    let has_row = (0..32).contains(&row) && row < ram.u16(LAYOUT + 4 + at);
    let columns = if has_row { ram.u16(LAYOUT + at) } else { 0 };
    let from = ram.u16(LAYOUT + 8 + row * 4 + at);
    let width = if layer == 1 { background_width(ram, from, columns) } else { 0 };
    move |x| {
        let own = x >> 4;
        let is_there = (0..columns).contains(&own) && (layer == 0 || ram.u8(from + own & 0xffff) != 0);
        if !is_there && width == 0 {
            return None;
        }
        let column = if is_there { own } else { own.rem_euclid(width) };
        let chunk = ram.u8(from + column & 0xffff);
        Some(ram.u16(chunk * 0x80 + (y >> 1 & 7) * 0x10 + (x >> 1 & 7) * 2))
    }
}

#[derive(Default)]
pub struct Zones {
    /// The entry the topmost and the lowest row of the background on the screen are made of from end to end, or 0.
    plain: [i32; 2],
}

impl Level for Zones {
    const CAMERA: [i32; 2] = [0xee78, 0xee7c];
    const BACK_X: &'static [i32] = &[0xee8c];
    const BACK_Y: i32 = 0xee90;
    const BACK_FOLLOWS_CAMERA: bool = false;
    const STEADY_ROWS: bool = true;

    /// The game for two is interlaced.
    fn in_act(m: &Machine) -> bool {
        m.ram.u8(GAME_MODE) == ACT && m.vdp.reg[12] & 6 == 0 && is_set_for_an_act(m, false)
    }

    fn layout(ram: &[u8], layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let block = blocks(ram, layer, y);
        for (x, cell) in (x..).zip(row) {
            if let Some(block) = block(x) {
                let (mirrored, upside_down) = (block >> 10 & 1, block >> 11 & 1);
                let entry = BLOCKS + (block & 0x3ff) * 8 + ((y & 1) ^ upside_down) * 4 + ((x & 1) ^ mirrored) * 2;
                *cell = blank(ram.u16(entry) ^ (block & 0xc00) << 1);
            }
        }
    }

    fn background(ram: &[u8]) -> Option<[i32; 2]> {
        Some([0, ram.u16(LAYOUT + 6).min(32) * 16])
    }

    fn updated(&mut self, m: &Machine, land: &mut Land<Self>) {
        self.plain = [land.first, land.first + land.shifts.len() as i32 - 1].map(|y| {
            let mut row = [0; 64];
            plane_row(m.vdp, 1, 0, y, &mut row);
            if row.iter().all(|&cell| cell == row[0]) { row[0] } else { 0 }
        });
    }

    fn cells(&self, m: &Machine, land: &Land<Self>, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if layer == 0 {
            return foreground(m.ram, x, y, row);
        }
        let shown = land.shifts.len() as i32;
        let k = y - land.first;
        if (0..shown).contains(&k) {
            return land.cells(m, 1, x, y, row);
        }
        if k >= shown && !is_jungle(m.ram) {
            // Under the flight the sea goes on as it is just above.
            land.cells(m, 1, x, land.first + 2 * shown - 1 - k, row);
            return row.iter_mut().for_each(|cell| *cell ^= 0x1000);
        }
        // A row that the game never redraws, or one past the background's end, is not known. There the picture's own edge row
        // carries on, but only where it is one plain cell.
        if (0..land.size[1]).contains(&y) && land.shifts[land.nearest(y)].is_some() {
            land.cells(m, 1, x, y, row);
        } else {
            row.fill(self.plain[(k >= 0) as usize]);
        }
    }

    fn extras(&mut self, m: &Machine, round: &mut Round) {
        round.extras.clear();
        OBJECTS.place(m, &mut round.extras);
        round.extras.extend(rings(m.rom, m.ram).filter_map(|ring| ring.sprite).filter(|s| is_far(s) && is_loaded(m, s)));
    }

    /// The display's place in the sprite list changes as the word for the rings blinks.
    fn move_display(&self, m: &Machine, round: &mut Round) {
        let Margins { left, right, top, bottom } = round.margins;
        let (width, height) = (SCREEN_WIDTH + left + right, SCREEN_HEIGHT + top + bottom);
        // Its gaps from the edges grow with the picture.
        let grown = |gap: i32, own: i32, all: i32| (2 * gap * all + own).div_euclid(2 * own);
        let (across, down) = (grown(16, SCREEN_WIDTH, width), grown(8, SCREEN_HEIGHT, height));
        let mut n = 0;
        for _ in 0..10 {
            let (s, next) = listed(m, n);
            let tile = s.attr & 0x7ff;
            let is_upper = matches!(s.y, 8 | 24 | 40) && (16..=80).contains(&s.x) && (0x6ca..=0x6fa).contains(&tile);
            let is_lower = s.y == 200 && matches!((s.x, tile), (16, 0x7d4) | (32, 0x7d8));
            if s.attr & 0x8000 == 0 || !is_upper && !is_lower {
                break;
            }
            let y = if is_upper { s.y + down - 8 - top } else { s.y + height - down - 216 - top };
            round.sprites[n as usize] = Place::Moved(Sprite { x: s.x + across - left - 16, y, ..s });
            n = next;
            if n == 0 || n >= 80 {
                break;
            }
        }
    }
}

/// The land itself, but for Angel Island: left of act 1's jungle its rock wall carries on, and the flight's land goes on up
/// and down with its last four rows. Left of act 2, where the fire was, its own rock carries on, as the far plane there still
/// holds pieces of the flames.
fn foreground(ram: &[u8], x: i32, y: i32, row: &mut [i32]) {
    let zone = ram.u16(ZONE);
    let is_own = match zone {
        0 => x >= JUNGLE_WALL,
        1 => x >= 0,
        _ => true,
    };
    if is_own {
        return Zones::layout(ram, 0, x, y, row);
    }
    let in_jungle = is_jungle(ram);
    let [top, foot] = FLIGHT_ROWS;
    for (x, cell) in (x..).zip(row) {
        let (x, y) = match (zone, x) {
            (0, 0..JUNGLE_WALL) if in_jungle => (JUNGLE_WALL + (x - JUNGLE_WALL).rem_euclid(WALL), y),
            (0, FLIGHT..JUNGLE_WALL) if y < top => (x, top + (y & 3)),
            (0, FLIGHT..JUNGLE_WALL) if y >= foot => (x, foot - 4 + (y & 3)),
            (1, ..0) => (if y < 7 * 16 { 48 } else { 32 } + (x & 15), y),
            _ => (x, y),
        };
        Zones::layout(ram, 0, x, y, std::slice::from_mut(cell));
    }
}

/// The level's rings lie in the cartridge, an x and a y each, where the game has a window on them that moves with the camera
/// (two addresses), and the address of the first one's word in the list of what became of them.
const RING_WINDOW: i32 = 0xee42;
const RING_WINDOW_END: i32 = 0xee46;
const RING_WORD: i32 = 0xee4a;
/// A word for each ring: negative once it was taken, its low byte a frame of the sparkle. A high byte that is not 0 is that of
/// a ring drawn to the player, which is elsewhere.
const RING_WORDS: i32 = 0xe700;
/// The frame shown of all rings that turn, and eight frames of one piece of 8 bytes in the cartridge.
const RING_FRAME: i32 = 0xfeb3;
const RING_PIECES: i32 = 0xebee;
const MOST_RINGS: i32 = 512;

pub struct Ring {
    /// In the act.
    pub x: i32,
    pub y: i32,
    /// Counted from the picture's corner.
    pub sprite: Option<Sprite>,
}

/// Every ring of the act that was not taken (the ring pass at $EB86).
pub fn rings<'a>(rom: &'a [u8], ram: &'a [u8]) -> impl Iterator<Item = Ring> + 'a {
    let window = [RING_WINDOW, RING_WINDOW_END].map(|at| ram.address(at));
    // The list begins with a long word that is no ring.
    let before = (ram.u16(RING_WORD) - RING_WORDS) >> 1;
    let list = window[0] - before * 4;
    let is_known = (0..=MOST_RINGS).contains(&before) && list >= 0x200 && window[0] >= list && window[1] >= window[0] && list < rom.len() as i32;
    let count = if is_known { MOST_RINGS } else { 0 };
    let camera = CAMERA_COPY.map(|at| ram.s16(at));
    let mask = ram.u16(ROUND_Y);
    let places = (1..=count).map(move |n| (n, list + n * 4)).take_while(move |&(_, at)| at + 4 <= rom.len() as i32 && rom.s16(at) >= 0);
    places.filter_map(move |(n, at)| {
        let word = ram.u16(RING_WORDS + n * 2);
        if word & 0xff00 != 0 {
            return None;
        }
        let (x, y) = (rom.s16(at), rom.s16(at + 2));
        // Where the act goes round the nearer way counts.
        let away = y - camera[1];
        let away = if ram.s16(LEAST_Y) < 0 { near(away, 112, mask + 1) + 112 } else { away };
        let shown = away + 8 & mask;
        let is_drawn = (window[0]..window[1]).contains(&at) && shown < 0xf0;
        let frame = if word != 0 { word } else { ram.u8(RING_FRAME) };
        let piece = RING_PIECES + frame * 8;
        let sprite = (frame < 8).then(|| Sprite {
            x: x - camera[0] + rom.s16(piece + 6),
            y: if is_drawn { shown - 8 } else { away } + rom.s16(piece),
            size: rom.u8(piece + 3) & 15,
            attr: rom.u16(piece + 4),
            bank: false,
        });
        Some(Ring { x, y, sprite })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_act_that_goes_round_is_read_from_its_top_below_its_foot() {
        let mut ram = vec![0; 0x10000];
        // Two chunks across and down; the second row's address, its first chunk 1, and a block in the chunk's first row.
        ram[0x8000..0x8008].copy_from_slice(&[0, 2, 0, 2, 0, 2, 0, 2]);
        ram[0x8008..0x800a].copy_from_slice(&[0x82, 0]);
        (ram[0x8200], ram[0x81]) = (1, 7);
        (ram[ROUND_Y as usize], ram[ROUND_Y as usize + 1]) = (0, 0xff);
        assert_eq!(blocks(&ram, 0, 32)(0), None);
        ram[LEAST_Y as usize] = 0xff;
        assert_eq!([blocks(&ram, 0, 32)(0), blocks(&ram, 0, -32)(0), blocks(&ram, 0, 0)(-1)], [Some(7), Some(7), None]);
    }
}
