// SPDX-License-Identifier: GPL-3.0-only
//! Calls a beast by the console's own buttons: the monster button opens the game's choosing screen, where the game stands
//! still, up and down go through its five places, and the monster button closes it. Nothing is written to the game.
//! X, Y, Z and Mode, which the game never reads, call a beast each; called again, it goes.

use crate::status::{can_call, in_stage, CHOSEN, NOBODY, ROUNDS};
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

/// What a page asks for: a beast by its number.
pub const CALL: &str = "call";

const UP: u32 = 1 << 0;
const DOWN: u32 = 1 << 1;
const A: u32 = 1 << 6;
const C: u32 = 1 << 5;
const START: u32 = 1 << 7;
/// X, Y, Z and Mode, a beast each in the game's order.
const CALLS: [u32; 4] = [1 << 10, 1 << 9, 1 << 8, 1 << 11];
const EXTRA: u32 = CALLS[0] | CALLS[1] | CALLS[2] | CALLS[3];
/// What would lead the choosing screen astray while a beast is being called.
const KEPT_BACK: u32 = UP | DOWN | A | C | START;
/// The monster button in each of the game's four layouts ($263A).
const LAYOUT: i32 = 0x04ce;
const MONSTER: [u32; 4] = [A, C, C, A];
/// The stage counts its rounds; so long without one, and the choosing screen is up.
const STILL: i32 = 6;
/// Frames a button stays up before the next one, longer than the game takes to turn to the next place.
const REST: i32 = 12;
const GIVE_UP: i32 = 90;

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |_| Some(Box::<Caller>::default() as Box<dyn Hand>),
};

#[derive(Default, PartialEq)]
enum Step {
    #[default]
    Idle,
    Open,
    Turn,
    Close,
}

#[derive(Default)]
struct Caller {
    step: Step,
    target: i32,
    waited: i32,
    rest: i32,
    still: i32,
    round: i32,
    place: i32,
    /// The beast a page asked for.
    asked: Option<i32>,
    held: u32,
    without: u32,
}

impl Caller {
    /// Asks for a beast; for the one that is out: sends it away. A fallen one, or no stage: nothing.
    fn ask(&mut self, ram: &[u8], place: i32) {
        let chosen = ram.u8(CHOSEN);
        if self.step != Step::Idle || !in_stage(ram) || chosen > NOBODY {
            return;
        }
        let target = if place == chosen { NOBODY } else { place };
        if (0..=NOBODY).contains(&target) && can_call(ram, target) {
            self.target = target;
            self.go(Step::Open);
        }
    }

    fn go(&mut self, step: Step) {
        self.step = step;
        (self.waited, self.rest, self.still) = (0, 0, 0);
    }

    fn stop(&mut self) -> u32 {
        self.go(Step::Idle);
        0
    }

    /// Once for every frame: the buttons to press in it.
    fn pad(&mut self, ram: &[u8]) -> u32 {
        if self.step == Step::Idle {
            return 0;
        }
        let running = ram.u8(ROUNDS) != self.round;
        self.round = ram.u8(ROUNDS);
        self.still = if running { 0 } else { self.still + 1 };
        self.waited += 1;
        if self.waited > GIVE_UP {
            return self.stop();
        }
        let monster = MONSTER[(ram.u16(LAYOUT) & 3) as usize];
        match self.step {
            Step::Open => {
                if self.still < STILL {
                    return monster;
                }
                self.place = ram.u8(CHOSEN);
                self.go(Step::Turn);
                0
            }
            Step::Turn => {
                // The stage goes on: the screen was closed by the player, or never opened.
                if running {
                    return self.stop();
                }
                if ram.u8(CHOSEN) != self.place {
                    self.place = ram.u8(CHOSEN);
                    self.waited = 0;
                    self.rest = REST;
                }
                if self.rest > 0 {
                    self.rest -= 1;
                    0
                } else if self.place != self.target {
                    if (self.target - self.place + 5) % 5 <= 2 { DOWN } else { UP }
                } else {
                    self.go(Step::Close);
                    0
                }
            }
            _ if running && self.waited > 1 => self.stop(),
            _ if self.waited > REST && self.waited <= REST + 4 => monster,
            _ => 0,
        }
    }
}

impl Hand for Caller {
    fn touch(&mut self, _now: &Moment, touch: Touch) -> bool {
        let Touch::Press { what: CALL, numbers: [beast, _] } = touch else { return false };
        self.asked = Some(beast);
        true
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        let ram = now.m.ram;
        let pressed = held & EXTRA & !self.held;
        self.held = held & EXTRA;
        if let Some(beast) = CALLS.iter().position(|bit| pressed & bit != 0) {
            self.ask(ram, beast as i32);
        }
        if let Some(beast) = self.asked.take() {
            self.ask(ram, beast);
        }
        let own = self.pad(ram);
        self.without = EXTRA | if self.step == Step::Idle { 0 } else { KEPT_BACK };
        own
    }

    fn without(&self) -> u32 {
        self.without
    }

    fn cancel(&mut self) {
        *self = Caller::default();
    }

    fn said(&mut self) -> Option<String> {
        None
    }

    fn busy(&self) -> bool {
        self.step != Step::Idle || self.asked.is_some()
    }
}
