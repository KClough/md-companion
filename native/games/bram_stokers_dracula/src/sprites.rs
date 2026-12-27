// SPDX-License-Identifier: GPL-3.0-only
//! What stands beside the console's picture. The game lists sprites only for what touches its screen, and brings a
//! creature's picture to video memory only then. At the moment it lists its creatures, those it leaves out are listed
//! here by the same sums, with their pictures from where the game takes them. They are shown from the game's next
//! upload on, with the sprites of the same moment.

use crate::stage::{camera, is_shown, same_code, HELSING, SIGN, THINGS, THING_COUNT};
use mdengine::game::Watches;
use mdengine::genesis::Board;
use mdengine::m68k::M68k;
use shared::Bytes;
use widescreen::{Bank, Sprite};

/// Where the game begins to list its creatures, and where it sends a finished frame to the chip.
pub const LIST: i32 = 0x1f3a4;
pub const UPLOAD: i32 = 0x19d58;
/// 1 while the creatures rest: a guardian is up.
pub const REST: i32 = 0x4aa;
pub const CREATURES: i32 = 0x3468;
pub const COUNT: i32 = 40;
pub const SIZE: i32 = 0x80;
/// For each kind of picture where it was unpacked to in work RAM; 0: it lies plain in the cartridge, where this list says.
pub const UNPACKED: i32 = 0x7b0;
pub const PLAIN: i32 = 0x1f46a;
/// Pictures of things to pick up, 32 x 32, and how high they float just now.
pub const THING_ART: i32 = 0x7b2b8;
pub const FLOAT: i32 = 0x3082;
/// Van Helsing's picture in the list.
pub const HELSING_ART: i32 = 1;
pub const TILE: i32 = 32;
pub const TILES: i32 = 2048;
/// 40 creatures of up to four pieces, the things and Van Helsing.
pub const MOST: i32 = 192;

#[derive(Default)]
struct Picture {
    sprites: Vec<Sprite>,
    tiles: Vec<u8>,
}

/// The creatures, the things and Van Helsing that the game leaves out.
#[derive(Default)]
pub struct Beside {
    shown: Picture,
    made: Picture,
    fresh: bool,
}

impl Beside {
    pub fn watch(rom: &[u8], watches: &mut Watches) {
        if same_code(rom) {
            [LIST, UPLOAD].into_iter().for_each(|at| watches.code(at as u32));
        }
    }

    pub fn reached(&mut self, cpu: &M68k, board: &Board) {
        match cpu.pc as i32 {
            LIST => {
                self.list(board.mem.rom(), &board.mem.ram[..]);
                self.fresh = true;
            }
            UPLOAD if self.fresh => self.swap(),
            _ => {}
        }
    }

    /// After a state was loaded: what stands there now.
    pub fn read(&mut self, rom: &[u8], ram: &[u8]) {
        self.list(rom, ram);
        self.swap();
    }

    fn swap(&mut self) {
        std::mem::swap(&mut self.shown, &mut self.made);
        self.fresh = false;
    }

    /// Hands what is shown to the picture.
    pub fn show(&self, extras: &mut Vec<Sprite>, bank: &mut Bank) {
        extras.clone_from(&self.shown.sprites);
        let tiles = &self.shown.tiles;
        if bank.tiles()[..tiles.len()] != tiles[..] {
            bank.tiles_mut()[..tiles.len()].copy_from_slice(tiles);
        }
    }

    fn list(&mut self, rom: &[u8], ram: &[u8]) {
        self.made.sprites.clear();
        self.made.tiles.clear();
        let [left, top] = camera(ram);
        // The game shows what touches its screen itself.
        let outside = |x: i32, y: i32, w: i32, h: i32| x >= 320 || y >= 224 || x + w <= 0 || y + h <= 0;
        let float = rom.u8(ram.address(FLOAT) & 0xf_ffff);
        for i in 0..THING_COUNT {
            let at = THINGS + i * 8;
            let kind = ram.u16(at + 4);
            if ram.u16(at) == 0 || !is_shown(ram, kind, ram.u16(at + 6) != 0) {
                continue;
            }
            let (x, y) = (ram.u16(at) - left, ram.u16(at + 2) - top - float);
            if outside(x, y, 32, 32) {
                let art = THING_ART + if kind < SIGN { kind } else { kind - 1 } * 512;
                self.piece([x, y], [32, 32], 0x6000, false, rom, art);
            }
        }
        if ram.u8(REST) != 1 {
            for i in 0..COUNT {
                let at = CREATURES + i * SIZE;
                let x = ram.u16(at);
                if x == 0 || x > 0x7fff {
                    continue;
                }
                let kind = ram.u16(at + 0x52) * 4;
                let unpacked = ram.u32(UNPACKED + kind);
                let base = if unpacked != 0 { (unpacked & 0xffff) as i32 } else { rom.address(PLAIN + kind) };
                let art = base + ram.u16(at + 0x44);
                let look = (ram.u8(at + 0x56) << 13) & 0xe000;
                let (x, y) = (x - left, ram.u16(at + 2) - top);
                let size = [ram.u16(at + 0x4e), ram.u16(at + 0x50)];
                if outside(x, y, size[0], size[1]) {
                    let turned = ram.u8(at + 8) & 1 == 0;
                    self.piece([x, y], size, look, turned, if unpacked != 0 { ram } else { rom }, art);
                }
            }
        }
        if ram.u16(HELSING) != 0 {
            let (x, y) = (ram.u16(HELSING) - left, ram.u16(HELSING + 2) - top);
            if outside(x, y, 32, 64) {
                let turned = ram.u16(HELSING + 0x16) == 1;
                self.piece([x, y], [32, 64], 0x6000, turned, rom, rom.address(PLAIN + HELSING_ART * 4));
            }
        }
    }

    /// One picture, cut into pieces of 32 x 32 as the game cuts it: down, then across.
    fn piece(&mut self, [x, y]: [i32; 2], [w, h]: [i32; 2], look: i32, turned: bool, from: &[u8], at: i32) {
        let (across, down) = (w >> 3, (h + 7) >> 3);
        let bytes = (across * down * TILE) as usize;
        let used = self.made.tiles.len() as i32 / TILE;
        if bytes == 0 || used + across * down > TILES || at as usize + bytes > from.len() {
            return;
        }
        self.made.tiles.extend_from_slice(&from[at as usize..at as usize + bytes]);
        let mut tile = used;
        for i in (0..across).step_by(4) {
            for j in (0..down).step_by(4) {
                let (wide, high) = ((across - i).min(4), (down - j).min(4));
                if self.made.sprites.len() >= MOST as usize {
                    return;
                }
                let dx = if turned { across - i - wide } else { i };
                self.made.sprites.push(Sprite {
                    x: x + dx * 8,
                    y: y + j * 8,
                    size: ((wide - 1) << 2) | (high - 1),
                    attr: look | if turned { 0x800 } else { 0 } | tile,
                    bank: true,
                });
                tile += wide * high;
            }
        }
    }
}
