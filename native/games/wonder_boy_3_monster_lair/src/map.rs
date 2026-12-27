// SPDX-License-Identifier: GPL-3.0-only
//! The ground and the far view of a round, from the lists in the cartridge that the game draws its columns from. A round
//! has two parts: the run through the land, then the flight to the guardian. Each part has a list of blocks for either
//! layer; a block is 8 columns of 32 cells, packed. A list ends, or goes back to one of its own blocks for ever.

use shared::Bytes;
use std::collections::HashMap;

/// The part being played in its low 7 bits, the round, and the word that is negative in a flight.
pub const PART: i32 = 0x92a2;
pub const ROUND: i32 = 0x9090;
pub const FLIGHT: i32 = 0x92b8;
/// Per layer: the camera's place across and down.
pub const CAMERA_X: [i32; 2] = [0x85f6, 0x85fa];
pub const CAMERA_Y: [i32; 2] = [0x85ee, 0x85f2];

const ROWS: i32 = 32;
/// Two pointers to the lists of all parts, one a layer.
const LISTS: i32 = 0x2e000;
/// Where the ground steps up or down in a run: a list a round of column and rows to add, counted from the first column
/// drawn after the start.
const STEPS: i32 = 0x12e8c;
const FIRST: i32 = 56;
const END: u32 = 0xffff_ffff;
/// What stands here in a list is the end of the run: the way into the lair, two blocks before it, is drawn over the
/// ground when the player gets there.
const LAIR: u32 = 0xffff;
const LAIR_ROWS: i32 = 12;
/// The game's calls for the way in, a round: how far down it stands.
const LAIR_CODE: i32 = 0x12d12;

/// The code all this was read from: the lists and the drawer of columns; the two passes over the things, where one past
/// the edge is left out, and the way to the chip; the lists of enemies, and the weapon's time.
const CODE: [(i32, u32); 9] = [
    (0x128de, 0x41f90002),
    (0x12c22, 0x3c316000),
    (0x103ac, 0x082e0004),
    (0x106ee, 0x08000004),
    (0x10410, 0x6100048e),
    (0x1059e, 0x026e7fff),
    (0xd064, 0x21fc0002),
    (0x146ac, 0x3abc0258),
    (0x146d8, 0x49f8cd2c),
];

pub fn same_code(rom: &[u8]) -> bool {
    rom.len() >= 0x80000 && CODE.iter().all(|&(at, code)| rom.u32(at) == code)
}

/// Goes along a table of distances, as the game does everywhere.
pub fn hop(rom: &[u8], at: i32, n: i32) -> i32 {
    at + rom.s16(at + 2 * n)
}

struct List {
    blocks: Vec<u32>,
    /// The block a list goes back to, where it does not end.
    again: Option<i32>,
    /// Columns up to the end of the run; 0 for a list that goes round.
    length: i32,
}

struct Lair {
    from: i32,
    down: i32,
    blocks: [u32; 2],
}

#[derive(Default)]
pub struct Round {
    /// Columns of the run; 0 in a flight, which goes round.
    pub width: i32,
    /// Round, part and flight of what was read.
    key: Option<i32>,
    layers: Vec<List>,
    columns: HashMap<i32, [i32; ROWS as usize]>,
    /// The row each column of the ground begins on.
    rows: Vec<i32>,
    lair: Option<Lair>,
}

/// The 32 cells of a column of a block, unpacked: a word, or $FF and a count for a word that repeats.
fn column(rom: &[u8], at: i32) -> [i32; ROWS as usize] {
    let mut cells = [0; ROWS as usize];
    let mut from = at + rom.u16(at);
    let mut y = 0;
    while y < cells.len() && (from as usize) + 1 < rom.len() {
        let value = rom.u16(from);
        from += 2;
        if value >> 8 != 0xff {
            cells[y] = value;
            y += 1;
            continue;
        }
        let same = rom.u16(from);
        from += 2;
        let end = (y + (value & 0xff) as usize + 1).min(cells.len());
        cells[y..end].fill(same);
        y = end;
    }
    cells
}

impl Round {
    /// Reads the lists of the part being played. False where there is none. `showing`: the round is on the screen.
    pub fn read(&mut self, rom: &[u8], ram: &[u8], showing: bool) -> bool {
        let part = ram.u16(PART) & 0x7f;
        let round = ram.u16(ROUND);
        // While words like "continue" are loaded the round's number is 0 for a few pictures of a round.
        if round == 0 && showing && !self.layers.is_empty() && self.key.is_some_and(|k| part == (k >> 1) & 0x7f) {
            return true;
        }
        let flight = ram.u8(FLIGHT) & 0x80 != 0;
        let key = round << 8 | part << 1 | i32::from(flight);
        if self.key == Some(key) {
            return !self.layers.is_empty();
        }
        *self = Round { key: Some(key), ..Round::default() };
        // A run has an odd number, the flight after it the next.
        if !(1..=9).contains(&round) || part != round * 2 - i32::from(!flight) {
            return false;
        }
        let layers = vec![list(rom, 0, part), list(rom, 1, part)];
        if flight != (layers[0].length == 0) {
            return false;
        }
        self.width = layers[0].length;
        self.layers = layers;
        if self.width > 0 {
            self.read_run(rom, round);
        }
        true
    }

    fn read_run(&mut self, rom: &[u8], round: i32) {
        self.rows = vec![0; self.width as usize];
        let mut at = hop(rom, STEPS, round - 1) + 4;
        let mut row = 0;
        for c in FIRST..self.width {
            if rom.u16(at) == (c - FIRST - 1) & 0xffff {
                row += rom.s16(at + 2);
                at += 4;
            }
            self.rows[c as usize] = row & (ROWS - 1);
        }
        let code = hop(rom, LAIR_CODE, round - 1);
        let across = rom.u16(code + 6);
        let picture = rom.u32(LISTS + rom.u16(code + 18)) as i32;
        self.lair = Some(Lair {
            from: self.width - 16,
            down: (rom.u16(code + 2) + (across >> 6)) & (ROWS - 1),
            blocks: [rom.u32(picture), rom.u32(picture + 4)],
        });
    }

    fn cell(&mut self, rom: &[u8], block: u32, n: i32, row: i32) -> i32 {
        let at = block as i32 + n * 2;
        self.columns.entry(at).or_insert_with(|| column(rom, at))[row as usize]
    }

    /// What a layer's plane holds in column `x` of the part, row `y` of the plane.
    pub fn entry(&mut self, rom: &[u8], layer: usize, x: i32, y: i32) -> i32 {
        let Some(list) = self.layers.get(layer) else { return 0 };
        let whole = list.blocks.len() as i32 * 8;
        if whole == 0 {
            return 0;
        }
        if layer == 0 && self.width > 0 {
            if x < 0 || x >= self.width {
                return 0;
            }
            if let Some(lair) = &self.lair {
                let down = (y - lair.down) & (ROWS - 1);
                if x >= lair.from && down < LAIR_ROWS {
                    let block = lair.blocks[((x - lair.from) >> 3) as usize];
                    return self.cell(rom, block, x & 7, down);
                }
            }
            let block = list.blocks.get((x >> 3) as usize).copied().unwrap_or(0);
            let row = (y - self.rows[x as usize]) & (ROWS - 1);
            return self.cell(rom, block, x & 7, row);
        }
        let mut c = x;
        match list.again {
            Some(again) if c >= whole && again * 8 < whole => {
                let on = (c - whole) % (whole - again * 8);
                // The first column after the way back is always the list's own first.
                c = if on == 0 { 0 } else { again * 8 + on };
            }
            _ if c < 0 => c = c.rem_euclid(whole),
            _ => {}
        }
        let block = list.blocks[((c >> 3) as usize).min(list.blocks.len() - 1)];
        self.cell(rom, block, c & 7, y & (ROWS - 1))
    }
}

fn list(rom: &[u8], layer: i32, part: i32) -> List {
    let at = rom.u32(rom.u32(LISTS + layer * 4) as i32 + part * 4) as i32;
    let mut blocks = Vec::new();
    for n in 0..128 {
        let block = rom.u32(at + n * 4);
        if block == END || block == LAIR {
            return List { blocks, again: None, length: n * 8 };
        }
        if block == 0 {
            return List { blocks, again: Some(rom.u16(at + n * 4 + 4) >> 3), length: 0 };
        }
        blocks.push(block);
    }
    let length = blocks.len() as i32 * 8;
    List { blocks, again: None, length }
}
