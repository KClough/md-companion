// SPDX-License-Identifier: GPL-3.0-only
//! The party's place, what it carries, and the squares it has stood on.
//!
//! Work RAM: column $FF02C0 (right adds 1), row $FF02C2 (up takes 1); a new game starts at $6F, $7D. Gold $FF02DE (1,000 at
//! the start), health $FF0304 (20), food $FFC364 and water $FFC366 (2,000 each, at most 30,000). All are words.

use serde_json::{json, Value};
use shared::serde_json;
use shared::Bytes;
use std::collections::BTreeSet;
use std::sync::Arc;

pub const X: i32 = 0x02c0;
pub const Y: i32 = 0x02c2;
pub const GOLD: i32 = 0x02de;
const HEALTH: i32 = 0x0304;
pub const FOOD: i32 = 0xc364;
pub const WATER: i32 = 0xc366;
/// The largest coordinate that is kept: the world is well inside it.
const MOST: i32 = 1023;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Point {
    pub x: i32,
    pub y: i32,
}
say::fields!(Point { x, y });

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Status {
    pub gold: i32,
    pub health: i32,
    pub food: i32,
    pub water: i32,
}
say::fields!(Status { gold, health, food, water });

pub fn status(ram: &[u8]) -> Status {
    Status { gold: ram.u16(GOLD), health: ram.u16(HEALTH), food: ram.u16(FOOD), water: ram.u16(WATER) }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bounds {
    pub x0: i32,
    pub y0: i32,
    pub x1: i32,
    pub y1: i32,
}
say::fields!(Bounds { x0, y0, x1, y1 });

/// The party's place while a game is in progress: off the origin, and with some health.
pub fn party(ram: &[u8]) -> Option<Point> {
    let (x, y) = (ram.u16(X), ram.u16(Y));
    ((x != 0 || y != 0) && x <= MOST && y <= MOST && ram.u16(HEALTH) > 0).then_some(Point { x, y })
}

/// Squares as x, y, x, y, ..., row by row.
#[derive(Clone, Debug, PartialEq)]
pub struct Cells(pub Arc<[i32]>);

impl say::Say for Cells {
    fn say(&self, at: &str, out: &mut String) {
        self.0.to_vec().say(at, out);
    }
}

/// Every square the party has stood on, each as `y * 1024 + x`.
#[derive(Default)]
pub struct Stood {
    cells: BTreeSet<i32>,
    flat: Option<Cells>,
}

impl Stood {
    pub fn has(&self, at: Point) -> bool {
        self.cells.contains(&(at.y * (MOST + 1) + at.x))
    }

    /// True when the square is new.
    pub fn mark(&mut self, at: Point) -> bool {
        let new = (0..=MOST).contains(&at.x) && (0..=MOST).contains(&at.y) && self.cells.insert(at.y * (MOST + 1) + at.x);
        if new {
            self.flat = None;
        }
        new
    }

    /// The form of earlier versions: the numbers in base 36, sorted.
    pub fn save(&self) -> Value {
        let base36 = |mut n: i32| {
            let mut digits = vec![];
            loop {
                digits.push(char::from(b"0123456789abcdefghijklmnopqrstuvwxyz"[(n % 36) as usize]));
                n /= 36;
                if n == 0 {
                    return digits.iter().rev().collect::<String>();
                }
            }
        };
        json!({ "version": 1, "cells": self.cells.iter().map(|&n| base36(n)).collect::<Vec<_>>().join(",") })
    }

    pub fn load(saved: &Value) -> Stood {
        let mut stood = Stood::default();
        let cells = saved.get("cells").and_then(Value::as_str).filter(|_| saved.get("version").and_then(Value::as_i64) == Some(1));
        for n in cells.unwrap_or("").split(',').filter_map(|part| i32::from_str_radix(part, 36).ok()) {
            stood.mark(Point { x: n % (MOST + 1), y: n / (MOST + 1) });
        }
        stood
    }

    pub fn cells(&mut self) -> Cells {
        let make = || Cells(self.cells.iter().flat_map(|n| [n % (MOST + 1), n / (MOST + 1)]).collect());
        self.flat.get_or_insert_with(make).clone()
    }

    /// The edges of all of them and the party, both corners included.
    pub fn bounds(&self, party: Point) -> Bounds {
        let mut b = Bounds { x0: party.x, y0: party.y, x1: party.x, y1: party.y };
        for n in &self.cells {
            let (x, y) = (n % (MOST + 1), n / (MOST + 1));
            b = Bounds { x0: b.x0.min(x), y0: b.y0.min(y), x1: b.x1.max(x), y1: b.y1.max(y) };
        }
        b
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_trail_comes_back() {
        let mut stood = Stood::default();
        for (x, y) in [(111, 125), (111, 124), (111, 124), (0, 0)] {
            stood.mark(Point { x, y });
        }
        assert!(!stood.mark(Point { x: 1024, y: 0 }));
        let kept = stood.save();
        assert_eq!(kept["cells"], "0,2q27,2qun");
        assert_eq!(Stood::load(&kept).cells().0[..], [0, 0, 111, 124, 111, 125]);
        assert!(Stood::load(&json!({ "version": 2, "cells": "1" })).cells().0.is_empty());
    }
}
