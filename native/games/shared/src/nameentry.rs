// SPDX-License-Identifier: GPL-3.0-only
//! A name typed on a keyboard, entered on the game's own naming screen by pressing its buttons.

use crate::touch::Moment;
use crate::Bytes;

/// The bits of the console's buttons, as `Genesis::set_buttons` takes them.
const UP: u32 = 1;
const DOWN: u32 = 2;
const LEFT: u32 = 4;
const RIGHT: u32 = 8;
pub const B: u32 = 0x10;
pub const C: u32 = 0x20;
pub const A: u32 = 0x40;

/// The position of the screen's cursor, and the name so far.
pub struct Marker {
    pub x: i32,
    pub y: i32,
    pub text: String,
}

/// A game's naming screen.
pub struct Grid {
    pub rows: &'static [&'static str],
    /// The longest name.
    pub limit: usize,
    /// The number of columns, where the cursor wraps from one end of a row to the other.
    pub wrap: Option<i32>,
    pub accept: u32,
    pub erase: u32,
    /// Column and row of the key that ends the name. A row below 0: there is no such key, and nothing is pressed once the
    /// name is complete.
    pub end: (i32, i32),
    /// None while the naming screen is not open.
    pub read: fn(&Moment) -> Option<Marker>,
}

/// What a text box for the name needs.
#[derive(Clone, Debug, PartialEq)]
pub struct Prompt {
    pub label: &'static str,
    pub hint: String,
    pub letters: String,
    pub longest: usize,
    pub text: String,
}

/// The zero-terminated text at `start`, at most `limit` characters.
pub fn letters(ram: &[u8], start: i32, limit: usize) -> String {
    (0..limit as i32).map(|i| ram.u8(start + i)).take_while(|&c| c != 0).map(|c| c as u8 as char).collect()
}

/// The grid of both Shining Force games. The bottom row skips over the wide Delete and End keys.
pub const fn force_grid(limit: usize, read: fn(&Moment) -> Option<Marker>) -> Grid {
    Grid {
        rows: &["ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz", "0123456789"],
        limit,
        wrap: Some(26),
        accept: C,
        erase: B,
        end: (23, 2),
        read,
    }
}

/// Its cursor. While the screen waits for a button, the stack pointer is at `stack` and the long there is `wait`.
pub fn force_marker(now: &Moment, cursor: i32, buffer: i32, limit: usize, stack: i32, wait: u32) -> Option<Marker> {
    let ram = now.m.ram;
    let open = now.cpu.r[15] & 0xffff == stack as u32 && ram.u32(stack) == wait;
    open.then(|| Marker { x: ram.u8(cursor), y: ram.u8(cursor + 1) / 2, text: letters(ram, buffer, limit) })
}

pub struct NameEntry {
    grid: &'static Grid,
    /// Empty: nothing is being entered.
    target: String,
    rest: i32,
    remaining: i32,
    attempts: i32,
    last: (i32, i32, String),
    said: Vec<&'static str>,
}

impl NameEntry {
    pub fn new(grid: &'static Grid) -> Self {
        NameEntry { grid, target: String::new(), rest: 0, remaining: 0, attempts: 0, last: Default::default(), said: Vec::new() }
    }

    pub fn prompt(&self, now: &Moment) -> Option<Prompt> {
        let marker = (self.grid.read)(now)?;
        Some(Prompt {
            label: "Your name",
            hint: format!("Up to {} characters", self.grid.limit),
            letters: self.grid.rows.concat(),
            longest: self.grid.limit,
            text: marker.text,
        })
    }

    /// Begins to enter a name. Returns the letters the game does not have, or has no room for.
    pub fn enter(&mut self, now: &Moment, text: &str) -> String {
        self.cancel();
        if (self.grid.read)(now).is_none() {
            self.said.push("The name screen has closed.");
            return String::new();
        }
        let mut dropped = String::new();
        for letter in text.chars() {
            let known = self.grid.rows.iter().any(|row| row.contains(letter));
            if known && self.target.len() < self.grid.limit { &mut self.target } else { &mut dropped }.push(letter);
        }
        if self.target.is_empty() {
            self.said.push("Type a name first.");
        }
        self.remaining = 30 * self.grid.limit as i32;
        dropped
    }

    /// Before each frame: the buttons to press. The player's own buttons end it.
    pub fn frame(&mut self, now: &Moment, held: u32) -> u32 {
        if self.target.is_empty() {
            return 0;
        }
        if held != 0 {
            self.cancel();
            return 0;
        }
        if self.rest > 0 {
            self.rest -= 1;
            return 0;
        }
        match (self.grid.read)(now) {
            Some(marker) => self.step(marker),
            None => self.stop("Name entry stopped. Check the name before continuing."),
        }
    }

    fn step(&mut self, marker: Marker) -> u32 {
        let grid = self.grid;
        let Marker { x, y, text } = marker;
        // Each move must have registered before the next: a missed press must never shift the rest of the name.
        let state = (x, y, text.clone());
        if state != self.last {
            self.attempts = 0;
        }
        self.last = state;
        self.attempts += 1;
        self.remaining -= 1;
        if self.attempts > 3 || self.remaining < 0 {
            return self.stop("Name entry stopped. Use the pad to finish.");
        }
        self.rest = 4;
        let Some(left) = self.target.strip_prefix(text.as_str()) else { return grid.erase };
        let place = |letter: char| {
            let found = grid.rows.iter().enumerate().find_map(|(row, all)| Some((all.find(letter)? as i32, row as i32)));
            found.unwrap_or(grid.end)
        };
        let next = left.chars().next();
        if next.is_none() && grid.end.1 < 0 {
            self.cancel();
            return 0;
        }
        let (column, row) = next.map_or(grid.end, place);
        if row != y {
            return if row < y { UP } else { DOWN };
        }
        if column != x {
            let way = column - x;
            let round = grid.wrap.is_some_and(|wrap| way.abs() * 2 > wrap);
            return if (way > 0) != round { RIGHT } else { LEFT };
        }
        if next.is_none() {
            self.cancel();
        }
        grid.accept
    }

    fn stop(&mut self, why: &'static str) -> u32 {
        self.said.push(why);
        self.cancel();
        0
    }

    pub fn cancel(&mut self) {
        self.target.clear();
        (self.rest, self.attempts) = (0, 0);
        self.last = Default::default();
    }

    pub fn busy(&self) -> bool {
        !self.target.is_empty()
    }

    pub fn said(&mut self) -> Option<String> {
        (!self.said.is_empty()).then(|| self.said.remove(0).into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    static GRID: Grid = force_grid(7, |_| None);

    #[test]
    fn a_name_is_entered_letter_by_letter() {
        let mut entry = NameEntry::new(&GRID);
        (entry.target, entry.remaining) = ("Zo7".into(), 210);
        let (mut x, mut y, mut text) = (0, 0, String::from("Q"));
        let mut pressed = 0;
        while !entry.target.is_empty() && pressed < 200 {
            pressed += 1;
            entry.rest = 0;
            match entry.step(Marker { x, y, text: text.clone() }) {
                UP => y -= 1,
                DOWN => y += 1,
                LEFT => x = (x + 25) % 26,
                RIGHT => x = (x + 1) % 26,
                B => drop(text.pop()),
                C if (x, y) != GRID.end => text.push(GRID.rows[y as usize].as_bytes()[x as usize] as char),
                _ => {}
            }
        }
        assert_eq!((text.as_str(), entry.said()), ("Zo7", None));
    }

    #[test]
    fn it_stops_when_the_game_does_not_answer() {
        let mut entry = NameEntry::new(&GRID);
        (entry.target, entry.remaining) = ("Abc".into(), 210);
        let presses: Vec<u32> = (0..4).map(|_| entry.step(Marker { x: 5, y: 0, text: String::new() })).collect();
        assert_eq!(presses, [LEFT, LEFT, LEFT, 0]);
        assert!(entry.said().is_some() && entry.target.is_empty());
    }
}
