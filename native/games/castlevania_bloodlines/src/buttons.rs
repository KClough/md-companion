// SPDX-License-Identifier: GPL-3.0-only
//! Two chords of the game on a button each, always by the game's own buttons:
//!   X  the strong throw of the special item: Up and C.
//!   Y  the way up that only this hunter has. John: the whip slantwise up in the air, which catches a ceiling and swings
//!      him across as long as the button is held (Up and A). Eric: the high leap on the spear (Down, and once he ducks, B).
//! The player's own A, B and C stay what they are.

use crate::sprites::has_sprite_layout;
use crate::wideview::{PLAY, SCENE};
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

/// As `Genesis::set_buttons` takes them.
const UP: u32 = 1;
const DOWN: u32 = 1 << 1;
const LEFT: u32 = 1 << 2;
const RIGHT: u32 = 1 << 3;
const B: u32 = 1 << 4;
const C: u32 = 1 << 5;
const A: u32 = 1 << 6;
const Y: u32 = 1 << 9;
const X: u32 = 1 << 10;

/// 1 for Eric.
pub const HUNTER: i32 = 0xfb08;
/// What the hunter does, and which part of it: 0 stands, 1 with part 0 ducks, 2 walks, $19 the leap on the spear.
const DOES: i32 = 0x9ca0;
const PART: i32 = 0x9ca8;
const DUCKS: i32 = 1;
const WALKS: i32 = 2;
const LEAPS: i32 = 0x19;
/// Frames Up is held with the throw: the game reads both on one frame, and Up alone would climb stairs.
const THROW: i32 = 4;
/// Frames Eric ducks before B counts for the leap, and how long it is tried.
const LOW: i32 = 10;
const GIVE_UP: i32 = 30;

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| has_sprite_layout(rom).then(|| Box::<Chords>::default() as Box<dyn Hand>),
};

#[derive(Default)]
struct Chords {
    held: u32,
    /// Frames still to come.
    throwing: i32,
    leaping: i32,
    /// Frames he has ducked.
    low: i32,
    without: u32,
}

impl Chords {
    /// The buttons the game gets.
    fn give(&mut self, ram: &[u8], held: u32) -> u32 {
        let fresh = held & !self.held;
        self.held = held;
        let mut out = held & !(X | Y);
        if ram.u16(SCENE) != PLAY {
            (self.throwing, self.leaping) = (0, 0);
            return out;
        }
        if fresh & X != 0 {
            self.throwing = THROW;
        }
        if self.throwing > 0 {
            self.throwing -= 1;
            out = out & !DOWN | UP | C;
        }
        if ram.u16(HUNTER) != 1 {
            return if held & Y != 0 { out & !DOWN | UP | A } else { out };
        }
        let does = ram.u16(DOES);
        // In the air, on stairs and in a blow the leap cannot begin, and he keeps his own buttons.
        if fresh & Y != 0 && does <= WALKS {
            (self.leaping, self.low) = (GIVE_UP, 0);
        }
        if self.leaping == 0 {
            return out;
        }
        self.leaping -= 1;
        if does == LEAPS {
            self.leaping = 0;
            return out;
        }
        // He ducks first; B on the same frame as Down would be a plain jump.
        out = out & !(UP | LEFT | RIGHT | A | B) | DOWN;
        self.low = if does == DUCKS && ram.u16(PART) == 0 { self.low + 1 } else { 0 };
        if self.low > LOW { out | B } else { out }
    }
}

impl Hand for Chords {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        let out = self.give(now.m.ram, held);
        self.without = held & !out;
        out & !held
    }

    fn without(&self) -> u32 {
        self.without
    }

    fn cancel(&mut self) {
        *self = Chords::default();
    }

    fn said(&mut self) -> Option<String> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn eric_ducks_before_he_leaps() {
        let mut ram = vec![0; 0x10000];
        ram[SCENE as usize + 1] = PLAY as u8;
        ram[HUNTER as usize + 1] = 1;
        let mut hand = Chords::default();
        assert_eq!(hand.give(&ram, Y | RIGHT), DOWN);
        ram[DOES as usize + 1] = DUCKS as u8;
        let ducks = (0..GIVE_UP).take_while(|_| hand.give(&ram, Y | RIGHT) == DOWN).count();
        assert_eq!(ducks as i32, LOW);
        ram[DOES as usize + 1] = LEAPS as u8;
        assert_eq!(hand.give(&ram, Y | RIGHT), RIGHT);
    }

    #[test]
    fn john_swings_as_long_as_the_button_is_held() {
        let mut ram = vec![0; 0x10000];
        assert_eq!(Chords::default().give(&ram, X | Y | B), B);
        ram[SCENE as usize + 1] = PLAY as u8;
        let mut hand = Chords::default();
        assert_eq!([hand.give(&ram, Y | DOWN), hand.give(&ram, Y), hand.give(&ram, B)], [UP | A, UP | A, B]);
        assert_eq!(hand.give(&ram, X), UP | C);
    }
}
