// SPDX-License-Identifier: GPL-3.0-only
//! What a tap or a shoulder button asks for, done by the game's own buttons, one frame at a time: another human, an action
//! of the bar, the strength of a throw or a jump.
//!
//! How the game takes them: once a pass, most often a frame, it reads the pad, and a button counts when it goes down. A takes
//! the human before this one in its list, C the next action, B does it. So a press is held until the game shows it saw it,
//! and let go until it saw that too.

use crate::level::*;

const UP: u32 = 1;
const DOWN: u32 = 2;
const LEFT: u32 = 4;
const RIGHT: u32 = 8;

/// A button the orders press, with the bit under which the game keeps it.
#[derive(Clone, Copy, PartialEq)]
pub struct Button {
    pub mask: u32,
    seen: i32,
}

pub const A: Button = Button { mask: 1 << 6, seen: 0x40 };
const B: Button = Button { mask: 1 << 4, seen: 0x10 };
const C: Button = Button { mask: 1 << 5, seen: 0x20 };
pub const START: Button = Button { mask: 1 << 7, seen: 0x80 };

/// A jump has sixteen lengths, a throw four; the game counts four for every frame B is down.
pub const JUMPS: i32 = 16;
pub const THROWS: i32 = 4;
const FULL: i32 = 0x100;
/// Frames the game gets to show what a press did.
const WAIT: u32 = 6;

#[derive(Clone, Copy)]
pub enum Order {
    Human(i32),
    /// The next human or action, or the one before: 1 or -1.
    Step { human: bool, way: i32 },
    Do(i32),
    /// Throws or jumps as hard as this, from 0.
    Go(i32),
    Aim(i32),
    /// Ends an aim, a wave or a ladder.
    Stop,
    /// A row of the box over a pause, or of the title's menu.
    Row(i32),
    Press(Button),
}

fn nothing(action: i32) -> &'static str {
    match action {
        action::LADDER => "No room to stand still here.",
        action::PICK => "Nothing to pick up here.",
        action::THROW => "No room to throw here.",
        action::JUMP => "No room to jump here.",
        action::LOWER => "The rope can't go down here.",
        _ => "",
    }
}

fn why(me: &Human, action: i32) -> &'static str {
    if me.doing > doing::STANDING && me.doing != doing::RIDING {
        "Not while this one is busy."
    } else if action == action::BURN && holds_torch(me) {
        "No bush to burn here."
    } else if action >= action::BURN {
        "Another human must stand by the witch doctor."
    } else {
        nothing(action)
    }
}

#[derive(Default)]
pub struct Orders {
    order: Option<Order>,
    age: u32,
    presses: usize,
    /// Frames since the button that does it went down, 0 before.
    since: u32,
    /// What showed before that: doing, holds, list and x.
    before: [i32; 4],
    /// The side each human last looked to, for one who faces the player.
    faced: [i32; MOST_HUMANS as usize],
    note: &'static str,
}

impl Orders {
    pub fn busy(&self) -> bool {
        self.order.is_some()
    }

    pub fn take_note(&mut self) -> Option<&'static str> {
        Some(std::mem::take(&mut self.note)).filter(|note| !note.is_empty())
    }

    pub fn cancel(&mut self) {
        self.order = None;
    }

    pub fn ask(&mut self, order: Order) {
        self.order = Some(order);
        (self.age, self.presses, self.since) = (0, 0, 0);
    }

    fn done(&mut self, note: &'static str) -> u32 {
        if !note.is_empty() {
            self.note = note;
        }
        self.order = None;
        0
    }

    /// The button for one frame, once the game saw it let go; else 0.
    fn press(&mut self, ram: &[u8], button: Button) -> u32 {
        if held(ram) & button.seen != 0 {
            return 0;
        }
        self.presses += 1;
        button.mask
    }

    /// The buttons for the frame that follows. `mine` are buttons of the player's own, which end the order.
    pub fn frame(&mut self, ram: &[u8], mine: u32) -> u32 {
        let playing = in_play(ram);
        let me = if playing { human(ram, chosen(ram)) } else { None };
        if let Some(me) = me.filter(|me| me.doing <= doing::LEFT) {
            self.faced[me.at as usize] = me.doing;
        }
        let Some(order) = self.order else { return 0 };
        // The longest is the whole length of a jump, about a second.
        self.age += 1;
        if mine != 0 || self.age > 200 {
            return self.done("");
        }
        match order {
            Order::Row(row) => return self.row(ram, row),
            // Outside a level the game keeps no list of what it saw: down for some frames, then up.
            Order::Press(button) => return if self.age <= 5 { button.mask } else { self.done("") },
            _ if !playing => return self.done(""),
            Order::Human(at) => return self.human(ram, at),
            Order::Step { human, way } => return self.step(ram, human, way),
            _ => {}
        }
        let Some(me) = me else { return self.done("") };
        match order {
            Order::Do(action) => self.act(ram, &me, action),
            Order::Go(power) => self.go(ram, &me, power),
            Order::Aim(to) if throwing(me.doing) => self.aim(ram, &me, to),
            Order::Stop if throwing(me.doing) || jumping(me.doing) || waving(me.doing) || supporting(me.doing) => {
                // A supporter stands up when told to go; the others when told to look at the player.
                if supporting(me.doing) {
                    self.side(me.at)
                } else if charging(ram) {
                    DOWN | B.mask
                } else {
                    DOWN
                }
            }
            _ => self.done(""),
        }
    }

    fn human(&mut self, ram: &[u8], at: i32) -> u32 {
        if chosen(ram) == at || !human(ram, at).is_some_and(|to| to.doing != doing::TRAPPED) {
            return self.done("");
        }
        if charging(ram) {
            return self.done("Let go of the throw or jump first.");
        }
        if self.presses > 12 {
            return self.done("");
        }
        self.press(ram, A)
    }

    fn step(&mut self, ram: &[u8], of_humans: bool, way: i32) -> u32 {
        if !of_humans {
            let Some(up) = bar(ram).filter(|up| up.actions.len() >= 2) else { return self.done("") };
            // The one before is every other one after.
            let more = if way > 0 { 1 } else { up.actions.len() - 1 };
            return if self.presses >= more { self.done("") } else { self.press(ram, C) };
        }
        let all: Vec<i32> = humans(ram).filter(|h| h.doing != doing::TRAPPED).map(|h| h.at).collect();
        match all.iter().position(|&at| at == chosen(ram)) {
            Some(now) if all.len() >= 2 => {
                let to = all[(now as i32 + way).rem_euclid(all.len() as i32) as usize];
                self.ask(Order::Human(to));
                self.human(ram, to)
            }
            _ => self.done(""),
        }
    }

    fn side(&self, at: i32) -> u32 {
        if self.faced[at as usize] == doing::LEFT {
            LEFT
        } else {
            RIGHT
        }
    }

    fn act(&mut self, ram: &[u8], me: &Human, action: i32) -> u32 {
        let up = bar(ram);
        let place = up.as_ref().and_then(|up| up.actions.iter().position(|&a| a == action));
        let shown = [me.doing, me.holds, up.as_ref().map_or(0, |up| up.list), me.x];
        if self.since > 0 {
            // Done as soon as anything shows; the human's own step to a side is no answer.
            if shown != self.before {
                return self.done("");
            }
            self.since += 1;
            return if self.since > WAIT { self.done(nothing(action)) } else { 0 };
        }
        let (Some(up), Some(place)) = (up, place) else { return self.done("") };
        if (action == action::WAVE && waving(me.doing)) || (action == action::LADDER && supporting(me.doing)) {
            self.ask(Order::Stop);
            return 0;
        }
        if !can_do(ram, action) {
            return self.done(why(me, action));
        }
        if up.at != place {
            return if self.presses > 8 { self.done("") } else { self.press(ram, C) };
        }
        // What needs a side to face does nothing for a human who looks at the player.
        let sideways = matches!(action, action::THROW | action::JUMP | action::WAVE | action::LOWER)
            || (action == action::BURN && holds_torch(me));
        if sideways && me.doing == doing::STANDING {
            return self.side(me.at);
        }
        if held(ram) & 0x1f != 0 {
            return 0;
        }
        (self.before, self.since) = (shown, 1);
        self.press(ram, B)
    }

    fn go(&mut self, ram: &[u8], me: &Human, power: i32) -> u32 {
        let steps = if throwing(me.doing) {
            THROWS
        } else if jumping(me.doing) {
            JUMPS
        } else {
            return self.done("");
        };
        // The middle of a step, so that a frame more or less is the same to the game.
        let each = FULL / steps;
        let enough = power.clamp(0, steps - 1) * each + each / 2;
        if charging(ram) && strength(ram) >= enough {
            return self.done("");
        }
        if !charging(ram) && self.presses == 0 && held(ram) & B.seen != 0 {
            return 0;
        }
        self.presses += 1;
        B.mask
    }

    fn aim(&mut self, ram: &[u8], me: &Human, to: i32) -> u32 {
        if charging(ram) || tilt(ram) == to {
            return self.done("");
        }
        // Leaning back aims higher: the way the human does not face.
        let back = if me.doing == 0x12 { LEFT } else { RIGHT };
        if tilt(ram) < to {
            back
        } else {
            back ^ LEFT ^ RIGHT
        }
    }

    fn row(&mut self, ram: &[u8], row: i32) -> u32 {
        if let Some(title) = title_row(ram) {
            let d = row * 16 + 8 - title;
            if d.abs() > 5 {
                return if d < 0 { UP } else { DOWN };
            }
            self.presses += 1;
            return if self.presses <= 5 { A.mask } else { self.done("") };
        }
        let Some(up) = menu(ram) else { return self.done("") };
        if self.since > 0 {
            self.since += 1;
            return if self.since > WAIT { self.done("") } else { A.mask };
        }
        if up.row == row || self.age > 120 {
            // The button must be up again first, or the box would take the same press twice.
            self.since = 1;
            return A.mask;
        }
        // One row for each push, with a rest between.
        match self.age % 24 < 4 {
            true if row < up.row => UP,
            true => DOWN,
            false => 0,
        }
    }
}
