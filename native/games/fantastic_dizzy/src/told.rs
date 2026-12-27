// SPDX-License-Identifier: GPL-3.0-only
//! What the game's own routines tell as they run, which work RAM no longer shows after the frame: a new game, an item put
//! down or picked up, a breath under water. Only the picture hears of single instructions, so it notes them here for the
//! journal of the play.

use crate::things::{self, CARRIED, COUNT, IN_PACK};
use mdengine::game::Watches;
use mdengine::m68k::M68k;
use shared::Bytes;
use std::cell::RefCell;

/// The game copies its table of objects, once, as a new game begins.
const NEW_GAME: u32 = 0x2a12;
/// Dropping and exchanging: D0 has the object that goes.
const DROPS: [u32; 2] = [0x3214, 0x3238];
/// Picking up: the object's number is 8 bytes after A1.
const PICKS_UP: u32 = 0x310e;
/// The bar under the picture is written as the air left.
const AIR: u32 = 0x12514;

/// What was told since it was taken last.
#[derive(Default)]
pub struct Told {
    pub new_game: bool,
    /// Objects by number.
    pub dropped: Option<i32>,
    pub picked: Option<i32>,
    pub air: bool,
}

// The picture and the pages of a game run on one thread, and only one game at a time.
thread_local!(static TOLD: RefCell<Told> = RefCell::default());

pub fn take() -> Told {
    TOLD.take()
}

pub fn power_on(watches: &mut Watches) {
    take();
    [NEW_GAME, PICKS_UP, AIR].into_iter().chain(DROPS).for_each(|at| watches.code(at));
}

pub fn reached(cpu: &M68k, ram: &[u8]) {
    TOLD.with_borrow_mut(|told| match cpu.pc {
        NEW_GAME => *told = Told { new_game: true, air: told.air, ..Told::default() },
        PICKS_UP => told.picked = Some(ram.u16((cpu.r[9] as i32 & 0xffff) + 8)),
        AIR => told.air = true,
        at if DROPS.contains(&at) => {
            let index = cpu.r[0] as i32 & 0xffff;
            if index < COUNT && index == ram.u16(CARRIED[2]) && things::area(ram, index) == IN_PACK {
                told.dropped = Some(index);
            }
        }
        _ => {}
    });
}
