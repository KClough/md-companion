// SPDX-License-Identifier: GPL-3.0-only
//! What stands on the park: plane A's buildings, trees and other scenery, the gate, and the sprites of the bus, the
//! visitors and the staff, from the cartridge's frame tables.

use crate::park::{cell, object, s8, Point, BUS, ENTRANCE, FEATURE, GATE, LAST_OBJECT, QUEUE_STEP, RIDE, SHOP, STAFF, VISITOR};
use shared::Bytes;
use std::collections::HashMap;
use widescreen::{Bank, Sprite};

/// $3652: the picture for a park object; a number below 0 has none.
fn picture(ram: &[u8], rom: &[u8], a: i32) -> i32 {
    let kind = ram.u16(a + 118);
    let of = |count: i32, table: i32| if kind < count { s8(rom, table + kind) } else { -1 };
    match ram.u8(a + 4) {
        RIDE => of(35, 0x4639),
        ENTRANCE => match (ram.u8(a + 12), ram.u8(a + 18)) {
            (4 | 6 | 28, _) => -1,
            (_, 2) => 11,
            (_, 3) => 48,
            _ => 47,
        },
        SHOP => of(17, 0x4628),
        GATE => match ram.u8(a + 12) {
            6 => 31,
            8 => 43 + ram.u8(a + 122),
            _ => -1,
        },
        FEATURE => of(41, 0x465c),
        _ => -1,
    }
}

/// $37BC, $2BB8: plane A is straight, and each successive row of squares starts one tile farther right. The art is
/// taken from the DMA source ($3FA2): the game reuses the tiles it loaded once they leave the console's picture.
#[derive(Default)]
pub struct Buildings {
    /// Plane A's name-table entries by cell, counted from the console's picture.
    cells: HashMap<(i32, i32), i32>,
}

impl Buildings {
    pub fn read(&self, x: i32, y: i32) -> i32 {
        self.cells.get(&(x, y)).copied().unwrap_or(0)
    }

    pub fn draw(&mut self, ram: &[u8], rom: &[u8], camera: Point, bank: &mut Bank) {
        self.cells.clear();
        // The painter's order: the squares row by row, and in each the chain of what stands there. A number below 0 is
        // scenery without a record of its own ($375C); from -31 on in the second colours.
        for y in (camera.y - 6).max(0)..(camera.y + 13).min(46) {
            for x in 0..48 {
                let mut i = ram.s16(cell(x, y));
                let at = [x - camera.x + 8, y - camera.y + 6];
                for _ in 0..LAST_OBJECT {
                    if i == 0 || i > LAST_OBJECT {
                        break;
                    }
                    if i < 0 {
                        if i >= -41 {
                            self.stamp(ram, rom, s8(rom, 0x4684 - i), at, i < -30, bank);
                        }
                        break;
                    }
                    let a = object(i);
                    self.stamp(ram, rom, picture(ram, rom, a), at, false, bank);
                    i = ram.s16(a + 2);
                }
            }
        }
    }

    fn stamp(&mut self, ram: &[u8], rom: &[u8], id: i32, [col, row]: [i32; 2], second: bool, bank: &mut Bank) {
        if !(0..77).contains(&id) {
            return;
        }
        let t = 0x72094 + 16 * id;
        let (width, height, bytes) = (rom.u8(t + 2), rom.u8(t + 3), rom.u16(t + 4));
        let frame = ram.u8(0xd716 + 8 * id) % rom.u8(t + 14).max(1);
        let from = rom.u32(t + 6) as usize + 0x110000 + (bytes * frame) as usize;
        let art = || rom.get(from..from + bytes as usize).map(<[u8]>::to_vec);
        let Some(base) = bank.place((id | frame << 8) as u32, art) else { return };
        let left = col * 3 + row - 16 + s8(rom, 0x4b5e + 2 * id) + 4 - ((width - 1) >> 1);
        let top = 2 * row + s8(rom, 0x4b5f + 2 * id) + 2 - height;
        let map = 0x726d4 + rom.u32(t + 10) as i32;
        for j in 0..height {
            for k in 0..width {
                let entry = rom.u16(map + 2 * (j * width + k));
                let tile = entry & 0x7ff;
                if tile == 0 {
                    continue;
                }
                let priority = if height - j >= height >> 1 { 0x8000 } else { 0 };
                let colours = if second { entry & 0x1800 | 0x2000 } else { entry & 0x7800 };
                self.cells.insert((left + k, top + j), 0x10000 | priority | colours | (tile + base));
            }
        }
    }
}

/// Whether a visitor in this state is drawn with the plain walking picture: the entries of $5608E that end at $5633E.
/// On a ride, at a toilet or inside a shop they are not drawn, or drawn another way.
fn walking(state: i32) -> bool {
    matches!(state, 2 | 4 | 6 | 8 | 10 | 12 | 20 | 24 | 26 | 30 | 32 | 34 | 40 | 42 | 44 | 46 | 52 | 56 | 58 | 60 | 62 | 64 | 66 | 74 | 76)
}

/// The same for staff: the entries of $56FA2 that draw them ($570BE).
fn at_work(state: i32) -> bool {
    state == 63 || state % 2 == 0 && matches!(state, 2..=30 | 34..=38 | 44..=62)
}

/// $5757A: a visitor in a queue stands four lines higher where the square holds a queue's step.
fn on_step(ram: &[u8], a: i32) -> bool {
    let mut i = ram.u16(cell(ram.u8(a + 6), ram.u8(a + 8)));
    for _ in 0..LAST_OBJECT {
        if i == 0 || i > LAST_OBJECT {
            break;
        }
        if ram.u8(object(i) + 4) == QUEUE_STEP {
            return true;
        }
        i = ram.u16(object(i) + 2);
    }
    false
}

/// As many as are shown beside the console's picture.
const SPRITES: usize = 256;

/// $5633E, $5796A, $3A18 and $5554 (the upload at $543A takes 8 from x): positions in half pixels, a linked list of
/// parts, and each part's size and first tile.
pub fn sprites(ram: &[u8], rom: &[u8], camera: Point, out: &mut Vec<Sprite>) {
    out.clear();
    if ram.u32(0x2432) != 0xeb610 || ram.u32(0x7ca) != 0xf1748 {
        return;
    }
    let translated = ram.u32(0x2bb0) == 0xeaf20;
    for a in (1..=LAST_OBJECT).map(object) {
        let (kind, state) = (ram.u8(a + 4), ram.u8(a + 12));
        let bus = kind == BUS && matches!(state, 20 | 22 | 24) && ram.u8(0x1dc7) < 20 && translated;
        let mut frame = ram.u16(a + 10);
        if kind == GATE && state == 6 && ram.u8(0x1d96) == 0 && translated {
            // $57402..$57442: the closed gate has two more pieces, through a translation table before $5796A.
            frame = rom.u16(0xeaf20 + if frame == 0x13f { 0x27e } else { 0x440 });
        } else if bus {
            // $56D9E: the vehicle grows with research, and stands eight half pixels lower.
            frame = rom.u16(0xeaf20 + 2 * rom.u16(0x6fa46 + 2 * ram.u8(0x1dc7)));
        } else if frame == 0 || !(kind == VISITOR && walking(state) || kind == STAFF && at_work(state)) {
            continue;
        }
        let (row, col) = (ram.u8(a + 8) - camera.y + 6, ram.u8(a + 6) - camera.x + 8);
        let x = 48 * col + 16 * row - 256 + ((ram.u8(a + 7) * 48) >> 8) + (ram.u8(a + 9) >> 4);
        let step = if kind == VISITOR && state == 12 && on_step(ram, a) { 8 } else { 0 };
        let y = 32 * row + (ram.u8(a + 9) >> 3) + if bus { 8 } else { 0 } - step;
        let mut part = rom.u16(0xeb610 + 8 * frame);
        for _ in 0..16 {
            if part == 0 || out.len() == SPRITES {
                break;
            }
            let p = 0xf1748 + 10 * part;
            part = rom.u16(p + 8);
            let id = rom.u16(p) / 6;
            // $3A20: a part this far down is left out.
            if id == 0 || id >= 222 || y + rom.s16(p + 4) > 0x170 {
                continue;
            }
            let (t, flags) = (0x71cf8 + id * 4, rom.u16(p + 6));
            out.push(Sprite {
                x: ((x + rom.s16(p + 2)) >> 1) + 24,
                y: (y + rom.s16(p + 4)) >> 1,
                size: rom.u8(t + 2),
                attr: ((rom.u16(t) + 0x229) & 0x1fff) | ((flags & 0x300) << 5) | ((flags & 3) << 11),
                bank: false,
            });
        }
    }
}
