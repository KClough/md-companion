// SPDX-License-Identifier: GPL-3.0-only
//! The game reads three buttons: B shoots once a press, A and C both jump. X and Y shoot too and Z jumps, so that one hand
//! can shoot while the other finger jumps.

use shared::touch::{Change, Hand, Hands, Moment, Touch};

/// The bits of the console's pad.
const B: u32 = 1 << 4;
const C: u32 = 1 << 5;
const Z: u32 = 1 << 8;
const Y: u32 = 1 << 9;
const X: u32 = 1 << 10;

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |_| Some(Box::<Buttons>::default()),
};

#[derive(Default)]
struct Buttons {
    without: u32,
}

impl Hand for Buttons {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn frame(&mut self, _now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        self.without = held & (X | Y | Z);
        held & !self.without | if held & (X | Y) != 0 { B } else { 0 } | if held & Z != 0 { C } else { 0 }
    }

    fn without(&self) -> u32 {
        self.without
    }

    fn cancel(&mut self) {}

    fn said(&mut self) -> Option<String> {
        None
    }
}
