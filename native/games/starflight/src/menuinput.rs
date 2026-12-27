// SPDX-License-Identifier: GPL-3.0-only
//! A click or a tap on an entry of the game's own menus, the keys 1 to 9 for it, and amounts and names from a keyboard. All
//! of it becomes the presses a player would make, one at a time: each button is held until the game shows that it has seen
//! it, and let go until the game has seen that too. At anything unexpected the presses end, and the choosing button is not
//! pressed.

use crate::addresses::{addresses_of, Addresses};
use crate::amounts::{self, Amounts};
use crate::menus::{Menu, Menus, Model};
use crate::names;
use crate::orders::{A, C, CREW_ROWS, DOWN, LEFT, RIGHT, UP};
use shared::nameentry::Prompt;
use shared::touch::{Change, Hand, Hands, Moment, Touch, BACKSPACE, ENTER};
use std::collections::{HashMap, VecDeque};
use widescreen::Spot;

/// The most frames for the game: to see that nothing is held, to answer a button, to see it let go, and to draw while its
/// menu cannot be read.
const CLEAR: i32 = 40;
const HOLD: i32 = 45;
const RELEASE: i32 = 20;
const BLIND: i32 = 30;
/// The most frames for the list of stations to open.
const OPEN: i32 = 150;
/// Frames that a tap or a key waits for a busy game to show a menu.
const KEPT: i32 = 120;

/// The entry lit after a press; the same one when it does not move.
fn step(model: &Model, count: usize, at: usize, button: u32) -> usize {
    match model {
        Model::List { wraps } => match button {
            UP if at > 0 => at - 1,
            UP if *wraps => count - 1,
            DOWN if at + 1 < count => at + 1,
            DOWN if *wraps => 0,
            _ => at,
        },
        Model::Buttons { columns, upright, off } => {
            let usable = |n: &usize| !off[*n];
            // Round the ends for steps of one; without a button that way the light stays.
            let along = |by: usize| (1..=count).map(|n| (at + n * by) % count).find(usable).unwrap_or(at);
            let across = |by: i32| {
                let places = (1..=count as i32).map(|n| at as i32 + n * by).take_while(|&n| (0..count as i32).contains(&n));
                places.map(|n| n as usize).find(usable).unwrap_or(at)
            };
            let (back, on) = if *upright { (UP, DOWN) } else { (LEFT, RIGHT) };
            match button {
                b if b == back => along(count - 1),
                b if b == on => along(1),
                UP if !upright && *columns > 0 => across(-columns),
                DOWN if !upright && *columns > 0 => across(*columns),
                _ => at,
            }
        }
    }
}

/// The first press of the shortest way to an entry: `Some(None)` when it is lit, none when it cannot be reached.
fn way(menu: &Menu, to: usize) -> Option<Option<u32>> {
    let count = menu.entries.len();
    if to >= count || matches!(&menu.model, Model::Buttons { off, .. } if off[to]) {
        return None;
    }
    let mut first: HashMap<usize, Option<u32>> = HashMap::from([(menu.index, None)]);
    let mut queue = VecDeque::from([menu.index]);
    while let Some(at) = queue.pop_front() {
        if at == to {
            return first.get(&at).copied();
        }
        for button in [RIGHT, LEFT, DOWN, UP] {
            let next = step(&menu.model, count, at, button);
            if !first.contains_key(&next) {
                first.insert(next, first[&at].or(Some(button)));
                queue.push_back(next);
            }
        }
    }
    None
}

#[derive(Clone, Copy, PartialEq)]
enum Phase {
    Clear,
    Hold,
    Release,
}

/// One button on its way, with the entry lit before it and after; the choosing button lights no other.
struct Press {
    button: u32,
    phase: Phase,
    frames: i32,
    from: usize,
    to: usize,
}

/// To light an entry of a menu and, where that asks before it acts, to choose it.
struct Choice {
    key: (&'static str, i32, i32),
    /// Counted from the top of the whole list.
    target: usize,
    press: Option<Press>,
    /// Frames in a row in which the menu could not be read.
    blind: i32,
}

/// What a series of presses comes to in a frame.
#[derive(Debug, PartialEq)]
pub enum Go {
    /// These buttons are to be held.
    On(u32),
    Done,
    Stop(&'static str),
}

impl Choice {
    fn frame(&mut self, menu: Option<&Menu>, seen: u32) -> Go {
        self.blind = if menu.is_some() { 0 } else { self.blind + 1 };
        // Once the choosing button is down another menu is what was wanted.
        let is_given = |p: &Press| p.phase == Phase::Release || p.phase == Phase::Hold && p.button == A;
        if !self.press.as_ref().is_some_and(is_given) {
            if menu.is_some_and(|m| m.key != self.key) {
                return Go::Stop("another menu opened");
            }
            if self.blind > BLIND {
                return Go::Stop("the menu went away");
            }
        }
        let Some(press) = &mut self.press else {
            let Some(menu) = menu else { return Go::On(0) };
            let Some(next) = self.target.checked_sub(menu.top).and_then(|to| way(menu, to)) else {
                return Go::Stop("the entry is no longer there");
            };
            if next.is_none() && !menu.chooses {
                return Go::Done;
            }
            let after = next.map_or(menu.index, |b| step(&menu.model, menu.entries.len(), menu.index, b));
            let (from, to) = (menu.top + menu.index, menu.top + after);
            self.press = Some(Press { button: next.unwrap_or(A), phase: Phase::Clear, frames: 0, from, to });
            return self.frame(Some(menu), seen);
        };
        press.frames += 1;
        let lit = menu.filter(|m| m.key == self.key).map(|m| m.top + m.index);
        let is_seen = seen & press.button != 0;
        match press.phase {
            Phase::Clear if is_seen => {
                if press.frames > CLEAR {
                    return Go::Stop("the game still sees the button held");
                }
                Go::On(0)
            }
            // Planned afresh where the menu is not as it was, or cannot be read.
            Phase::Clear if lit != Some(press.from) => {
                self.press = None;
                Go::On(0)
            }
            Phase::Clear => {
                (press.phase, press.frames) = (Phase::Hold, 0);
                Go::On(press.button)
            }
            Phase::Hold => {
                let is_move = press.button != A;
                let is_answered = if is_move { lit == Some(press.to) } else { is_seen || lit.is_none() || press.frames > HOLD };
                if is_answered {
                    (press.phase, press.frames) = (Phase::Release, 0);
                    return Go::On(0);
                }
                if lit.is_some_and(|at| at != press.from) {
                    return Go::Stop("the highlight went somewhere unexpected");
                }
                if press.frames > HOLD {
                    return Go::Stop("the highlight did not move");
                }
                // Nothing is held while the menu cannot be read: the game may have left it.
                Go::On(if lit.is_some() { press.button } else { 0 })
            }
            Phase::Release if is_seen && press.frames <= RELEASE => Go::On(0),
            Phase::Release if press.button == A => Go::Done,
            Phase::Release => {
                self.press = None;
                Go::On(0)
            }
        }
    }
}

/// The press in flight that opens the list of the crew's stations, to choose one there.
struct Call {
    station: usize,
    phase: Phase,
    frames: i32,
}

impl Call {
    fn frame(&mut self, is_flying: bool, seen: u32) -> Go {
        self.frames += 1;
        match self.phase {
            Phase::Clear if is_flying && seen & C == 0 => (self.phase, self.frames) = (Phase::Hold, 0),
            Phase::Clear if self.frames > CLEAR => return Go::Stop("the game left that screen"),
            Phase::Hold if seen & C != 0 || self.frames > HOLD => (self.phase, self.frames) = (Phase::Release, 0),
            Phase::Release if self.frames > OPEN => return Go::Stop("the menu did not open"),
            _ => {}
        }
        Go::On(if self.phase == Phase::Hold { C } else { 0 })
    }
}

/// What the player wants of a menu.
#[derive(Clone, Copy)]
enum Pick {
    At(Spot),
    /// The first entry on the screen is 1.
    Number(usize),
}

enum Work {
    Choice(Choice),
    Call(Call),
    Amount(amounts::Typing),
    Name(names::Typing),
}

struct Taps {
    menus: Menus,
    a: &'static Addresses,
    /// None in a cartridge whose code for them is not known.
    amounts: Option<Amounts>,
    has_names: bool,
    work: Option<Work>,
    /// What the player picked while the game was at work, and the frames since.
    kept: Option<(Pick, i32)>,
    said: VecDeque<String>,
}

impl Taps {
    fn say(&mut self, words: &str) {
        self.said.push_back(words.into());
    }

    fn take(&mut self, now: &Moment, pick: Pick) -> bool {
        let is_number = matches!(pick, Pick::Number(_));
        if let Some(menu) = self.menus.read(&now.m) {
            self.kept = None;
            let count = menu.entries.len();
            let entry = match pick {
                Pick::At(spot) => {
                    let on = |[x, y, w, h]: &[i32; 4]| (*x..x + w).contains(&spot.x) && (*y..y + h).contains(&spot.y);
                    let Some(entry) = menu.entries.iter().position(on) else { return false };
                    entry
                }
                Pick::Number(n) if n > count => {
                    self.say(&format!("This menu has {count} {}.", if count == 1 { "entry" } else { "entries" }));
                    return true;
                }
                Pick::Number(n) => n - 1,
            };
            let target = menu.top + entry;
            if way(&menu, entry).is_none() {
                self.say("That entry cannot be chosen now.");
            } else if !matches!(&self.work, Some(Work::Choice(c)) if (c.key, c.target) == (menu.key, target)) {
                self.work = Some(Work::Choice(Choice { key: menu.key, target, press: None, blind: 0 }));
            }
            return true;
        }
        if self.menus.is_flying(&now.m) {
            self.kept = None;
            match pick {
                Pick::At(_) => return false,
                Pick::Number(n) if n > CREW_ROWS as usize => self.say(&format!("There are {CREW_ROWS} stations.")),
                Pick::Number(n) => self.work = Some(Work::Call(Call { station: n - 1, phase: Phase::Clear, frames: 0 })),
            }
            return true;
        }
        if self.menus.is_waiting(&now.m) {
            if self.kept.take().is_some() {
                self.say(if is_number { "No menu opened: the key was dropped." } else { "No menu opened: the tap was dropped." });
            } else if is_number {
                self.say("No menu is open here.");
            }
            return is_number;
        }
        if self.kept.is_none() {
            self.work = None;
            self.kept = Some((pick, 0));
        }
        true
    }

    fn asks_amount(&self, now: &Moment) -> Option<amounts::Asked> {
        self.amounts.as_ref()?.read(&now.m)
    }

    fn asks_name(&self, now: &Moment) -> Option<names::Asked> {
        self.has_names.then(|| names::read(now.m.ram, self.a))?
    }

    /// A digit, the point, Enter or Backspace for an amount. False where the game asks for none.
    fn key_for_amount(&mut self, now: &Moment, key: char) -> bool {
        let asked = self.asks_amount(now);
        let begun = match self.work.take() {
            Some(Work::Amount(typing)) if typing.is_for(asked) => Some(typing),
            other => {
                self.work = other;
                None
            }
        };
        let is_sign = key != ENTER && key != BACKSPACE;
        let new = || asked.filter(|_| is_sign).map(amounts::Typing::new);
        let Some(mut typing) = begun.or_else(new) else { return false };
        self.kept = None;
        match key {
            ENTER => drop(typing.take()),
            BACKSPACE => typing.delete(),
            sign => {
                let is_first = typing.is_empty();
                if typing.add(sign) && is_first {
                    typing.note();
                }
            }
        }
        self.said.extend(std::iter::from_fn(|| typing.said()));
        self.work = (!typing.is_empty()).then_some(Work::Amount(typing));
        true
    }

    /// Returns what was left out.
    fn enter_amount(&mut self, asked: amounts::Asked, text: &str) -> String {
        // What follows the point of goods counted whole is no number to be set.
        let end = text.find(['.', ',']).filter(|_| asked.is_whole()).unwrap_or(text.len());
        let (mut typing, mut dropped) = (amounts::Typing::new(asked), String::new());
        for letter in text[..end].chars() {
            let sign = if letter == ',' { '.' } else { letter };
            if !(sign.is_ascii_digit() || sign == '.') || !typing.add(sign) {
                dropped.push(letter);
            }
        }
        let is_taken = typing.take();
        self.said.extend(std::iter::from_fn(|| typing.said()));
        self.work = is_taken.then_some(Work::Amount(typing));
        dropped + &text[end..]
    }
}

impl Hand for Taps {
    fn touch(&mut self, now: &Moment, touch: Touch) -> bool {
        let Touch::Tap(spot) = touch else { return false };
        self.kept = None;
        self.take(now, Pick::At(spot))
    }

    fn key(&mut self, now: &Moment, key: char) -> bool {
        if self.key_for_amount(now, key) {
            return true;
        }
        let Some(number) = key.to_digit(10).filter(|n| *n > 0) else { return false };
        self.kept = None;
        self.take(now, Pick::Number(number as usize))
    }

    fn types_text(&self) -> bool {
        true
    }

    fn prompt(&self, now: &Moment) -> Option<Prompt> {
        if let Some(name) = self.asks_name(now) {
            return Some(Prompt {
                label: name.label(self.a),
                hint: format!("Up to {} letters and spaces", names::LENGTH),
                letters: "ABCDEFGHIJKLMNOPQRSTUVWXYZ ".into(),
                longest: names::LENGTH,
                text: name.text(),
            });
        }
        let asked = self.asks_amount(now)?;
        let most = if asked.is_whole() { format!("{} (whole units)", asked.most / 10) } else { amounts::shown(asked.most) };
        Some(Prompt {
            label: if asked.buying { "Amount to buy" } else { "Amount to sell" },
            hint: format!("The most here is {most}"),
            letters: if asked.is_whole() { "0123456789" } else { "0123456789." }.into(),
            longest: if asked.is_whole() { 3 } else { 5 },
            text: String::new(),
        })
    }

    fn typed(&mut self, now: &Moment, text: &str) -> String {
        self.cancel();
        if let Some(asked) = self.asks_name(now) {
            let (typing, dropped) = names::Typing::new(&asked, text);
            if typing.is_none() {
                self.say("Type a name first.");
            }
            self.work = typing.map(Work::Name);
            return dropped;
        }
        let Some(asked) = self.asks_amount(now) else {
            self.say("The game is not asking for typing now.");
            return text.into();
        };
        self.enter_amount(asked, text)
    }

    fn busy(&self) -> bool {
        self.kept.is_some() || self.work.is_some()
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        if held != 0 {
            // The player's own press takes over.
            if matches!(self.work, Some(Work::Amount(_) | Work::Name(_))) {
                self.say("Typing stopped: you pressed a button.");
            }
            self.cancel();
            return 0;
        }
        if let Some((pick, frames)) = &mut self.kept {
            *frames += 1;
            if *frames > KEPT {
                self.kept = None;
                self.say("The game was busy: the tap was dropped.");
                return 0;
            }
            let pick = *pick;
            self.take(now, pick);
        }
        let Some(mut work) = self.work.take() else { return 0 };
        let (ram, m) = (now.m.ram, &now.m);
        let seen = self.menus.seen(ram);
        let go = match &mut work {
            Work::Choice(choice) => choice.frame(self.menus.read(m).as_ref(), seen),
            Work::Call(call) => match self.menus.read(m).filter(|menu| menu.key == self.menus.stations()) {
                Some(menu) => {
                    let mut choice = Choice { key: menu.key, target: call.station, press: None, blind: 0 };
                    let go = choice.frame(Some(&menu), seen);
                    work = Work::Choice(choice);
                    go
                }
                None => call.frame(self.menus.is_flying(m), seen),
            },
            Work::Amount(typing) => {
                let go = typing.frame(self.asks_amount(now), seen);
                self.said.extend(std::iter::from_fn(|| typing.said()));
                go
            }
            Work::Name(typing) => typing.frame(self.asks_name(now), seen),
        };
        match go {
            Go::On(buttons) => {
                self.work = Some(work);
                return buttons;
            }
            Go::Done => {}
            Go::Stop(why) => {
                let is_typing = matches!(work, Work::Amount(_) | Work::Name(_));
                self.say(&format!("{}: {why}.", if is_typing { "Typing stopped" } else { "Stopped" }));
            }
        }
        0
    }

    fn cancel(&mut self) {
        (self.kept, self.work) = (None, None);
    }

    fn said(&mut self) -> Option<String> {
        self.said.pop_front()
    }
}

pub static HANDS: Hands = Hands {
    label: "Mouse and number keys in menus",
    hint: "On: a click or a tap on an entry of one of the game's own menus picks it, and the keys 1 to 9 pick the first to the ninth entry. The buttons a player would press are pressed for you; the game itself is not changed. In flight with nothing open, 1 to 5 call a station. Where the Trade Depot asks how much, type the amount and press Enter. Off: as on the console.",
    controls: "Mouse and number keys in menus (when switched on under Controls): a click or a tap on an entry of a menu of the game picks it; 1 to 9 pick the first to the ninth entry; in flight with nothing open 1 to 5 call a station; where the Trade Depot asks how much to buy or sell, the digits and . type the amount, Backspace takes a digit back and Enter takes the amount once the game shows it.",
    on_with_touch: false,
    changes: &[],
    open: |rom| {
        let a = addresses_of(rom);
        let (menus, amounts, has_names) = (Menus::new(rom, a)?, Amounts::new(rom, a), names::known(rom, a));
        Some(Box::new(Taps { menus, a, amounts, has_names, work: None, kept: None, said: VecDeque::new() }))
    },
};

#[cfg(test)]
mod tests {
    use super::*;

    fn menu(model: Model, count: usize, index: usize) -> Menu {
        Menu { key: ("test", 0, 0), entries: vec![[0; 4]; count], index, top: 0, model, chooses: true }
    }

    #[test]
    fn the_shorter_way_is_taken_and_buttons_that_are_off_are_stepped_over() {
        let list = |wraps| menu(Model::List { wraps }, 5, 0);
        assert_eq!(way(&list(true), 4), Some(Some(UP)));
        assert_eq!(way(&list(false), 4), Some(Some(DOWN)));
        assert_eq!(way(&list(true), 0), Some(None));
        let off = vec![false, true, false, false, false, true];
        let buttons = menu(Model::Buttons { columns: 3, upright: false, off }, 6, 0);
        assert_eq!(way(&buttons, 2), Some(Some(RIGHT)));
        assert_eq!(way(&buttons, 3), Some(Some(DOWN)));
        assert_eq!(way(&buttons, 5), None);
    }
}
