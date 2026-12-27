// SPDX-License-Identifier: GPL-3.0-only
//! Accelerate and brake on the lower shoulders as well as on the game's own buttons. X and Y stand for the two: the game
//! reads a three-button pad and never sees them, so they are free to be a second place for B and A.

use shared::touch::{Change, Hand, Hands, Moment, Touch};

const B: u32 = 16;
const A: u32 = 64;
const Y: u32 = 512;
const X: u32 = 1024;

struct Shoulders;

impl Hand for Shoulders {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }
    fn frame(&mut self, _now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        (if held & X != 0 { B } else { 0 }) | (if held & Y != 0 { A } else { 0 })
    }
    fn without(&self) -> u32 {
        X | Y
    }
    fn cancel(&mut self) {}
    fn said(&mut self) -> Option<String> {
        None
    }
}

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |_| Some(Box::new(Shoulders)),
};
