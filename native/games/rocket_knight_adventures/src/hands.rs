// SPDX-License-Identifier: GPL-3.0-only
//! X is the attack once more, for a finger that is not the jumping thumb. The right stick pushed holds the attack, and
//! let go it starts the rocket the way it pointed; the left stick and the jump stay the player's own meanwhile.

use crate::facts::{in_game, release_of, sword_of, CHARGE, READY};
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

const UP: u32 = 1 << 0;
const DOWN: u32 = 1 << 1;
const LEFT: u32 = 1 << 2;
const RIGHT: u32 = 1 << 3;
const B: u32 = 1 << 4;
const C: u32 = 1 << 5;
const A: u32 = 1 << 6;
const X: u32 = 1 << 10;
const WAYS: u32 = UP | DOWN | LEFT | RIGHT;
/// The eight ways, clockwise from up.
const EIGHT: [u32; 8] = [UP, UP | RIGHT, RIGHT, DOWN | RIGHT, DOWN, DOWN | LEFT, LEFT, UP | LEFT];
/// How far the right stick has to be pushed.
const PUSHED: f32 = 0.5;

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| release_of(rom).map(|_| Box::new(Aim::default()) as Box<dyn Hand>),
};

#[derive(Default)]
struct Aim {
    stick: [f32; 2],
    /// The way the rocket is to go, or 0.
    way: u32,
    /// Frames for which the button is still to be seen let go with the direction held.
    go: u8,
    without: u32,
}

impl Aim {
    /// The way the right stick points, or 0.
    fn pointed(&self) -> u32 {
        let [x, y] = self.stick;
        if x.hypot(y) < PUSHED {
            return 0;
        }
        EIGHT[(((x.atan2(-y) * 4.0 / std::f32::consts::PI).round() as i32) & 7) as usize]
    }
}

impl Hand for Aim {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn right_stick(&mut self, at: [f32; 2]) {
        self.stick = at;
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        let ram = now.m.ram;
        let attack = [A, B, C][sword_of(ram) as usize];
        let spare = if held & X != 0 { attack } else { 0 };
        self.without = X;
        if !in_game(ram) {
            (self.way, self.go) = (0, 0);
            return spare;
        }
        let pointed = self.pointed();
        if pointed != 0 {
            (self.way, self.go) = (pointed, 0);
            return spare | attack;
        }
        if self.way != 0 && self.go == 0 && ram.u16(CHARGE) >= READY {
            // As long as a slow frame may take to read it.
            self.go = 3;
        }
        if self.go == 0 {
            self.way = 0;
            return spare;
        }
        let way = self.way;
        self.go -= 1;
        if self.go == 0 {
            self.way = 0;
        }
        self.without = X | WAYS | A | B | C;
        way
    }

    fn without(&self) -> u32 {
        self.without
    }

    fn cancel(&mut self) {
        *self = Aim::default();
    }

    fn said(&mut self) -> Option<String> {
        None
    }
}
