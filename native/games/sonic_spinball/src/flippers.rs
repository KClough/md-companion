// SPDX-License-Identifier: GPL-3.0-only
//! The flippers on X and Y as well as on the game's own buttons. The game reads a pad of three buttons and never sees X and Y.

use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

/// The game's own option for its buttons (a byte the interrupt reads at $D3DB4): 0 A left, B right, C both; 1 B both, C right;
/// 2 A both, B left, C right.
const LAYOUT: i32 = 0xf8d7;
/// Buttons, as the bits in which the console's pad has them.
const A: u32 = 1 << 6;
const B: u32 = 1 << 4;
const C: u32 = 1 << 5;
const X: u32 = 1 << 10;
const Y: u32 = 1 << 9;
const LEFT: [u32; 3] = [A, A, B];
const RIGHT: [u32; 3] = [B, C, C];

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |_| Some(Box::new(Flippers)),
};

struct Flippers;

fn flippers(ram: &[u8], held: u32) -> u32 {
    let layout = ram.u8(LAYOUT) as usize % 3;
    let of = |button: u32, flipper: u32| if held & button != 0 { flipper } else { 0 };
    of(X, LEFT[layout]) | of(Y, RIGHT[layout])
}

impl Hand for Flippers {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        flippers(now.m.ram, held)
    }

    fn cancel(&mut self) {}

    fn said(&mut self) -> Option<String> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn x_and_y_follow_the_games_own_option() {
        let mut ram = vec![0; 0x10000];
        let mut with = |layout: u8, held: u32| {
            ram[LAYOUT as usize] = layout;
            flippers(&ram, held)
        };
        assert_eq!([with(0, X), with(0, Y), with(1, X | Y), with(2, X), with(2, B)], [A, B, A | C, B, 0]);
    }
}
