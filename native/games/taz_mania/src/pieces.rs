// SPDX-License-Identifier: GPL-3.0-only
//! Sprites beside the console's picture. The game's two loops that build the sprite list leave out what is past its edges.
//! They are watched where they have worked out a sprite's place and decide.

use mdengine::genesis::Board;
use mdengine::m68k::M68k;
use shared::Bytes;
use widescreen::{Machine, Place, Round, Sprite};

/// Where each loop decides. D6 and D7 are the sprite's x and y, D3 its attribute. For the second the tile is still to be added
/// from the mapping.
pub const CLIPS: [u32; 2] = [0x50136, 0x502f0];
/// At most so many extra sprites.
const MOST: usize = 80;

/// The sprites worked out during one frame.
#[derive(Default)]
struct Pass {
    frame: Option<u64>,
    sprites: Vec<Sprite>,
}

#[derive(Default)]
pub struct Pieces {
    passes: [Pass; 4],
    frame: u64,
    /// The frame of the last `collect`.
    collected: u64,
}

impl Pieces {
    pub fn next_frame(&mut self) {
        self.frame += 1;
    }

    pub fn reached(&mut self, cpu: &M68k, board: &Board) {
        let r = &cpu.r;
        let word = |r: u32| r as i16 as i32;
        let (x, y) = (word(r[6]) - 128, word(r[7]));
        let pass = &mut self.passes[self.frame as usize & 3];
        if pass.frame.replace(self.frame) != Some(self.frame) {
            pass.sprites.clear();
        }
        if !(-120..408).contains(&x) || !(-31..224).contains(&y) {
            return;
        }
        let second = cpu.pc == CLIPS[1];
        let mapping = (if second { r[11] } else { r[12] } & 0xff_ffff) as i32;
        let (from, at): (&[u8], i32) = if mapping >= 0xff_0000 { (&board.mem.ram[..], mapping & 0xffff) } else { (board.mem.rom(), mapping) };
        if at as usize + if second { 6 } else { 2 } > from.len() {
            return;
        }
        let (size, tile) = if second { (from.u8(at + 3), from.u16(at + 4)) } else { (from.u8(at + 1), 0) };
        let attr = (r[3] as i32 & 0xffff) + tile & 0xffff;
        pass.sprites.push(Sprite { x, y, size: size & 15, attr, bank: false });
    }

    /// The sprites beside the picture that belong with the chip's `list`. The game takes more than a frame to build a list, so
    /// the frame of the last three is taken that agrees with the chip's in most sprites and in none disagrees.
    pub fn collect(&mut self, list: &[Sprite], out: &mut Vec<Sprite>) {
        out.clear();
        if self.frame != self.collected + 1 {
            self.passes.iter_mut().for_each(|pass| pass.frame = None);
        }
        self.collected = self.frame;
        let inside = |s: &&Sprite| (-32..=320).contains(&s.x);
        let mut best = (0, None);
        for age in 1..=3 {
            let Some(frame) = self.frame.checked_sub(age) else { continue };
            let pass = &self.passes[frame as usize & 3];
            if pass.frame != Some(frame) || !pass.sprites.iter().filter(inside).all(|s| list.contains(s)) {
                continue;
            }
            let hits = pass.sprites.iter().filter(inside).count();
            if hits > best.0 {
                best = (hits, Some(pass));
            }
        }
        if let Some(pass) = best.1 {
            out.extend(pass.sprites.iter().filter(|s| !inside(s)).take(MOST));
        }
    }
}

/// The chip's sprite list. Those of the status display, which come first and stand on lines of their own, are moved to the
/// edges of the bigger picture, as far from them in proportion as in the console's. Their number changes with the health.
pub fn display(m: &Machine, round: &mut Round, known: bool) -> Vec<Sprite> {
    let vram = &m.vdp.vram[..];
    let table = (m.vdp.reg[5] as i32 & 0x7e) << 9;
    let spare = round.margins.left + round.margins.right;
    let width = 320 + spare;
    let mut displays = known && round.asked.displays_at_edges;
    let mut list = Vec::with_capacity(80);
    let mut n = 0;
    while list.len() < 80 && n < 80 {
        let at = table + n * 8;
        let place = |at: i32| (vram.u16(at) & 0x1ff) - 128;
        let s = Sprite { x: place(at + 6), y: place(at), size: vram.u8(at + 2) & 15, attr: vram.u16(at + 4), bank: false };
        let left = [195, 200].contains(&s.y) && (15..=55).contains(&s.x);
        let right = [8, 19].contains(&s.y) && (207..=304).contains(&s.x);
        displays &= s.attr & 0xe000 == 0xa000 && (left || right);
        if displays {
            let gap = if left { 15 } else { 8 };
            // Twice the way, so that it may be half a pixel.
            let way = spare - 2 * (((2 * gap * width + 320) / 640) - gap);
            let x = s.x + if left { -((way + 1) >> 1) } else { way >> 1 };
            round.sprites[n as usize] = Place::Moved(Sprite { x, ..s });
        }
        list.push(s);
        n = vram.u8(at + 3) & 0x7f;
        if n == 0 {
            break;
        }
    }
    list
}
