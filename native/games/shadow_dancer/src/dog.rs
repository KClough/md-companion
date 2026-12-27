// SPDX-License-Identifier: GPL-3.0-only
//! The dog on a button of its own, X. On the console the attack button is held until the collar at the bottom of the screen
//! is full, about 40 frames, and the dog goes when it is let go. X does that with one press: it holds the attack button and
//! lets go once the game says that the dog is ready. Held longer, the dog waits, as with the attack button.

use crate::map::same_code;
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

/// The bits of the console's pad.
const B: u32 = 1 << 4;
const C: u32 = 1 << 5;
const A: u32 = 1 << 6;
const X: u32 = 1 << 10;
/// The attack button, by the control type chosen in the game's options.
const ATTACK: [u32; 4] = [B, C, A, B];
const TYPE: i32 = 0xca4;
/// 3 while a stage is shown.
const SHOWN: i32 = 0xcb0;
/// Not 0 where the dog does not come along.
const NO_DOG: i32 = 0x1026;
/// 9 once letting go sends the dog.
const READY: i32 = 0x1397;
/// Given up after this many frames: the dog is held, or the player is.
const GIVE_UP: i32 = 120;

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| same_code(rom).then(|| Box::<Dog>::default() as Box<dyn Hand>),
};

#[derive(Default)]
struct Dog {
    held: bool,
    /// Frames the attack button has been held for the player; 0 while it is not.
    frames: i32,
    without: u32,
}

impl Dog {
    /// The buttons the game sees when the player holds `held`.
    fn press(&mut self, ram: &[u8], held: u32) -> u32 {
        let asked = held & X != 0;
        let fresh = asked && !std::mem::replace(&mut self.held, asked);
        let held = held & !X;
        if ram.u8(SHOWN) & 3 != 3 || ram.u8(NO_DOG) != 0 {
            self.frames = 0;
            return held;
        }
        if fresh {
            self.frames = 1;
        }
        if self.frames == 0 {
            return held;
        }
        let attack = ATTACK[(ram.u8(TYPE) & 3) as usize];
        if !asked && (ram.u8(READY) == 9 || self.frames > GIVE_UP) {
            self.frames = 0;
            return held & !attack;
        }
        self.frames += 1;
        held | attack
    }
}

impl Hand for Dog {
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
        *self = Dog::default();
    }

    fn said(&mut self) -> Option<String> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_press_holds_attack_until_the_dog_is_ready() {
        let mut ram = vec![0; 0x10000];
        ram[SHOWN as usize] = 3;
        let mut dog = Dog::default();
        assert_eq!([dog.press(&ram, X), dog.press(&ram, 0), dog.press(&ram, 0)], [B, B, B]);
        ram[READY as usize] = 9;
        assert_eq!([dog.press(&ram, 0), dog.press(&ram, 0)], [0, 0]);
    }
}
