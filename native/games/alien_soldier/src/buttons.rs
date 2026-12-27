// SPDX-License-Identifier: GPL-3.0-only
//! Dash, Counter and Shot mode on buttons of their own. The game has three buttons and hides three of its moves behind
//! combinations:
//!   Zero Teleport (dash)   down and jump together; head down on a ceiling, up and jump
//!   Counter Force          shot twice, the second within sixteen frames
//!   shot mode              down and weapon select together; on a ceiling, up
//! X, Y and Z press those for the player, one read of the pad at a time, and wait for the game to have seen each step
//! (it keeps what it read in work RAM). What the player holds goes through as it is, but for the one or two buttons a
//! step needs.
//!
//! Down and jump alone on a thin floor drops through it, and with a direction held dashes: so a dash with no direction
//! held is given the one the hero faces.

use crate::memory::*;
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;
use std::collections::VecDeque;

const UP: u32 = 1 << 0;
const DOWN: u32 = 1 << 1;
const LEFT: u32 = 1 << 2;
const RIGHT: u32 = 1 << 3;
const Z: u32 = 1 << 8;
const Y: u32 = 1 << 9;
const X: u32 = 1 << 10;
/// A move the game has not taken after this many frames is dropped.
const GIVE_UP: u8 = 60;

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| known_code(rom).then(|| Box::<Presser>::default() as Box<dyn Hand>),
};

struct Move {
    /// The bit the game keeps for the button (after its options screen), and where it says which of the pad's gives it.
    bit: u8,
    source: i32,
    /// Presses still to make.
    presses: u8,
    /// With down held (up on a ceiling), and with a direction.
    low: bool,
    aimed: bool,
    /// The button was down in the last frame given.
    down: bool,
    age: u8,
}

impl Move {
    fn new(button: u32) -> Move {
        let (bit, source, presses, low, aimed) = match button {
            X => (5, JUMP_SOURCE, 1, true, true),
            Y => (4, SHOT_SOURCE, 2, false, false),
            _ => (6, SELECT_SOURCE, 1, true, false),
        };
        Move { bit, source, presses, low, aimed, down: false, age: 0 }
    }
}

#[derive(Default)]
struct Presser {
    held: u32,
    /// The move being made, and at most one more asked for meanwhile.
    moves: VecDeque<Move>,
    without: u32,
}

impl Presser {
    /// The buttons added to the player's own for the step under way.
    fn step(&mut self, ram: &[u8], held: u32) -> u32 {
        let seen = |bit: u8| ram.u8(PAD_HELD) >> bit & 1 != 0;
        let Some(mut next) = self.moves.front_mut() else { return 0 };
        if next.down && seen(next.bit) {
            next.down = false;
            next.presses -= 1;
            if next.presses == 0 {
                self.moves.pop_front();
                let Some(after) = self.moves.front_mut() else { return 0 };
                next = after;
            }
        }
        next.age += 1;
        if next.age > GIVE_UP {
            self.moves.pop_front();
            return 0;
        }
        let button = 1u32 << (ram.u8(next.source) & 7);
        // A press counts only when the game has seen the button up, and not while a hard hit holds the game still.
        if !next.down && (seen(next.bit) || ram.u8(FREEZE) < 0x80) {
            self.without |= button;
            return 0;
        }
        next.down = true;
        let look = ram.u8(HERO_LOOK);
        let mut added = button;
        if next.low {
            self.without |= UP | DOWN;
            added |= if look & 0x10 != 0 { UP } else { DOWN };
        }
        if next.aimed && held & (LEFT | RIGHT) == 0 {
            added |= if look & 8 != 0 { RIGHT } else { LEFT };
        }
        added
    }
}

impl Hand for Presser {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        let ram = now.m.ram;
        let asked = held & (X | Y | Z) & !self.held;
        self.held = held & (X | Y | Z);
        self.without = X | Y | Z;
        // In the weapon wheel down and the buttons choose a weapon.
        if !in_hand(ram) || ram.u16(WEAPON_STATE) >= CHOOSING {
            self.moves.clear();
            return 0;
        }
        for button in [X, Y, Z] {
            if asked & button != 0 && self.moves.len() < 2 {
                self.moves.push_back(Move::new(button));
            }
        }
        self.step(ram, held)
    }

    fn without(&self) -> u32 {
        self.without
    }

    fn cancel(&mut self) {
        *self = Presser::default();
    }

    fn said(&mut self) -> Option<String> {
        None
    }
}
