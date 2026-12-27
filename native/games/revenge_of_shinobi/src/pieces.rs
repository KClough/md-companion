// SPDX-License-Identifier: GPL-3.0-only
//! The things beside the console's picture. The game keeps a thing alive up to 128 pixels left of the picture and 192 right
//! of it, and starts it about that far ahead on the right, but lists sprites only for what is within 64 pixels. Its builder
//! ($7A10) is watched here: what it leaves out for being too far to a side is listed too, and a piece whose place does not
//! fit the chip's nine bits gets its whole place.

use mdengine::game::Watches;
use mdengine::genesis::Board;
use mdengine::m68k::M68k;
use shared::Bytes;
use widescreen::Sprite;

/// Places in the builder's code in revision 03.
const BUILD: i32 = 0x79be;
const LEFT_OUT: i32 = 0x7ae0;
const PIECE: i32 = 0x7b52;
const PIECE_MIRRORED: i32 = 0x7bb4;
const BUILT: i32 = 0x79ee;

/// How much further on the builder and the camera's code lie in a revision, and where the list goes to the chip. That is
/// one routine in revision 03; the ones before it have the same code written out at its five callers.
struct Revision {
    builder: i32,
    camera: i32,
    sent: &'static [i32],
}

const REVISIONS: [Revision; 4] = [
    // 03, and the Steam copy.
    Revision { builder: 0, camera: 0, sent: &[0x8b5c] },
    Revision { builder: -0x100, camera: -0xd0, sent: &[0x8918, 0x896c, 0x89d0, 0x8a28, 0x8a78] },
    Revision { builder: -0x114, camera: -0x242, sent: &[0x8904, 0x8958, 0x89bc, 0x8a14, 0x8a64] },
    Revision { builder: 0x2fe, camera: 0x1ba, sent: &[0x8d16, 0x8d6a, 0x8dce, 0x8e26, 0x8e7e] },
];
/// The number of the piece just listed, from 1.
const COUNT: i32 = 0xe001;
const MOST: usize = 128;

/// The code all addresses here were read from: the builder's, then the camera's and the plans' reader.
const BUILDER_CODE: [(i32, u32); 5] =
    [(BUILD, 0x11fc0000), (LEFT_OUT, 0x08e80006), (PIECE, 0x024001ff), (PIECE_MIRRORED, 0x024001ff), (BUILT, 0x2078e020)];
const CAMERA_CODE: [(i32, u32); 3] = [(0xc73e, 0x48c048c1), (0xc7a8, 0x4df8d800), (0xc81c, 0x2038e090)];

fn revision(rom: &[u8]) -> Option<&'static Revision> {
    let holds = |shift: i32, code: &[(i32, u32)]| code.iter().all(|&(at, word)| rom.u32(at + shift) == word);
    REVISIONS.iter().filter(|_| rom.len() >= 0x80000).find(|r| {
        holds(r.builder, &BUILDER_CODE) && holds(r.camera, &CAMERA_CODE) && r.sent.iter().all(|&at| rom.u32(at) == 0x33fc0100)
    })
}

pub fn same_code(rom: &[u8]) -> bool {
    revision(rom).is_some()
}

#[derive(Clone)]
struct List {
    sprites: Vec<Sprite>,
    /// By piece of the game's own list: its whole place across, plus the chip's 128.
    across: [i32; 80],
}

impl Default for List {
    fn default() -> Self {
        List { sprites: Vec::new(), across: [0; 80] }
    }
}

#[derive(Default)]
pub struct Pieces {
    revision: Option<&'static Revision>,
    making: List,
    made: List,
    /// The list that belongs to the picture being shown.
    shown: List,
}

impl Pieces {
    pub fn watch(&mut self, rom: &[u8], watches: &mut Watches) {
        self.revision = revision(rom);
        let Some(r) = self.revision else { return };
        let builder = [BUILD, LEFT_OUT, PIECE, PIECE_MIRRORED, BUILT].map(|at| at + r.builder);
        builder.into_iter().chain(r.sent.iter().copied()).for_each(|at| watches.code(at as u32));
    }

    pub fn sprites(&self) -> &[Sprite] {
        &self.shown.sprites
    }

    pub fn across(&self, n: usize) -> i32 {
        self.shown.across[n]
    }

    /// After a jump to a saved moment the lists are another moment's.
    pub fn forget(&mut self) {
        (self.making, self.made, self.shown) = Default::default();
    }

    pub fn reached(&mut self, cpu: &M68k, board: &Board) {
        let Some(r) = self.revision else { return };
        let (ram, rom) = (&board.mem.ram[..], board.mem.rom());
        match cpu.pc as i32 - r.builder {
            BUILD => self.making = List::default(),
            LEFT_OUT => self.left_out(rom, ram, &cpu.r),
            PIECE | PIECE_MIRRORED => {
                self.making.across[((ram.u8(COUNT) + 79) % 80) as usize] = i32::from(cpu.r[0] as i16);
            }
            BUILT => std::mem::swap(&mut self.making, &mut self.made),
            _ if r.sent.contains(&(cpu.pc as i32)) => self.shown.clone_from(&self.made),
            _ => {}
        }
    }

    /// The builder's own sums, for a thing too far to a side: A0 the thing, A1 its pictures, D4 and D3 its place.
    fn left_out(&mut self, rom: &[u8], ram: &[u8], r: &[u32; 16]) {
        let thing = (r[8] & 0xffff) as i32;
        let (x, y) = (i32::from(r[4] as i16), i32::from(r[3] as i16));
        if ram.u8(thing + 2) & 4 != 0 || (0x40..0x200).contains(&x) || !(0x40..0x1a0).contains(&y) {
            return;
        }
        let picture = rom.u32((r[9] & 0xff_ffff) as i32 + ram.u8(thing + 0xb) * 4);
        let mirrored = picture >> 31 == 1;
        let mut at = (picture & 0xff_ffff) as i32;
        let pieces = i32::from(rom.u8(at) as i8);
        at += 6;
        for _ in 0..=pieces {
            if self.making.sprites.len() >= MOST {
                break;
            }
            let size = rom.u8(at + 1);
            let tile = (rom.u8(at + 2) ^ if mirrored { 8 } else { 0 }) << 8 | rom.u8(at + 3);
            let dx = rom.u8(at + 4);
            let across = i32::from(if mirrored { -(dx + ((size * 2 + 8) & 0xf8)) } else { dx } as i8);
            self.making.sprites.push(Sprite {
                x: x + across - 128,
                y: y + i32::from(rom.u8(at) as i8) - 128,
                size,
                attr: (tile + ram.u16(thing + 4)) & 0xffff,
                bank: false,
            });
            at += 5;
        }
    }
}
