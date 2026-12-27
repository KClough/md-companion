// SPDX-License-Identifier: GPL-3.0-only
//! Sprites that the game leaves out of its list because they are too far outside the console's picture. The routine that
//! builds the list in work RAM is run once more on copies, with a wider limit.

use mdengine::m68k::M68k;
use mdengine::vdp::Vdp;
use shared::twin::Twin;
use shared::Bytes;
use widescreen::Sprite;

/// `jsr (a0)`, which draws the scene, and where it comes back to.
pub const BUILD: u32 = 0x1f_a676;
pub const BUILT: u32 = BUILD + 2;
const JSR_A0: i32 = 0x4e90;
/// The list, laid out as the chip's own, and the variable that points to its last sprite.
const LIST: i32 = 0xe226;
const LAST: i32 = 0xe21c;
const MOST: i32 = 80;
/// In each of the routine's four loops: `cmpi.w #96,d7`, a branch, `cmpi.w #448,d7`. D7 is the sprite's place across, as the
/// chip counts it.
const TESTS: [i32; 4] = [0x1f_b6d6, 0x1f_b9b8, 0x1f_bc76, 0x1f_be20];
const COMPARE: i32 = 0x0c47;
/// 128 pixels more on each side.
const LIMITS: [u16; 2] = [-32i16 as u16, 576];
const STEPS: usize = 60000;

/// The same sprite in two lists. The number of the next one differs where more are in between.
fn same(a: &[u8], i: i32, b: &[u8], j: i32) -> bool {
    a.u16(i) == b.u16(j) && a.u8(i + 2) == b.u8(j + 2) && a.u32(i + 4) == b.u32(j + 4)
}

#[derive(Default)]
struct List {
    more: Vec<Sprite>,
    /// The game's own list of the same frame.
    own: Vec<u8>,
}

impl List {
    fn clear(&mut self) {
        self.more.clear();
        self.own.clear();
    }

    /// Takes what the copy `all` has more than the game's own list.
    fn take(&mut self, ram: &[u8], all: &[u8]) {
        self.clear();
        let (last, end) = (ram.u16(LAST), all.u16(LAST));
        if last < LIST || last > end || end >= LIST + MOST * 8 {
            return;
        }
        let mut own = LIST;
        for at in (LIST..=end).step_by(8) {
            if own <= last && same(all, at, ram, own) {
                own += 8;
                continue;
            }
            let (x, y) = (all.s16(at + 6) - 128, all.u16(at) - 128);
            let sprite = Sprite { x, y, size: all.u8(at + 2), attr: all.u16(at + 4), bank: false };
            if x < 320 && x + sprite.width() > 0 {
                return self.clear();
            }
            self.more.push(sprite);
        }
        if own <= last {
            return self.clear();
        }
        self.own.extend_from_slice(&ram[LIST as usize..own as usize]);
    }

    /// Whether the chip shows the game's own list.
    fn shown(&self, vdp: &Vdp) -> bool {
        let table = (vdp.reg[5] as i32 & 126) << 9;
        let vram = &vdp.vram[..];
        let long = self.own.len() as i32;
        !self.more.is_empty()
            && (0..long).step_by(8).all(|at| {
                let next = if at + 8 == long { 0 } else { (at >> 3) + 1 };
                same(&self.own, at, vram, table + at) && vram.u8(table + at + 3) & 127 == next
            })
    }
}

#[derive(Default)]
pub struct Draw {
    twin: Option<Twin>,
    /// The copy has built its list, and the game is building its own.
    built: bool,
    /// Of the frame before this one, and of this one. The chip gets a list in the frame after it was built.
    before: List,
    now: List,
}

impl Draw {
    /// Whether the cartridge has the routine.
    pub fn power_on(&mut self, rom: &[u8]) -> bool {
        self.twin = None;
        self.forget();
        let known = |&at: &i32| rom.u32(at) == (COMPARE << 16 | 96) as u32 && rom.u32(at + 6) == (COMPARE << 16 | 448) as u32;
        if rom.u16(BUILD as i32) != JSR_A0 || !TESTS.iter().all(known) {
            return false;
        }
        let mut copy = rom.to_vec();
        for at in TESTS {
            for (at, limit) in [at + 2, at + 8].into_iter().zip(LIMITS) {
                copy[at as usize..][..2].copy_from_slice(&limit.to_be_bytes());
            }
        }
        self.twin = Some(Twin::new(copy));
        true
    }

    pub fn forget(&mut self) {
        self.built = false;
        self.before.clear();
        self.now.clear();
    }

    pub fn next_frame(&mut self) {
        std::mem::swap(&mut self.before, &mut self.now);
        self.now.clear();
    }

    pub fn reached(&mut self, cpu: &M68k, ram: &[u8; 0x10000]) {
        let Some(twin) = &mut self.twin else { return };
        if cpu.pc == BUILD {
            twin.ram_mut().copy_from_slice(ram);
            twin.start(BUILD, cpu.r);
            self.built = twin.run(BUILT, STEPS, |_, _| {});
        } else if std::mem::take(&mut self.built) {
            self.now.take(&ram[..], &twin.ram()[..]);
        }
    }

    pub fn show(&self, vdp: &Vdp, extras: &mut Vec<Sprite>) {
        extras.clear();
        if self.before.shown(vdp) {
            extras.extend_from_slice(&self.before.more);
        }
    }
}
