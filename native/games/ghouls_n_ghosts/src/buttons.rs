// SPDX-License-Identifier: GPL-3.0-only
//! Fire up and fire down on a button each. On the console that is up or down held and the fire button pressed, and with
//! left or right held as well the shot goes ahead instead. A press here lets go of the other directions, holds up or
//! down with the fire button for a moment, and gives the pad back.

use crate::code;
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

/// The bits of the console's pad.
const UP: u32 = 1 << 0;
const DOWN: u32 = 1 << 1;
const WAYS: u32 = 0xf;
const B: u32 = 1 << 4;
const Y: u32 = 1 << 9;
const X: u32 = 1 << 10;
const DOING: i32 = 0xf600;
const PAUSED: i32 = 0xf63a;
/// Frames: a fire button that is already held is let go first, so that the game sees it pressed; then the press.
const RELEASE: i32 = 2;
const PRESS: i32 = 4;

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| code::of(rom).map(|_| Box::<Shots>::default() as Box<dyn Hand>),
};

#[derive(Default)]
struct Shots {
    held: u32,
    way: u32,
    frames: i32,
    firing: bool,
    without: u32,
}

impl Shots {
    /// The buttons the game sees when the player holds `held`.
    fn press(&mut self, ram: &[u8], held: u32) -> u32 {
        let asked = held & (X | Y);
        let fresh = asked & !self.held;
        self.held = asked;
        let mut pad = held & !(X | Y);
        let was_firing = std::mem::replace(&mut self.firing, pad & B != 0);
        if ram.u8(DOING) & 0x1c != 0xc || ram.u16(PAUSED) != 0 {
            self.frames = 0;
            return pad;
        }
        if fresh != 0 && self.frames == 0 {
            self.way = if fresh & X != 0 { UP } else { DOWN };
            self.frames = if was_firing { RELEASE + PRESS } else { PRESS };
        }
        if self.frames == 0 {
            return pad;
        }
        self.frames -= 1;
        pad = pad & !WAYS | self.way;
        self.firing = self.frames < PRESS;
        if self.firing {
            pad | B
        } else {
            pad & !B
        }
    }
}

impl Hand for Shots {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        let seen = self.press(now.m.ram, held);
        self.without = held & !seen;
        seen
    }

    fn without(&self) -> u32 {
        self.without
    }

    fn cancel(&mut self) {
        *self = Shots::default();
    }

    fn said(&mut self) -> Option<String> {
        None
    }
}
