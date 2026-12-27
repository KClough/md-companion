// SPDX-License-Identifier: GPL-3.0-only
//! A tap on an item slot holds that slot's button, X, Y or Z, for a moment.

use crate::pages::ITEM;
use shared::touch::{Change, Hand, Hands, Moment, Touch};

/// X, Y and Z in the console's order of buttons.
const SLOTS: [u32; 3] = [1 << 10, 1 << 9, 1 << 8];
/// Long enough for the game, short enough to feel like a tap.
const FRAMES: u32 = 6;

#[derive(Default)]
struct Items {
    held: u32,
    frames: u32,
}

impl Hand for Items {
    fn touch(&mut self, _now: &Moment, touch: Touch) -> bool {
        let Touch::Press { what: ITEM, numbers: [slot, _] } = touch else { return false };
        let Some(&button) = SLOTS.get(slot as usize) else { return false };
        (self.held, self.frames) = (button, FRAMES);
        true
    }

    fn frame(&mut self, _now: &Moment, _held: u32, _changes: &mut Vec<Change>) -> u32 {
        if self.frames == 0 {
            return 0;
        }
        self.frames -= 1;
        self.held
    }

    fn cancel(&mut self) {
        self.frames = 0;
    }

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
    open: |_| Some(Box::<Items>::default()),
};
