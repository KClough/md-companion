// SPDX-License-Identifier: GPL-3.0-only
//! Which of the screens the player is on: no picture is read. The game waits for a button deep inside the routine that
//! drew the screen, so the innermost of the calls below still on the 68000's stack names it. The pages and the wider
//! picture are not given the processor, so a hand that presses nothing reads the stack for them every frame.

use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;
use std::sync::atomic::{AtomicU8, Ordering};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Screen {
    #[default]
    Other,
    Gym,
    Market,
    Manager,
    Fixture,
    Table,
    Match,
}

const ALL: [Screen; 7] =
    [Screen::Other, Screen::Gym, Screen::Market, Screen::Manager, Screen::Fixture, Screen::Table, Screen::Match];

impl Screen {
    pub fn name(self) -> &'static str {
        ["", "gym", "market", "manager", "fixture", "table", "match"][self as usize]
    }
}

/// The screen at this frame, and the one that has stood a while, for the pages.
static NOW: AtomicU8 = AtomicU8::new(0);
static STANDING: AtomicU8 = AtomicU8::new(0);
/// Frames between two looks for the screen that stands.
const EVERY: u32 = 6;

pub fn now() -> Screen {
    ALL[usize::from(NOW.load(Ordering::Relaxed))]
}
pub fn standing() -> Screen {
    ALL[usize::from(STANDING.load(Ordering::Relaxed))]
}

/// Where each call goes back to: the gym from the manager's page, the knockout and the two-player games; the next fixture
/// before a match and on the manager's button; the week's results and the tables.
fn call(back: i32) -> Option<Screen> {
    Some(match back {
        0x5fa4 | 0x52e4 | 0x369a | 0x3722 => Screen::Gym,
        0x5fbe => Screen::Market,
        0x3cce => Screen::Manager,
        0x3cca | 0x52e0 | 0x5fce | 0x5fe2 | 0x5fec => Screen::Fixture,
        0x3f5e | 0x3e8e | 0x3ebe | 0x5f96 => Screen::Table,
        0x3ce2 | 0x30f8 | 0x3308 | 0x3418 | 0x3474 | 0x52ee => Screen::Match,
        _ => return None,
    })
}

pub fn screen_of(ram: &[u8], stack: u32) -> Screen {
    if (stack & 0xff_ffff) >> 16 != 0xff {
        return Screen::Other;
    }
    (((stack & 0xfffe) as i32)..0xfffe)
        .step_by(2)
        .filter(|&at| ram.u16(at) == 0)
        .find_map(|at| call(ram.u16(at + 2)))
        .unwrap_or_default()
}

#[derive(Default)]
struct Watch {
    frames: u32,
    last: Option<Screen>,
}

impl Hand for Watch {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }
    fn frame(&mut self, moment: &Moment, _held: u32, _changes: &mut Vec<Change>) -> u32 {
        let now = screen_of(&moment.m.ram[..], moment.cpu.r[15]);
        NOW.store(now as u8, Ordering::Relaxed);
        self.frames += 1;
        if self.frames % EVERY == 0 {
            // Twice the same: the screen stands.
            if self.last == Some(now) {
                STANDING.store(now as u8, Ordering::Relaxed);
            }
            self.last = Some(now);
        }
        0
    }
    fn without(&self) -> u32 {
        0
    }
    fn cancel(&mut self) {}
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
    open: |_| Some(Box::new(Watch::default())),
};
