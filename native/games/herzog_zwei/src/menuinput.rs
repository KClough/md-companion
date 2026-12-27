// SPDX-License-Identifier: GPL-3.0-only
//! Taps on the battlefield, and what the Map and Buy pages ask of the game: `touch` carries them out with the pad. The
//! option is for taps on the picture alone, off by default as on the console, but on by default on a touch screen.

use crate::panels::{in_battle, CAMERA};
use crate::touch::{mech, Buyer, Errand, Pilot, Way};
use crate::wideview::STRIP_LINES;
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;
use std::collections::VecDeque;
use widescreen::Spot;

/// What the pages press: to lift an own unit at a world place, to put the carried one down there, and to buy a unit (type,
/// order). A flight is a tap on the map (`Touch::Map`).
pub const LIFT: &str = "lift";
pub const DROP: &str = "drop";
pub const BUY: &str = "buy";

#[derive(Default)]
struct HzHand {
    way: Way,
    /// A page asked for it.
    page: bool,
    said: VecDeque<String>,
}

impl HzHand {
    fn tap(&mut self, ram: &[u8], Spot { x, y, display }: Spot) -> bool {
        if display || !in_battle(ram) {
            return false;
        }
        let me = mech(ram);
        if me.menu || me.destroyed {
            self.said.push_back(if me.menu { "Close the order menu (C) first." } else { "Your mech is down." }.into());
            return false;
        }
        // The picture's top left is the camera less the strip.
        let (x, y) = (ram.u16(CAMERA) + x, ram.u16(CAMERA + 2) - STRIP_LINES + y);
        (self.way, self.page) = (Way::Flies(Pilot::new(Errand::Fly, x, y)), false);
        true
    }

    fn asked(&mut self, ram: &[u8], what: &str, [a, b]: [i32; 2]) -> bool {
        if !in_battle(ram) {
            self.said.push_back("Not now: no battle.".into());
            return false;
        }
        self.page = true;
        self.way = match what {
            BUY => Way::Buys(Buyer::new(a, b)),
            DROP => Way::Flies(Pilot::new(Errand::Drop, a, b)),
            LIFT => match Pilot::lift(ram, a, b) {
                Some(pilot) => Way::Flies(pilot),
                None => {
                    self.said.push_back("Nothing of yours to lift there: tap one of your units.".into());
                    Way::None
                }
            },
            _ => Way::Flies(Pilot::new(Errand::Fly, a, b)),
        };
        !self.way.is_none()
    }
}

impl Hand for HzHand {
    fn touch(&mut self, now: &Moment, touch: Touch) -> bool {
        match touch {
            Touch::Tap(spot) => self.tap(now.m.ram, spot),
            Touch::Map { x, y } => self.asked(now.m.ram, "", [x, y]),
            Touch::Press { what, numbers } => self.asked(now.m.ram, what, numbers),
            _ => false,
        }
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        let (buttons, said) = self.way.pad(now.m.ram, held);
        self.said.extend(said);
        buttons
    }

    fn cancel(&mut self) {
        self.way = Way::None;
    }

    fn said(&mut self) -> Option<String> {
        self.said.pop_front()
    }

    fn busy(&self) -> bool {
        self.page && !self.way.is_none()
    }
}

pub static HANDS: Hands = Hands {
    label: "Tap to fly here",
    hint: "On: a click or tap on the battlefield flies your jet there by the pad (it takes off first if it stands); any pad press takes over. Off: as on the console. On by default on a touch screen.",
    controls: "Tap to fly here (Controls page; on by default on a touch screen, off elsewhere): a click or tap on the battlefield flies your jet there with the game's own steering, taking off first if your mech stands as a robot, and lets go once there. Any press on the pad takes over at once. The Map panel does the same for a tap on the whole battlefield, and can lift or drop a unit where you tap; the Buy panel orders units through the game's own menu.",
    on_with_touch: true,
    changes: &[],
    open: |_rom| Some(Box::<HzHand>::default()),
};
