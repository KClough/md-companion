// SPDX-License-Identifier: GPL-3.0-only
//! One button for the jump on an enemy. The only blow that costs no spell is to come down on something with Down held, and
//! Down counts only while falling: pressed sooner it does nothing. The extra button is the jump, and from the moment the
//! player falls Down as well. Both are the game's own buttons, also where they were moved in its options.

use crate::level::{part_size, same_code};
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

/// As `Genesis::set_buttons` takes them.
const DOWN: u32 = 1 << 1;
const B: u32 = 1 << 4;
const C: u32 = 1 << 5;
const A: u32 = 1 << 6;
const X: u32 = 1 << 10;
/// The pad's bit for the jump, as the options left it ($2596).
const JUMP: i32 = 0x427;
/// What the player is doing ($2A7E): falling, and falling with Down held.
const DOES: i32 = 0x848;
const FALLS: [i32; 2] = [5, 9];

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| same_code(rom).then(|| Box::new(Stomp) as Box<dyn Hand>),
};

struct Stomp;

impl Hand for Stomp {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn right_stick(&mut self, _at: [f32; 2]) {}

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        let (rom, ram) = (now.m.rom, now.m.ram);
        if held & X == 0 || part_size(rom, ram).is_none() {
            return 0;
        }
        let jump = match ram.u8(JUMP) {
            0x40 => A,
            0x10 => B,
            _ => C,
        };
        jump | if FALLS.contains(&ram.u16(DOES)) { DOWN } else { 0 }
    }

    /// The game reads three buttons only: the fourth is this hand's.
    fn without(&self) -> u32 {
        X
    }

    fn cancel(&mut self) {}

    fn said(&mut self) -> Option<String> {
        None
    }
}
