// SPDX-License-Identifier: GPL-3.0-only
//! Fire on a second button, so that a thumb stays free for the jump and the grenade while a finger shoots. The game reads
//! three buttons only; X is given to it as the one its own options have chosen for firing.

use crate::stage::same_code;
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

const B: u32 = 1 << 4;
const C: u32 = 1 << 5;
const A: u32 = 1 << 6;
const X: u32 = 1 << 10;
/// The routine that asks for the fire button, and the one there is for A and for C. Any other: B.
const FIRE: i32 = 0x1454;
const ASKS_A: u32 = 0xff866;
const ASKS_C: u32 = 0xff8ae;

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| Some(Box::new(Fire { known: same_code(rom) }) as Box<dyn Hand>),
};

struct Fire {
    known: bool,
}

impl Hand for Fire {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        if held & X == 0 || !self.known {
            return 0;
        }
        match now.m.ram.u32(FIRE) {
            ASKS_A => A,
            ASKS_C => C,
            _ => B,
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
