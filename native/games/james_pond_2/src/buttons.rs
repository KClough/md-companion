// SPDX-License-Identifier: GPL-3.0-only
//! The right stick looks round and one more button stretches, both by the game's own buttons. Standing still, Down and the
//! stretching button together move the picture down, and with Left or Right to that side as well ($2E10); the stick holds
//! them. While the player walks, jumps, stretches or drives, the stick does nothing.

use crate::level::{level_size, same_code};
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

/// As `Genesis::set_buttons` takes them.
const DOWN: u32 = 1 << 1;
const LEFT: u32 = 1 << 2;
const RIGHT: u32 = 1 << 3;
const B: u32 = 1 << 4;
const C: u32 = 1 << 5;
const A: u32 = 1 << 6;
const X: u32 = 1 << 10;
/// The choice made for the buttons in the game's hidden menu, and a button that stretches in each ($828).
const LAYOUT: i32 = 0xb4f2;
const STRETCH: [u32; 4] = [C, A, C, C];
/// Speed sideways and up or down; how far the player is stretched; what they drive or wear; flying; bit 1: on the ground.
const SPEED: i32 = 0xb424;
const FALL: i32 = 0xb428;
const LONG: i32 = 0xb434;
const DRIVES: i32 = 0xb482;
const FLIES: [i32; 2] = [0xb472, 0xb47a];
const TOUCHES: i32 = 0xb41b;
const PUSHED: f32 = 0.4;

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| same_code(rom).then(|| Box::<Look>::default() as Box<dyn Hand>),
};

/// Standing still on the ground, as the game asks before it looks round.
fn stands(ram: &[u8]) -> bool {
    level_size(ram).is_some()
        && ram.u8(TOUCHES) & 2 != 0
        && ram.u32(SPEED) == 0
        && ram.u32(FALL) == 0
        && ram.u16(LONG) == 0
        && ram.u16(DRIVES) == 0
        && FLIES.iter().all(|&at| ram.u8(at) == 0)
}

#[derive(Default)]
struct Look {
    stick: [f32; 2],
}

impl Hand for Look {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn right_stick(&mut self, at: [f32; 2]) {
        self.stick = at;
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        let ram = now.m.ram;
        let stretch = STRETCH[(ram.u8(LAYOUT) & 3) as usize];
        if held & X != 0 {
            return stretch;
        }
        let [x, y] = self.stick;
        let pushed = x.abs().max(y) >= PUSHED && y >= -PUSHED;
        if held & (1 | DOWN | LEFT | RIGHT | A | B | C) != 0 || !pushed || !stands(ram) {
            return 0;
        }
        DOWN | stretch | if x <= -PUSHED { LEFT } else if x >= PUSHED { RIGHT } else { 0 }
    }

    /// The game reads three buttons only: the fourth is this hand's.
    fn without(&self) -> u32 {
        X
    }

    fn cancel(&mut self) {
        self.stick = [0.0, 0.0];
    }

    fn said(&mut self) -> Option<String> {
        None
    }
}
