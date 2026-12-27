// SPDX-License-Identifier: GPL-3.0-only
//! The game's look, read when the player opens the character screen. Until they do, Start is pressed on a copy of the
//! console that they do not see.

use crate::guide::Screen;
use crate::look::read;
use crate::map::is_loaded;
use mdengine::genesis::{Genesis, Settings};
use mdengine::renderer::Renderer;
use mdpages::ui::Look;
use mdpages::Console;

const START: u32 = 1 << 7;
/// Frames from one look at the console to the next.
const EVERY: u64 = 30;
/// Looks in vain, while an area is loaded, before a copy is asked for.
const MISSES: u32 = 2;
const TRIES: u32 = 3;
/// Frames the copy runs for each of the game's, in all, and with Start held.
const PACE: u32 = 4;
const MOST: u32 = 90;
const PRESS: u32 = 6;
/// From here on it is looked at every ten frames.
const FIRST_LOOK: u32 = 24;

#[derive(Default)]
pub struct Hidden {
    look: Option<Look>,
    /// Read once: taken when the next reading is the same, as colours change while a screen comes or goes.
    first: Option<Look>,
    misses: u32,
    tries: u32,
    waits: bool,
    copy: Option<Box<Genesis<Renderer>>>,
    /// Frames the copy has run.
    ran: u32,
}

impl Hidden {
    pub fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    pub fn wants_copy(&self) -> bool {
        self.waits
    }

    pub fn begin(&mut self, rom: &[u8], state: &[u8]) {
        self.waits = false;
        let mut copy = Box::new(Genesis::new(rom.to_vec(), Settings::default(), Renderer::new()));
        copy.draw = false;
        if copy.load_state(state) {
            (self.copy, self.ran, self.first) = (Some(copy), 0, None);
        }
    }

    /// True when it is the second reading in a row that is the same.
    fn take(&mut self, look: Option<Look>) -> bool {
        let steady = look.is_some() && look == self.first;
        self.first = look;
        if steady {
            self.look = self.first.take();
        }
        steady
    }

    /// `known`: the look is known from an earlier run. The game shows another palette at times, so it is still read.
    pub fn after_frame(&mut self, c: &Console, jumped: bool, known: bool) {
        if jumped {
            (self.copy, self.waits, self.first) = (None, false, None);
        }
        if let Some(copy) = &mut self.copy {
            for _ in 0..PACE {
                copy.set_buttons(0, if self.ran < PRESS { START } else { 0 });
                copy.run_frame();
                self.ran += 1;
                if self.ran < FIRST_LOOK || self.ran % 10 != 0 {
                    continue;
                }
                let look = read(&copy.board.vdp);
                if self.ran >= MOST || look.is_some() && look == self.first {
                    self.take(look);
                    self.copy = None;
                    return;
                }
                self.first = look;
            }
            return;
        }
        if c.frame % EVERY != 0 {
            return;
        }
        if read(c.vdp).is_some() {
            self.take(read(c.vdp));
        } else if !known && self.look.is_none() && self.tries < TRIES && Screen::now(c.ram) == Screen::Field && is_loaded(c.ram, c.rom.len()) {
            self.misses += 1;
            if self.misses >= MISSES {
                (self.misses, self.waits) = (0, true);
                self.tries += 1;
            }
        }
    }
}
