// SPDX-License-Identifier: GPL-3.0-only
//! The human before and the next one, the action before and the next one, on buttons the game never asks for; and taps: on
//! a human, on a picture of the bar, on the rows of the title and of a pause, on any other page to go on, and on what the
//! page offers. All of it by the game's own buttons. The game knows one button for each, one way round only; the other way
//! is that button as often as it takes.

use crate::level::*;
use crate::orders::{Order, Orders, A, START};
use shared::touch::{Change, Hand, Hands, Moment, Touch};

/// X, Y, Z and Mode: the human before and the next one, the action before and the next one.
const STEPS: [(u32, bool, i32); 4] = [(1 << 10, true, -1), (1 << 9, true, 1), (1 << 8, false, -1), (1 << 11, false, 1)];
const OWN: u32 = 0xf << 8;
/// The buttons of the game's own that end a step begun with a shoulder button. Walking on is fine.
const TAKES: u32 = 0xf << 4;
/// How far from a human's middle a finger may land, in the game's pixels.
const REACH: i32 = 20;
/// The bar's pictures: how far apart they are, and what one more adds to the width of them all.
const PICTURE_STEP: i32 = 37;
const PICTURE_WIDTH: i32 = 35;

/// What the page asks for.
pub const HUMAN: &str = "human";
pub const DO: &str = "do";
pub const GO: &str = "go";
pub const AIM: &str = "aim";
pub const STOP: &str = "stop";

pub static HANDS: Hands = Hands {
    label: "Tap a human to play them",
    hint: "Tap a human to take over that one. Tap a picture on the bar to do that action. Any button of yours comes first.",
    controls: "Tap a human to take over that one, however many stand between. Tap a picture on the bar to do it at once: the game's own choosing with C and doing with B are pressed for you. Tap the rows of the title and of a pause to choose them, and any other page to go on. The second screen has the whole level and larger buttons.",
    on_with_touch: true,
    changes: &[],
    open: |_| Some(Box::new(Taps::default())),
};

/// The human a finger meant at a place of the level: the nearest within reach.
fn meant(ram: &[u8], x: i32, y: i32) -> Option<Human> {
    let far = |h: &Human| (x - h.x - 8).pow(2) + (y - h.y - 12).pow(2);
    humans(ram).filter(|h| far(h) <= REACH * REACH).min_by_key(far)
}

/// The place on the bar under a finger, of so many.
fn bar_place(count: i32, x: i32) -> Option<usize> {
    let middle = ((VIEW_W - (count * PICTURE_WIDTH - 12)) >> 1) + 14;
    let place = (x - middle + PICTURE_STEP / 2).div_euclid(PICTURE_STEP);
    (0..count).contains(&place).then_some(place as usize)
}

/// What a tap at a place of the console's picture asks for.
fn tapped(ram: &[u8], x: i32, y: i32) -> Option<Order> {
    if !(0..224).contains(&y) {
        return None;
    }
    if title_row(ram).is_some() {
        // Five rows of 16 lines, the first around line 137.
        let row = (y - 137 + 8).div_euclid(16);
        return (0..5).contains(&row).then_some(Order::Row(row));
    }
    if let Some(up) = menu(ram) {
        if up.rows == 0 {
            return Some(Order::Press(A));
        }
        let row = (y - up.top).div_euclid(16);
        return (0..up.rows).contains(&row).then_some(Order::Row(row));
    }
    // The password's wheel of letters is left to the pad: any button there takes a letter.
    if dialling(ram) {
        return None;
    }
    if !in_level(ram) {
        return Some(Order::Press(START));
    }
    if !in_play(ram) {
        return None;
    }
    if y >= VIEW_H {
        let list = bar(ram)?;
        return Some(Order::Do(list.actions[bar_place(list.actions.len() as i32, x)?]));
    }
    let [left, top] = view(ram);
    meant(ram, x + left, y + top).map(|one| Order::Human(one.at))
}

#[derive(Default)]
struct Taps {
    orders: Orders,
    /// The order under way came from a shoulder button, not from a finger.
    stepping: bool,
    was: u32,
    trapped: bool,
}

impl Taps {
    fn ask(&mut self, order: Order) {
        self.stepping = matches!(order, Order::Step { .. });
        self.orders.ask(order);
    }
}

impl Hand for Taps {
    fn touch(&mut self, now: &Moment, touch: Touch) -> bool {
        let ram = now.m.ram;
        let order = match touch {
            Touch::Tap(spot) => tapped(ram, spot.x, spot.y),
            Touch::Press { what: HUMAN, numbers: [at, _] } => Some(Order::Human(at)),
            Touch::Press { what: DO, numbers: [action, _] } => Some(Order::Do(action)),
            Touch::Press { what: GO, numbers: [power, _] } => Some(Order::Go(power)),
            Touch::Press { what: AIM, numbers: [tilt, _] } => Some(Order::Aim(tilt)),
            Touch::Press { what: STOP, .. } => Some(Order::Stop),
            _ => None,
        };
        let Some(order) = order else { return false };
        if let Order::Human(at) = order {
            if human(ram, at).is_some_and(|one| one.doing == doing::TRAPPED) {
                self.trapped = true;
                return true;
            }
        }
        self.ask(order);
        true
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        let ram = now.m.ram;
        let fresh = held & !self.was;
        self.was = held;
        if in_play(ram) {
            for (button, human, way) in STEPS {
                if fresh & button != 0 {
                    self.ask(Order::Step { human, way });
                }
            }
        }
        let mine = held & !OWN & if self.stepping { TAKES } else { !0 };
        self.orders.frame(ram, mine)
    }

    fn without(&self) -> u32 {
        OWN
    }

    fn cancel(&mut self) {
        self.orders.cancel();
        self.was = 0;
    }

    fn said(&mut self) -> Option<String> {
        if std::mem::take(&mut self.trapped) {
            return Some("This one is trapped: walk another human there.".to_string());
        }
        self.orders.take_note().map(str::to_string)
    }

    fn busy(&self) -> bool {
        self.orders.busy()
    }
}
