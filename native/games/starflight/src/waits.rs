// SPDX-License-Identifier: GPL-3.0-only
//! Where the game waits for the next frame, by the 68000's stack. Every loop of the game calls one routine for that.

use crate::addresses::Addresses;
use shared::Bytes;

/// Whether the code just before `ret` calls `target`, with jsr or bsr.
pub fn calls(rom: &[u8], ret: i32, target: i32) -> bool {
    if ret < 0x206 || ret as usize + 2 > rom.len() {
        return false;
    }
    let (w4, w2) = (rom.u16(ret - 4), rom.u16(ret - 2));
    w4 == 0x4eb8 && w2 == target
        || w4 == 0x6100 && ret - 2 + rom.s16(ret - 2) == target
        || w2 & 0xff00 == 0x6100 && w2 & 0xff != 0 && ret + (w2 as i8 as i32) == target
        || rom.u16(ret - 6) == 0x4eb9 && w4 << 16 | w2 == target
}

/// A place on the stack, as an offset into work RAM, with the return address there.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Wait {
    pub slot: i32,
    pub ret: i32,
}

/// Where the game waits for a frame now. None in the middle of anything else.
///
/// The frame interrupt arrives while the game sits in the wait, and leaves the interrupted address ($329C to $32A8) just
/// under the wait's own return address. Whatever the game does afterwards writes over one or the other, so the highest place
/// where both stand is the live one.
pub fn waiting_at(rom: &[u8], ram: &[u8], a: &Addresses) -> Option<Wait> {
    let slots = (a.ram.stack_low..=a.ram.stack_top).rev().step_by(2);
    slots.map(|slot| Wait { slot, ret: ram.address(slot) }).find(|w| {
        let waits = a.rom.wait_frame..=a.rom.wait_frame + 0x0c;
        waits.contains(&ram.address(w.slot - 4)) && w.ret >= 0 && calls(rom, w.ret, a.rom.wait_frame)
    })
}
