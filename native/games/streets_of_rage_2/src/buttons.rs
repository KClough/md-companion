// SPDX-License-Identifier: GPL-3.0-only
//! Two moves that need two buttons at once, each on one button, by the game's own buttons:
//!   X  the blow behind the fighter: B and C together.
//!   Y  the forward special: A with the side he faces, or the side the player holds. It has no button until one is given.
//! Player 1 only.

use crate::facts::{scene, PLAYERS, STREET};
use crate::wideview::Tables;
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

/// The bits of the console's pad.
const LEFT: u32 = 1 << 2;
const RIGHT: u32 = 1 << 3;
const B: u32 = 1 << 4;
const C: u32 = 1 << 5;
const A: u32 = 1 << 6;
const Y: u32 = 1 << 9;
const X: u32 = 1 << 10;
const SIDES: u32 = LEFT | RIGHT;
const BLOWS: u32 = A | B | C;
/// Frames the two are held, so that the game reads them on one of its turns.
const HELD: i32 = 4;

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| Tables::of(rom).map(|_| Box::<Chords>::default() as Box<dyn Hand>),
};

#[derive(Default)]
struct Chords {
    before: u32,
    left: i32,
    chord: u32,
    without: u32,
}

impl Chords {
    /// The buttons the game sees when the player holds `held`.
    fn press(&mut self, ram: &[u8], held: u32) -> u32 {
        let fresh = held & !self.before;
        self.before = held;
        let me = PLAYERS[0];
        let plain = held & !(X | Y);
        // From $32 on he is out of the fight.
        if scene(ram) != STREET || !(1..0x32).contains(&ram.u16(me)) {
            self.left = 0;
            return plain;
        }
        if fresh & (X | Y) != 0 {
            let faces = if ram.u8(me + 0x0f) & 1 != 0 { RIGHT } else { LEFT };
            self.chord = match held & SIDES {
                _ if fresh & X != 0 => B | C,
                0 => A | faces,
                sides => A | sides,
            };
            // A button already down has to be seen let go first.
            self.left = HELD + if plain & self.chord & BLOWS != 0 { 2 } else { 0 };
        }
        if self.left == 0 {
            return plain;
        }
        let rest = plain & !(BLOWS | if self.chord & SIDES != 0 { SIDES } else { 0 });
        self.left -= 1;
        if self.left < HELD { rest | self.chord } else { rest }
    }
}

impl Hand for Chords {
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
    fn one_button_gives_two_for_four_frames() {
        let mut ram = vec![0; 0x10000];
        (ram[0xfc03], ram[0xef01]) = (STREET as u8, 2);
        let mut chords = Chords::default();
        let seen: Vec<u32> = (0..6).map(|_| chords.press(&ram, X)).collect();
        assert_eq!(seen, [B | C, B | C, B | C, B | C, 0, 0]);
        // With B already down it is let go for two frames.
        chords.press(&ram, B);
        let seen: Vec<u32> = (0..7).map(|_| chords.press(&ram, X | B)).collect();
        assert_eq!(seen, [0, 0, B | C, B | C, B | C, B | C, B]);
        assert_eq!(chords.press(&ram, 0), 0);
        assert_eq!(chords.press(&ram, Y | RIGHT), A | RIGHT);
    }
}
