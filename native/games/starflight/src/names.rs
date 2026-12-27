// SPDX-License-Identifier: GPL-3.0-only
//! The game's prompt for a name, a row of letters with a cursor, and typing a whole name into it with the game's own
//! buttons: the captain's on the title screen, a crew member's in Personnel, the ship's in Ship Configuration.
//!
//! The game reads the controller every fourth frame here. Left and Right act while held, A, B and C once for each press. A
//! writes the letter and goes on to the next place, but never past the last one; there is no way to delete.

use crate::addresses::Addresses;
use crate::menuinput::Go;
use crate::orders::{A, B, LEFT, RIGHT};
use crate::waits::calls;
use shared::Bytes;

/// The row; "<" and ">" are its arrows, back and on in the name.
const ROW: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ <>";
const BACK: usize = 27;
pub const LENGTH: usize = 8;

/// The most frames for a step of the cursor or an answer to a button, for a prompt that cannot be read, and for it to
/// close; and how long it must stay away to count as closed.
const ANSWER: i32 = 30;
const BLIND: i32 = 12;
const CLOSE: i32 = 70;
const CLOSED: i32 = 6;

/// The place that the next letter goes to, and the name.
type Name = (usize, [u8; LENGTH]);

#[derive(Clone, Debug, PartialEq)]
pub struct Asked {
    /// The return address of who asked; 0 for the title's own copy of the prompt.
    caller: i32,
    cursor: usize,
    name: Name,
}

impl Asked {
    pub fn label(&self, a: &Addresses) -> &'static str {
        match self.caller {
            0 => "Captain's name",
            caller if caller == a.rom.name_ship_caller => "Ship's name",
            _ => "Crew member's name",
        }
    }

    pub fn text(&self) -> String {
        String::from_utf8_lossy(&self.name.1).trim_end().into()
    }
}

/// Whether the prompt's loops wait where they are known to.
pub fn known(rom: &[u8], a: &Addresses) -> bool {
    let mut waits = a.rom.name_title_waits.iter().chain(&a.rom.name_starport_waits);
    waits.all(|&ret| calls(rom, ret, a.rom.wait_frame))
}

/// The prompt the game waits in; none when that is not certain.
pub fn read(ram: &[u8], a: &Addresses) -> Option<Asked> {
    let at = a.ram.stack_top - 20;
    let (ret, from) = (ram.address(at), ram.address(at + 4));
    let caller = if a.rom.name_title_waits.contains(&ret) {
        0
    } else {
        let is_known = [a.rom.name_crew_caller, a.rom.name_ship_caller].contains(&from);
        (a.rom.name_starport_waits.contains(&ret) && is_known).then_some(from)?
    };
    let (cursor, place) = (ram.u16(a.ram.entry_value) as usize, ram.u16(a.ram.row_index) as usize);
    let text: [u8; LENGTH] = std::array::from_fn(|n| ram.u8(a.ram.name_buffer + n as i32) as u8);
    let is_there = cursor < ROW.len() && place < LENGTH && ram.u16(a.ram.cancelled) == 0;
    let is_name = text.iter().all(|&c| c == b' ' || c.is_ascii_uppercase());
    (is_there && is_name).then_some(Asked { caller, cursor, name: (place, text) })
}

/// What A does on an entry of the row.
fn chosen((place, mut text): Name, entry: usize) -> Name {
    if entry == BACK {
        return (place.saturating_sub(1), text);
    }
    text[place] = ROW[entry];
    ((place + 1).min(LENGTH - 1), text)
}

pub struct Typing {
    caller: i32,
    wanted: [u8; LENGTH],
    /// The name after the A that was given.
    after: Option<Name>,
    /// B was given: whether the game has seen it, and for how many frames the prompt is gone.
    ending: Option<(bool, i32)>,
    /// Since the game last answered.
    frames: i32,
    blind: i32,
    last: Option<Asked>,
    /// All that was held since `last`.
    held: u32,
}

impl Typing {
    /// To write `text` over the name; none when it is empty. With it the letters that the game lacks or has no room for.
    pub fn new(asked: &Asked, text: &str) -> (Option<Typing>, String) {
        let (mut wanted, mut length, mut dropped) = ([b' '; LENGTH], 0, String::new());
        for letter in text.chars() {
            let capital = letter.to_ascii_uppercase();
            if length < LENGTH && (capital == ' ' || capital.is_ascii_uppercase()) {
                wanted[length] = capital as u8;
                length += 1;
            } else {
                dropped.push(letter);
            }
        }
        let typing = Typing { caller: asked.caller, wanted, after: None, ending: None, frames: 0, blind: 0, last: None, held: 0 };
        ((wanted != [b' '; LENGTH]).then_some(typing), dropped)
    }

    /// Before each frame. `seen`: the buttons the game saw held when it last read the controller.
    pub fn frame(&mut self, asked: Option<Asked>, seen: u32) -> Go {
        let go = self.next(asked, seen);
        if let Go::On(buttons) = go {
            self.held |= buttons;
        }
        go
    }

    fn next(&mut self, asked: Option<Asked>, seen: u32) -> Go {
        self.frames += 1;
        let is_other = asked.is_some();
        let now = asked.filter(|now| now.caller == self.caller);
        if let Some((is_seen, gone)) = &mut self.ending {
            *is_seen |= seen & B != 0 || now.is_none();
            *gone = if now.is_some() { 0 } else { *gone + 1 };
            return match *gone {
                0 if self.frames > CLOSE => Go::Stop("the game did not take the name"),
                CLOSED.. => Go::Done,
                _ => Go::On(if *is_seen { 0 } else { B }),
            };
        }
        let Some(now) = now else {
            self.blind += 1;
            return match () {
                _ if is_other => Go::Stop("another prompt opened"),
                _ if self.blind > BLIND => Go::Stop("the name prompt went away"),
                _ => Go::On(0),
            };
        };
        self.blind = 0;
        let held = std::mem::take(&mut self.held);
        if let Some(before) = self.last.replace(now.clone()).filter(|before| *before != now) {
            self.frames = 0;
            let step = match held & (LEFT | RIGHT) {
                RIGHT => 1,
                LEFT => ROW.len() - 1,
                _ => 0,
            };
            if now.cursor != before.cursor && now.cursor != (before.cursor + step) % ROW.len() {
                return Go::Stop("the cursor moved unexpectedly");
            }
            if now.name != before.name && self.after != Some(now.name) {
                return Go::Stop("the name changed unexpectedly");
            }
        }
        if let Some(after) = self.after {
            if seen & A == 0 {
                return if self.frames > ANSWER { Go::Stop("the game did not take the press") } else { Go::On(A) };
            }
            if now.name != after {
                return Go::Stop("the game did not take the letter as expected");
            }
            (self.after, self.frames) = (None, 0);
        }
        let (place, text) = now.name;
        let wrong = (0..LENGTH).find(|&n| text[n] != self.wanted[n]);
        let entry = match wrong {
            None => now.cursor,
            Some(wrong) if wrong < place => BACK,
            // The letters before it are written again: that too goes on to the next place.
            Some(_) => ROW.iter().position(|&c| c == self.wanted[place]).unwrap_or(BACK),
        };
        let button = if wrong.is_none() { B } else { A };
        if now.cursor != entry {
            let right = (entry + ROW.len() - now.cursor) % ROW.len();
            let way = if right * 2 <= ROW.len() { RIGHT } else { LEFT };
            return if self.frames > ANSWER { Go::Stop("the cursor did not move") } else { Go::On(way) };
        }
        if seen & button != 0 {
            return if self.frames > ANSWER { Go::Stop("the game still sees the button held") } else { Go::On(0) };
        }
        self.frames = 0;
        match wrong {
            None => self.ending = Some((false, 0)),
            Some(_) => self.after = Some(chosen(now.name, entry)),
        }
        Go::On(button)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Types into a prompt that reads the controller every fourth frame. Returns the name when it closes, or why it stopped.
    fn typed(from: Name, text: &str) -> Result<String, &'static str> {
        let mut asked = Asked { caller: 0, cursor: 0, name: from };
        let (mut typing, mut seen, mut open) = (Typing::new(&asked, text).0.unwrap(), 0, true);
        for frame in 0..4000 {
            let held = match typing.frame(open.then(|| asked.clone()), seen) {
                Go::On(held) => held,
                Go::Done => return Ok(asked.text()),
                Go::Stop(why) => return Err(why),
            };
            if frame % 4 == 0 && open {
                asked.cursor = match held {
                    RIGHT => (asked.cursor + 1) % ROW.len(),
                    LEFT => (asked.cursor + ROW.len() - 1) % ROW.len(),
                    _ => asked.cursor,
                };
                let new = held & !seen;
                if new == A {
                    asked.name = chosen(asked.name, asked.cursor);
                }
                open = new != B;
                seen = held;
            }
        }
        Err("no end")
    }

    #[test]
    fn a_name_is_written_over_the_one_there() {
        assert_eq!(typed((0, *b"        "), "Zoe Aq").as_deref(), Ok("ZOE AQ"));
        assert_eq!(typed((7, *b"ENTERPRI"), "Eos").as_deref(), Ok("EOS"));
        assert_eq!(typed((3, *b"EOS     "), "EOSABCDE").as_deref(), Ok("EOSABCDE"));
        assert_eq!(typed((3, *b"EOS     "), "EOS").as_deref(), Ok("EOS"));
    }

    #[test]
    fn letters_the_game_lacks_are_left_out() {
        let asked = Asked { caller: 0, cursor: 0, name: (0, *b"        ") };
        let (typing, dropped) = Typing::new(&asked, "R2-D2 and so on");
        assert_eq!((typing.unwrap().wanted, dropped.as_str()), (*b"RD AND S", "2-2o on"));
        assert!(Typing::new(&asked, " 1").0.is_none());
    }
}
