// SPDX-License-Identifier: GPL-3.0-only
//! The sword on a second button, so that a finger can hold it for a blade's special while the thumb jumps. The game reads
//! three buttons; X is given to it as the one its options have chosen for the sword.

use crate::memory::known_layout;
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

const B: u32 = 1 << 4;
const A: u32 = 1 << 6;
const X: u32 = 1 << 10;
/// 0: A for the sword, B to jump. 1: B for the sword, C to jump.
const LAYOUT: i32 = 0x14d8;

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |_| Some(Box::new(Sword) as Box<dyn Hand>),
};

struct Sword;

impl Hand for Sword {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        if held & X == 0 || !known_layout(now.m.rom) {
            0
        } else if now.m.ram.u16(LAYOUT) == 1 {
            B
        } else {
            A
        }
    }

    fn without(&self) -> u32 {
        X
    }

    fn cancel(&mut self) {}

    fn said(&mut self) -> Option<String> {
        None
    }
}
