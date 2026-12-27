// SPDX-License-Identifier: GPL-3.0-only
//! A part the player saves for: marked in the shop, one at a time, and kept in the playthrough's log until it is dropped or
//! aboard.

use crate::numbers::{cubic, mu, round};
use crate::port::{Part, Port, PortNow, POD_PRICE};
use crate::state::POD_ROOM;

#[derive(Clone, Debug, PartialEq)]
pub struct Goal {
    /// "engines:3", "weapons:4", "pods:5" or "kit:2": the part, and its class, its number in the shop's list, or how many.
    pub id: String,
    pub name: String,
    /// What it takes now, with what the old part brings taken off.
    pub cost: i32,
    pub mu: i32,
    /// Tenths of a cubic metre free in the hold.
    pub room: i32,
    /// The old part is sold for it.
    pub sells: bool,
    pub done: bool,
}
say::fields!(Goal { id, name, cost, mu, room, sells, done });

/// None for no such part.
pub fn goal(f: &Port, now: &PortNow, id: &str) -> Option<Goal> {
    let (part, n) = id.split_once(':')?;
    let n: i32 = n.parse().ok().filter(|n| (0..100).contains(n))?;
    let (name, cost, done, sells) = match part {
        "weapons" => {
            let w = f.weapons.get(n as usize)?;
            (w.name.clone(), w.buy, now.weapons >> n & 1 != 0, false)
        }
        "kit" => {
            let k = f.kit.get(n as usize)?;
            (k.name.clone(), k.price, now.kit >> n & 1 != 0, false)
        }
        "pods" => ("Cargo pod".to_string(), POD_PRICE * (n - now.pods).max(1), now.pods >= n, false),
        _ => {
            let part = Part::ALL.into_iter().find(|p| p.id() == part)?;
            let (classes, fitted) = (f.classes(part), now.class(part));
            let old = classes.get(fitted as usize - (fitted > 0) as usize).filter(|_| fitted > 0).map_or(0, |c| c.sell);
            let new = classes.get(usize::try_from(n - 1).ok()?)?;
            (format!("{} class {n}", part.name()), new.buy - old, fitted >= n, fitted > 0)
        }
    };
    let room = (now.pods * POD_ROOM * 10 - now.used).max(0);
    Some(Goal { id: id.to_string(), name, cost, mu: now.mu, room, sells, done })
}

/// Ore the Scan has named on a planet the ship can land on: what it sells for, where, and how far in map squares.
pub struct KnownOre {
    pub name: &'static str,
    pub price: i32,
    pub place: String,
    pub away: Option<f64>,
}

impl KnownOre {
    fn far(&self) -> f64 {
        self.away.unwrap_or(f64::INFINITY)
    }

    /// How far, and no word of the fuel: that is for the player to weigh.
    fn say(&self) -> String {
        match self.away {
            None => self.place.clone(),
            Some(away) if away < 0.5 => format!("{}, in this system", self.place),
            Some(away) => format!("{}, {} map squares away", self.place, round(away).max(1)),
        }
    }
}

/// One line. `aboard`: what the ore in the hold sells for, without the fuel.
pub fn say(g: &Goal, aboard: i32, known: &[KnownOre]) -> String {
    let short = g.cost - g.mu;
    if short <= 0 {
        return format!("{}: you can pay for it now{}.", g.name, if g.sells { ", with the old one sold" } else { "" });
    }
    let rest = short - aboard;
    let mut said = vec![format!("{}: {} MU short.", g.name, mu(short))];
    if aboard > 0 {
        said.push(format!("The ore aboard brings {}{}.", mu(aboard), if rest <= 0 { ": enough" } else { "" }));
    }
    let takes = |o: &KnownOre| (rest * 10 + o.price - 1) / o.price;
    let nearer = |a: &&KnownOre, b: &&KnownOre| a.far().total_cmp(&b.far());
    let dearer = |a: &&KnownOre, b: &&KnownOre| b.price.cmp(&a.price);
    let dearest = known.iter().min_by(|a, b| dearer(a, b).then(nearer(a, b)));
    if let Some(dearest) = dearest.filter(|_| rest > 0) {
        let pays = known.iter().filter(|o| takes(o) <= g.room).min_by(|a, b| nearer(a, b).then(dearer(a, b)));
        said.push(match pays {
            Some(o) => format!("{} cubic metres of {} would pay the rest: {}.", cubic(takes(o)), o.name, o.say()),
            None if g.room < 10 => "The hold is full.".to_string(),
            None => {
                let brings = mu((g.room as i64 * dearest.price as i64 / 10) as i32);
                format!("The {} cubic metres of room left, full of {}, bring {brings}: {}.", cubic(g.room), dearest.name, dearest.say())
            }
        });
    }
    said.join(" ")
}
