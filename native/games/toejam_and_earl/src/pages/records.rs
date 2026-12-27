// SPDX-License-Identifier: GPL-3.0-only
//! Every level's map as it was when a player was last there, kept between plays.

use super::read::CELLS;
use mdpages::Kept;
use shared::serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

pub struct KeptLevel {
    pub seed: i32,
    pub words: Vec<u16>,
    pub seen: Vec<bool>,
    /// Slot, kind, X and Y of what lay on it.
    pub items: Vec<(i32, i32, i32, i32)>,
    pub lifts: Vec<(i32, i32)>,
    /// Where the ship piece was.
    pub piece: Option<(i32, i32)>,
}

/// The name of a level's record.
pub fn name(level: i32) -> String {
    format!("level-{level}")
}

impl KeptLevel {
    fn new(seed: i32) -> KeptLevel {
        KeptLevel { seed, words: vec![0; CELLS], seen: vec![false; CELLS], items: Vec::new(), lifts: Vec::new(), piece: None }
    }

    /// Reads the record's JSON; `seen` is kept as pairs of a value and how often.
    fn read(text: &str) -> Option<KeptLevel> {
        let v: Value = shared::serde_json::from_str(text).ok()?;
        let number = |v: &Value| v.as_i64().map(|n| n as i32);
        let numbers = |v: &Value| v.as_array()?.iter().map(number).collect::<Option<Vec<i32>>>();
        let place = |v: &Value| Some((number(&v["x"])?, number(&v["y"])?));
        let mut k = KeptLevel::new(number(&v["seed"])?);
        let words = numbers(&v["words"])?;
        let seen: Vec<bool> = numbers(&v["seen"])?.chunks_exact(2).flat_map(|p| std::iter::repeat_n(p[0] != 0, p[1].clamp(0, CELLS as i32) as usize)).collect();
        if words.len() != CELLS || seen.len() != CELLS {
            return None;
        }
        k.words = words.iter().map(|&w| w as u16).collect();
        k.seen = seen;
        for i in v["items"].as_array()? {
            let (x, y) = place(i)?;
            k.items.push((number(&i["slot"])?, number(&i["kind"])?, x, y));
        }
        k.lifts = v["lifts"].as_array()?.iter().map(place).collect::<Option<_>>()?;
        k.piece = place(&v["piece"]);
        Some(k)
    }

    fn write(&self, level: i32) -> String {
        let mut seen: Vec<(u8, i32)> = Vec::new();
        for &s in &self.seen {
            match seen.last_mut() {
                Some(run) if run.0 == s as u8 => run.1 += 1,
                _ => seen.push((s as u8, 1)),
            }
        }
        let place = |&(x, y): &(i32, i32)| json!({ "x": x, "y": y });
        json!({
            "level": level,
            "seed": self.seed,
            "words": self.words,
            "seen": seen.iter().flat_map(|&(v, n)| [v as i32, n]).collect::<Vec<_>>(),
            "items": self.items.iter().map(|&(slot, kind, x, y)| json!({ "slot": slot, "kind": kind, "x": x, "y": y })).collect::<Vec<_>>(),
            "lifts": self.lifts.iter().map(place).collect::<Vec<_>>(),
            "piece": self.piece.as_ref().map(place),
        })
        .to_string()
    }
}

#[derive(Default)]
pub struct Records {
    levels: BTreeMap<i32, KeptLevel>,
    unsaved: BTreeSet<i32>,
}

impl Records {
    pub fn new(kept: &Kept) -> Records {
        let levels = (0..=26).filter_map(|l| Some((l, KeptLevel::read(kept.get(&name(l))?)?))).collect();
        Records { levels, unsaved: BTreeSet::new() }
    }

    pub fn levels(&self) -> Vec<i32> {
        self.levels.keys().copied().collect()
    }

    pub fn get(&self, level: i32) -> Option<&KeptLevel> {
        self.levels.get(&level)
    }

    /// The record of the level a player stands on, begun anew when it is another game's.
    pub fn level(&mut self, level: i32, seed: i32) -> &mut KeptLevel {
        let k = self.levels.entry(level).or_insert_with(|| KeptLevel::new(seed));
        if k.seed != seed {
            *k = KeptLevel::new(seed);
        }
        k
    }

    pub fn changed(&mut self, level: i32) {
        self.unsaved.insert(level);
    }

    pub fn forget_seen(&mut self, level: i32) {
        if let Some(k) = self.levels.get_mut(&level).filter(|k| k.seen.contains(&true)) {
            k.seen.fill(false);
            self.changed(level);
        }
    }

    pub fn save(&mut self, kept: &mut Kept) {
        for level in std::mem::take(&mut self.unsaved) {
            if let Some(k) = self.levels.get(&level) {
                kept.set(&name(level), &k.write(level));
            }
        }
    }
}
