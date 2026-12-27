// SPDX-License-Identifier: GPL-3.0-only
//! The Trade Depot's question how much to buy or sell, and typing a number into it with the game's own buttons: Left and
//! Right to a place, Up and Down to step it, and A once the game shows what was typed. Amounts are in tenths: 125 shows as
//! "12.5".

use crate::addresses::Addresses;
use crate::menuinput::Go;
use crate::menus::{Screen, SIDE};
use crate::orders::{A, DOWN, LEFT, RIGHT, UP};
use crate::waits::{calls, waiting_at};
use shared::{fnv, Bytes};
use std::collections::VecDeque;
use widescreen::Machine;

/// The places, thousands to ones; the third is the point.
const STEPS: [i32; 5] = [1000, 100, 10, 0, 1];
/// Without the ones, for goods counted whole.
const WHOLE: &[usize] = &[0, 1, 2];
const ALL: &[usize] = &[0, 1, 2, 4];
const HIGHEST: i32 = 9999;

/// A record of goods: its size, and where its kind is, with bit 15 for goods counted whole.
const RECORD: i32 = 14;
const KIND: i32 = 8;

/// In plane A: the side of the box, and the amount's five cells.
const BOX_AT: i32 = 0x304;
const AMOUNT_AT: i32 = 0x310;
const POINT: i32 = 0x32;
/// Palettes of the place that is being changed, and of the others.
const LIT: i32 = 0;
const UNLIT: i32 = 3;

/// The most frames for an answer to a button, for a question that cannot be read, and for it to close; and how long it must
/// stay away to count as closed.
const ANSWER: i32 = 20;
const BLIND: i32 = 12;
const CLOSE: i32 = 40;
const CLOSED: i32 = 6;

/// The question on the screen.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Asked {
    pub buying: bool,
    pub most: i32,
    amount: i32,
    place: usize,
    places: &'static [usize],
}

impl Asked {
    pub fn is_whole(&self) -> bool {
        self.places == WHOLE
    }
}

pub fn shown(tenths: i32) -> String {
    format!("{}.{}", tenths / 10, tenths % 10)
}

/// The letters of the amount as the game draws it: digits are 1 to 10, leading zeros blank, but for the last whole one.
fn letters(amount: i32) -> [i32; 5] {
    let digit = |step| amount / step % 10 + 1;
    let blank = |step: i32| if amount < step { 0 } else { digit(step) };
    [blank(1000), blank(100), digit(10), POINT, digit(1)]
}

pub struct Amounts(&'static Addresses);

impl Amounts {
    /// None where the game's code is not the one that is known.
    pub fn new(rom: &[u8], a: &'static Addresses) -> Option<Amounts> {
        let (r, f) = (&a.rom, &a.facts);
        let is = |[from, to]: [i32; 2], hash| rom.get(from as usize..to as usize).is_some_and(|code| fnv(code.iter().copied()) == hash);
        let is_known = is(r.amount_loop, f.amount_loop)
            && is(r.amount_draw, f.amount_draw)
            && is(r.amount_digits, f.amount_digits)
            && is(r.amount_buy_code, f.amount_buy)
            && is(r.amount_sell_code, f.amount_sell)
            && calls(rom, r.amount_loop_wait, r.wait_frame)
            && calls(rom, r.amount_loop_wait + 4, r.read_pad)
            && [r.amount_buy_return, r.amount_sell_return].iter().all(|&ret| calls(rom, ret, r.amount_loop[0]));
        is_known.then_some(Amounts(a))
    }

    /// The question the game waits in; none when that is not certain, or the picture shows something else.
    pub fn read(&self, m: &Machine) -> Option<Asked> {
        let (ram, r, v) = (m.ram, &self.0.rom, &self.0.ram);
        let wait = waiting_at(m.rom, ram, self.0).filter(|wait| wait.ret == r.amount_loop_wait)?;
        // Above the wait's return address stand a word of the loop's own and the caller's.
        let caller = ram.address(wait.slot + 6);
        let buying = caller == r.amount_buy_return;
        let (amount, most) = (ram.u16(v.entry_value), ram.u16(v.amount_max));
        let (place, record) = (ram.u16(v.row_index) as usize, ram.u16(v.amount_record));
        let is_there = (buying || caller == r.amount_sell_return) && amount <= most && most <= HIGHEST && record < self.0.facts.trade_records;
        let places = if ram.u16(v.trade_records + RECORD * record + KIND) & 0x8000 != 0 { WHOLE } else { ALL };
        if !is_there || !places.contains(&place) {
            return None;
        }
        let s = Screen::of(m, self.0);
        let (plane, column, row) = s.place(BOX_AT)?;
        let is_boxed = s.letter(plane, column, row) == SIDE;
        let (plane, column, row) = s.place(AMOUNT_AT)?;
        let is_drawn = letters(amount).into_iter().enumerate().all(|(n, letter)| {
            let at = column + n as i32;
            s.letter(plane, at, row) == letter && s.palette(plane, at, row) == if n == place { LIT } else { UNLIT }
        });
        let is_shown = s.rect(plane, column, row, 5, 1).is_some();
        (is_boxed && is_drawn && is_shown).then_some(Asked { buying, most, amount, place, places })
    }
}

/// Whether this can be the beginning of an amount: "12", "12.5", ".".
fn is_amount(text: &str) -> bool {
    let (whole, tenth) = text.split_once('.').unwrap_or((text, ""));
    let digits = |part: &str, most: usize| part.len() <= most && part.bytes().all(|c| c.is_ascii_digit());
    digits(whole, 3) && digits(tenth, 1)
}

/// None while it means no number yet.
fn tenths(text: &str) -> Option<i32> {
    let (whole, tenth) = text.split_once('.').unwrap_or((text, ""));
    let number = |part: &str| part.parse().unwrap_or(0);
    (!whole.is_empty() || !tenth.is_empty()).then(|| number(whole) * 10 + number(tenth))
}

/// The amount and the place after a button.
fn pressed(asked: &Asked, button: u32) -> (i32, usize) {
    let at = asked.places.iter().position(|&place| place == asked.place).unwrap_or(0);
    let step = STEPS[asked.place];
    match button {
        RIGHT => (asked.amount, asked.places[(at + 1).min(asked.places.len() - 1)]),
        LEFT => (asked.amount, asked.places[at.saturating_sub(1)]),
        UP => (asked.most.min(asked.amount + step), asked.place),
        DOWN => (0.max(asked.amount - step), asked.place),
        _ => (asked.amount, asked.place),
    }
}

/// The button that brings the amount nearer to `goal`: `Ok(None)` when it is there, an error when the game cannot set it.
fn next_button(asked: &Asked, goal: i32) -> Result<Option<u32>, String> {
    let Asked { amount, most, place, places, .. } = *asked;
    if amount == goal {
        return Ok(None);
    }
    let to = |at: usize, way: u32| Ok(Some(if at == place { way } else if at > place { RIGHT } else { LEFT }));
    let smallest = STEPS[places[places.len() - 1]];
    if (goal - amount) % smallest != 0 {
        // Whole steps keep the odd tenths. Only the ends, 0 and the most, change them.
        return match () {
            _ if (most - goal) % smallest == 0 && goal % smallest != 0 => to(places[0], UP),
            _ if goal % smallest == 0 => to(places[0], DOWN),
            _ => Err(format!("The game cannot set exactly {} here.", shown(goal))),
        };
    }
    let way = if goal > amount { UP } else { DOWN };
    let fits = places.iter().find(|&&at| STEPS[at] <= (goal - amount).abs());
    to(fits.copied().unwrap_or(place), way)
}

pub struct Typing {
    asked: Asked,
    text: String,
    /// The player wants it taken once the game shows it.
    taking: bool,
    /// The button that is given, what must come of it, and since when; A closes the question.
    press: Option<(u32, (i32, usize), i32)>,
    /// All buttons were up long ago, and the game still sees one.
    waited: i32,
    blind: i32,
    /// For how many frames the question is gone after A.
    gone: i32,
    /// The game cannot set what was typed.
    stuck: Option<String>,
    said: VecDeque<String>,
}

impl Typing {
    pub fn new(asked: Asked) -> Typing {
        Typing { asked, text: String::new(), taking: false, press: None, waited: 0, blind: 0, gone: 0, stuck: None, said: VecDeque::new() }
    }

    pub fn said(&mut self) -> Option<String> {
        self.said.pop_front()
    }

    /// Whether this goes on for the question on the screen, which cannot be read in every frame.
    pub fn is_for(&self, asked: Option<Asked>) -> bool {
        asked.is_none_or(|asked| asked.buying == self.asked.buying)
    }

    pub fn is_empty(&self) -> bool {
        self.text.is_empty()
    }

    /// Adds a digit or the point. False when that makes no amount.
    pub fn add(&mut self, sign: char) -> bool {
        let next = format!("{}{sign}", self.text);
        if self.taking || !is_amount(&next) {
            let why = match sign {
                _ if self.taking => "Accepting: wait a moment.",
                '.' => "There is only one decimal place.",
                _ => "The game shows 999.9 at most.",
            };
            self.said.push_back(why.into());
            return false;
        }
        (self.text, self.stuck) = (next, None);
        true
    }

    /// Takes the last sign back. With none left the amount stays as the game has it.
    pub fn delete(&mut self) {
        if !self.taking {
            self.text.pop();
            self.stuck = None;
        }
    }

    pub fn note(&mut self) {
        let most = shown(self.asked.most);
        self.said.push_back(format!("Enter takes the amount, Backspace takes a digit back. The most here is {most}."));
    }

    /// The game is to take it as soon as it shows exactly that. False when it cannot be taken.
    pub fn take(&mut self) -> bool {
        let refused = match tenths(&self.text) {
            None => Some("Type a number first.".into()),
            Some(goal) if goal > self.asked.most => Some(format!("The most here is {}.", shown(self.asked.most))),
            Some(_) => self.stuck.clone(),
        };
        self.taking = refused.is_none();
        self.said.extend(refused);
        self.taking
    }

    /// Before each frame. `seen`: the buttons the game saw held when it last read the controller.
    pub fn frame(&mut self, asked: Option<Asked>, seen: u32) -> Go {
        let given = self.press.map(|(button, ..)| button);
        let Some(now) = asked.filter(|now| now.buying == self.asked.buying) else {
            if given == Some(A) {
                self.gone += 1;
                return if self.gone >= CLOSED { Go::Done } else { Go::On(0) };
            }
            self.blind += 1;
            return match () {
                _ if asked.is_some() => Go::Stop("another amount entry opened"),
                _ if self.blind > BLIND => Go::Stop("the amount entry went away"),
                _ => Go::On(0),
            };
        };
        (self.blind, self.gone) = (0, 0);
        let before = std::mem::replace(&mut self.asked, now);
        if now.most != before.most {
            return Go::Stop("the most the game allows changed");
        }
        if (now.amount, now.place) != (before.amount, before.place) {
            if self.press.is_none_or(|(_, after, _)| after != (now.amount, now.place)) {
                return Go::Stop("the amount changed unexpectedly");
            }
            (self.press, self.waited) = (None, 0);
        }
        if let Some((button, _, frames)) = &mut self.press {
            *frames += 1;
            return match *button {
                A if *frames > CLOSE => Go::Stop("the game did not take the amount"),
                // The game has read it in the frame before, so that something should have changed.
                _ if *button != A && (seen & *button != 0 || *frames > ANSWER) => Go::Stop("the game did not take the press"),
                _ => Go::On(if seen & *button != 0 { 0 } else { *button }),
            };
        }
        if seen & !crate::orders::START != 0 {
            self.waited += 1;
            return if self.waited > ANSWER { Go::Stop("the game still sees a button held") } else { Go::On(0) };
        }
        let Some(goal) = tenths(&self.text) else { return Go::On(0) };
        let button = match next_button(&now, goal.min(now.most)) {
            Ok(Some(button)) => button,
            Ok(None) if self.taking => A,
            Ok(None) => return Go::On(0),
            Err(why) => {
                if self.stuck.is_none() {
                    self.said.push_back(why.clone());
                }
                (self.stuck, self.taking) = (Some(why), false);
                return Go::On(0);
            }
        };
        self.press = Some((button, pressed(&now, button), 0));
        Go::On(button)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asked(amount: i32, most: i32, places: &'static [usize]) -> Asked {
        Asked { buying: true, most, amount, place: 0, places }
    }

    #[test]
    fn every_amount_is_reached() {
        for (most, goal) in [(2375, 125), (2375, 0), (2375, 2375), (9999, 7089), (40, 7)] {
            let mut now = asked(most, most, ALL);
            let mut buttons = 0;
            while let Some(button) = next_button(&now, goal).unwrap() {
                (now.amount, now.place) = pressed(&now, button);
                buttons += 1;
                assert!(buttons < 60, "{goal} of {most}");
            }
        }
        // Goods counted whole, with a most that is not.
        let mut now = asked(125, 125, WHOLE);
        while let Some(button) = next_button(&now, 70).unwrap() {
            (now.amount, now.place) = pressed(&now, button);
        }
        assert_eq!(now.amount, 70);
        assert!(next_button(&now, 72).is_err());
    }

    #[test]
    fn a_typed_amount_is_taken_once_the_game_shows_it() {
        let mut now = Some(asked(2375, 2375, ALL));
        let mut typing = Typing::new(now.unwrap());
        assert!("12.5".chars().all(|sign| typing.add(sign)) && !typing.add('5'));
        assert!(typing.take());
        let mut seen = 0;
        for _ in 0..600 {
            let held = match typing.frame(now, seen) {
                Go::On(held) => held,
                Go::Done => return assert!(now.is_none()),
                Go::Stop(why) => panic!("{why}"),
            };
            if let Some(entry) = now.as_mut().filter(|_| held & !seen != 0) {
                if held == A {
                    assert_eq!(entry.amount, 125);
                    now = None;
                } else {
                    (entry.amount, entry.place) = pressed(entry, held);
                }
            }
            seen = held;
        }
        panic!("no end");
    }

    #[test]
    fn more_than_the_most_is_not_taken() {
        let mut typing = Typing::new(asked(80, 80, ALL));
        assert!(typing.add('9') && !typing.take());
        assert_eq!(typing.said().as_deref(), Some("The most here is 8.0."));
    }
}
