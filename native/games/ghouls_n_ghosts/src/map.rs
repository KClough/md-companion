// SPDX-License-Identifier: GPL-3.0-only
//! The plan of a stage. The game keeps the whole of it in work RAM: two layers of 32 by 8 pieces, a piece 256 pixels
//! each way, made of 16 by 16 blocks whose four cells are in the cartridge. Layer 0 is the scenery behind (plane A),
//! layer 1 the ground (plane B, always in front). The addresses are the same in both checked cartridges.

use crate::code::Code;
use shared::Bytes;

const PIECES: [i32; 2] = [0x0000, 0x0100];
const ACROSS: i32 = 32;
const DOWN: i32 = 8;
/// Where the blocks' cells are in the cartridge.
const BLOCKS: i32 = 0xf73c;
/// A plane shows the plan two cells higher than it is counted.
const LOWER: i32 = 2;
/// The camera of each layer, across and down.
pub const CAMERA: [[i32; 2]; 2] = [[0xb074, 0xb070], [0xf74a, 0xf746]];
/// The player's record, by a pointer: the stage and which half of it.
pub const PLAYER: i32 = 0xb2ce;
pub const STAGE: i32 = 0x2e;
pub const HALF: i32 = 0x2f;
/// The wind in the trees of the first stage: blowing, and which of 32 steps.
const WIND: i32 = 0xeee7;
const STEP: i32 = 0xf726;
/// Strips of a tree, two cells wide, and the rows of one.
const STRIPS: i32 = 30;
const STRIP_ROWS: i32 = 20;
/// The floor that rises in the third stage: standing in for the plan, and the height it has.
const FLOOR: i32 = 0xf73a;
const FLOOR_AT: i32 = 0xf738;
const FLOOR_ROWS: i32 = 6;
/// The wall right of the third stage's tower, in cells of the plan: it ends above the lowest piece, where the console's
/// picture never gets. Its stones repeat every 4 blocks, so the piece above has what is missing.
const WALL: std::ops::Range<i32> = 50..64;
const LOWEST: i32 = 7;

#[derive(Default)]
pub struct Plan {
    /// The ground's width in cells; 0 while there is no stage.
    pub width: i32,
    blocks: i32,
    /// The third stage's rising floor is drawn, from this row of the plane down.
    pub floor: Option<i32>,
    /// The trees lean.
    leaning: bool,
    /// This is the third stage.
    tower: bool,
}

impl Plan {
    pub fn read(&mut self, rom: &[u8], ram: &[u8]) {
        self.blocks = ram.address(BLOCKS) & 0xff_ffff;
        self.width = 0;
        if self.blocks < 0x200 || (self.blocks + 0x1000) as usize > rom.len() {
            return;
        }
        for i in 0..ACROSS * DOWN {
            if ram.u8(PIECES[1] + i) != 0 {
                self.width = self.width.max((i % ACROSS + 1) * 32);
            }
        }
    }

    /// What the game draws over the plan, by the state the last picture's lines were drawn with.
    pub fn read_moving(&mut self, ram: &[u8]) {
        let player = ram.u16(PLAYER + 2);
        let stage = ram.u8(player + STAGE);
        self.leaning = stage == 0 && ram.u8(WIND) != 0 && (ram.u16(STEP) - 1) & 31 >= 8;
        self.tower = stage == 2;
        let rising = self.tower && ram.u8(player + HALF) == 0 && ram.u16(FLOOR) != 0;
        self.floor = rising.then(|| ((ram.u16(FLOOR_AT) + 0xb0) & 0xf0) >> 3);
    }

    /// The ground's cell as the game has drawn it over the plan.
    fn moving(&self, rom: &[u8], code: &Code, x: i32, y: i32) -> Option<i32> {
        let row = y & 31;
        if let Some(floor) = self.floor {
            let down = (row - floor) & 31;
            return (down < FLOOR_ROWS).then(|| rom.u16(code.floor + down * 8 + (x & 3) * 2));
        }
        if !self.leaning {
            return None;
        }
        // The strips of the trees, by the column they begin at.
        let strip = (0..STRIPS).rev().map(|i| rom.u16(code.trees + i * 2)).find(|strip| (strip & 0xff0) >> 3 == x & !1)?;
        let number = strip & 15;
        let tall = strip & 0x8000 != 0;
        let mut from = code.leaning + number * STRIP_ROWS * 4 + row * 4;
        if tall && row < STRIP_ROWS - 2 {
            from += 8;
        } else if row >= STRIP_ROWS - if tall && number != 5 { 2 } else { 0 } {
            if number != 5 || row != STRIP_ROWS {
                return None;
            }
            from = code.root;
        }
        Some(rom.u16(from + (x & 1) * 2))
    }

    /// The chip's entry for a cell of a layer, in the plane's own height.
    pub fn entry(&self, rom: &[u8], ram: &[u8], code: &Code, layer: usize, x: i32, y: i32) -> i32 {
        if layer == 1 {
            if let Some(drawn) = self.moving(rom, code, x, y) {
                return drawn;
            }
        }
        let down = (y + LOWER) & (DOWN * 32 - 1);
        let across = x & (ACROSS * 32 - 1);
        let block = |high: i32| match ram.u8(PIECES[layer] + high * ACROSS + (across >> 5)) {
            0 => 0,
            piece => ram.u16(piece * 0x200 + (down >> 1 & 15) * 32 + (across >> 1 & 15) * 2) & 0x1ff,
        };
        let block = match block(down >> 5) {
            0 if self.tower && layer == 1 && down >> 5 == LOWEST && WALL.contains(&across) => block(LOWEST - 1),
            block => block,
        };
        let cell = rom.u16(self.blocks + block * 8 + (down & 1) * 4 + (across & 1) * 2);
        if layer == 0 {
            cell
        } else {
            (cell + 0x8000) & 0xffff
        }
    }
}
