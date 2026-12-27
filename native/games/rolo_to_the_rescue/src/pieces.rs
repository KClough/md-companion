// SPDX-License-Identifier: GPL-3.0-only
//! Sprites beside the console's picture, and the five counters that stand on it.

use mdengine::m68k::M68k;
use shared::Bytes;
use widescreen::{Machine, Place, Round, Sprite};

/// The game begins its sprite list; it has worked out a sprite's place (D0, D1) and will leave it out where the console does
/// not show it; the list is ready for the chip.
const BEGINS: u32 = 0x31dc;
const DECIDES: u32 = 0x33f0;
const READY: u32 = 0x324e;
pub const WATCHED: [u32; 3] = [BEGINS, DECIDES, READY];
/// At most so many extra sprites.
const MOST: usize = 80;

/// What the game leaves out.
#[derive(Default)]
pub struct Pieces {
    left_out: Vec<Sprite>,
    ready: bool,
}

impl Pieces {
    pub fn reached(&mut self, cpu: &M68k) {
        match cpu.pc {
            BEGINS => {
                self.left_out.clear();
                self.ready = false;
            }
            DECIDES => {
                let r = &cpu.r;
                let (x, y) = (r[0] as i16 as i32, r[1] as i16 as i32);
                let kept = (96..=448).contains(&x) && (96..=352).contains(&y);
                if !kept && self.left_out.len() < MOST {
                    let (size, attr) = (r[7] as i32 & 15, (r[8] | r[6]) as i32 & 0xffff);
                    self.left_out.push(Sprite { x: x - 128, y: y - 128, size, attr, bank: false });
                }
            }
            _ => self.ready = true,
        }
    }

    /// Those of the list that was finished in the last frame.
    pub fn take(&mut self, out: &mut Vec<Sprite>) {
        out.clear();
        if std::mem::take(&mut self.ready) {
            out.extend_from_slice(&self.left_out);
        }
    }
}

/// The counters as the game copies them to the start of its list ($5060): y, size, attribute and x of five sprites.
const COUNTERS: i32 = 0x5216;

/// Moves them to the edges of the bigger picture, in proportion: the first two stand at its left, the third and fourth at its
/// foot.
pub fn move_counters(m: &Machine, round: &mut Round) {
    let vram = &m.vdp.vram[..];
    let table = (m.vdp.reg[5] as i32 & 0x7e) << 9;
    let is_counter = |n: i32| {
        let (at, own) = (table + n * 8, COUNTERS + n * 8);
        [0, 4, 6].iter().all(|k| vram.u16(at + k) == m.rom.u16(own + k)) && vram.u8(at + 2) == m.rom.u8(own + 2)
    };
    if !(0..5).all(is_counter) {
        return;
    }
    let (width, height, margins) = (round.asked.width, round.asked.height, round.margins);
    let grown = |gap: i32, now: i32, own: i32| (2 * gap * now + own) / (2 * own) - gap;
    let in_x = grown(16, width, 320);
    for n in 0..5 {
        let at = table + n * 8;
        let dx = if n < 2 { in_x } else { width - 320 - in_x };
        let dy = match n {
            2 | 3 => height - 224 - grown(8, height, 224),
            4 => grown(16, height, 224),
            _ => grown(12, height, 224),
        };
        let (x, y) = (vram.u16(at + 6) - 128 - margins.left + dx, vram.u16(at) - 128 - margins.top + dy);
        let s = Sprite { x, y, size: vram.u8(at + 2) & 15, attr: vram.u16(at + 4), bank: false };
        round.sprites[n as usize] = Place::Moved(s);
    }
}
