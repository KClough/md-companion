// SPDX-License-Identifier: GPL-3.0-only
//! Watches for a game's look: its font and colours on a screen that the player may not see. Where the player's console does
//! not show it, a headless second console runs from power-on to the first screen that does.

use crate::blind::{self, Blind};
use mdengine::genesis::Genesis;
use mdengine::vdp::Vdp;
use mdpages::ui::Look;
use mdpages::{Console, Kept};

/// Frames from one read of a console to the next.
const EVERY: u64 = 30;
/// Frames of the second console to one of the player's.
const PACE: usize = 4;

/// A run of the second console: for so many frames each these buttons are held (`Genesis::set_buttons`).
pub type Presses = &'static [(u32, u32)];

pub struct LookWatch {
    read: fn(&Vdp) -> Option<Look>,
    look: Option<Look>,
    /// What the player's console and the second one showed when last read. The same twice is taken as steady.
    before: [Option<Look>; 2],
    /// Reads of the player's console that found no font, and the number after which the second one is started.
    misses: u32,
    patience: u32,
    presses: Presses,
    second: Option<Box<Genesis<Blind>>>,
    frames: u32,
    /// There is nothing more for the second console to find.
    done: bool,
}

impl LookWatch {
    /// `read` takes the look from a console that shows it. A look kept from an earlier run makes the second console
    /// unnecessary.
    pub fn new(kept: &Kept, read: fn(&Vdp) -> Option<Look>, patience: u32, presses: Presses) -> LookWatch {
        let done = kept.get("look").is_some();
        LookWatch { read, look: None, before: [None, None], misses: 0, patience, presses, second: None, frames: 0, done }
    }

    pub fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    /// Takes the look a console shows if it is the same as the last time.
    fn sample(&mut self, vdp: &Vdp, which: usize) -> bool {
        let now = (self.read)(vdp);
        let steady = now.is_some() && now == self.before[which];
        if steady && now != self.look {
            self.look.clone_from(&now);
        }
        self.before[which] = now;
        steady
    }

    pub fn after_frame(&mut self, c: &Console) {
        if c.frame % EVERY == 0 && !self.sample(c.vdp, 0) && self.before[0].is_none() {
            self.misses += 1;
        }
        if self.look.is_some() {
            (self.second, self.done) = (None, true);
        }
        if !self.done && self.misses >= self.patience {
            self.run(c.rom);
        }
    }

    fn run(&mut self, rom: &[u8]) {
        let mut second = self.second.take().unwrap_or_else(|| blind::console(rom));
        for _ in 0..PACE {
            let mut until = 0;
            let held = self.presses.iter().find(|(frames, _)| {
                until += frames;
                self.frames < until
            });
            let Some((_, held)) = held else {
                self.done = true;
                return;
            };
            second.set_buttons(0, *held);
            blind::run_frame(&mut second);
            self.frames += 1;
            if self.frames % EVERY as u32 == 0 && self.sample(&second.board.vdp, 1) {
                self.done = true;
                return;
            }
        }
        self.second = Some(second);
    }
}
