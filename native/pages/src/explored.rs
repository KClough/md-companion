// SPDX-License-Identifier: GPL-3.0-only
//! What the player has seen of each map, and what they have found out.

use std::collections::{BTreeMap, BTreeSet};

/// The longest side of a map, in cells.
const MOST: usize = 1024;

#[derive(Clone, Debug, PartialEq)]
pub struct Cells {
    pub width: usize,
    pub height: usize,
    /// Row by row.
    pub seen: Vec<bool>,
}

impl Cells {
    fn new(width: usize, height: usize) -> Cells {
        Cells { width, height, seen: vec![false; width * height] }
    }

    pub fn has(&self, x: i32, y: i32) -> bool {
        let inside = x >= 0 && y >= 0 && (x as usize) < self.width && (y as usize) < self.height;
        inside && self.seen[y as usize * self.width + x as usize]
    }

    pub fn any(&self) -> bool {
        self.seen.contains(&true)
    }

    /// The lengths of the runs of cells, unseen and seen in turn, beginning with unseen. A last unseen run is left out.
    fn runs(&self) -> String {
        let mut runs: Vec<String> = self.seen.chunk_by(|a, b| a == b).map(|run| base36(run.len() as u64)).collect();
        if self.seen[0] {
            runs.insert(0, "0".into());
        }
        if !self.seen[self.seen.len() - 1] {
            runs.pop();
        }
        runs.join(",")
    }

    fn read(width: usize, height: usize, runs: &str) -> Option<Cells> {
        let mut cells = Cells::new(width, height);
        let mut at = 0;
        for (i, run) in runs.split(',').enumerate() {
            let next = at + usize::from_str_radix(run, 36).ok()?;
            cells.seen.get_mut(at..next)?.fill(i % 2 == 1);
            at = next;
        }
        Some(cells)
    }
}

/// A number in the digits 0 to 9 and a to z.
pub fn base36(mut n: u64) -> String {
    let mut digits = Vec::new();
    loop {
        digits.push(b"0123456789abcdefghijklmnopqrstuvwxyz"[(n % 36) as usize]);
        n /= 36;
        if n == 0 {
            break;
        }
    }
    digits.iter().rev().map(|&d| char::from(d)).collect()
}

/// Cells from the first corner to the last, both included.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x0: i32,
    pub y0: i32,
    pub x1: i32,
    pub y1: i32,
}

/// The cells of 8 by 8 pixels that a view of this size shows with its corner at this pixel of the map.
pub fn cells_shown([x, y]: [i32; 2], [width, height]: [i32; 2]) -> Rect {
    Rect { x0: x >> 3, y0: y >> 3, x1: (x + width - 1) >> 3, y1: (y + height - 1) >> 3 }
}

#[derive(Clone, Default, Debug, PartialEq)]
pub struct Explored {
    maps: BTreeMap<i32, Cells>,
    /// A map that changed its size, as it was before: it may change back.
    shelved: BTreeMap<i32, Cells>,
    facts: BTreeSet<u32>,
}

impl Explored {
    pub fn map(&self, map: i32) -> Option<&Cells> {
        self.maps.get(&map)
    }

    /// Notes that cells were seen; true when some were new.
    pub fn mark(&mut self, map: i32, width: usize, height: usize, rect: Rect) -> bool {
        if !(1..=MOST).contains(&width) || !(1..=MOST).contains(&height) {
            return false;
        }
        if self.maps.get(&map).is_none_or(|c| (c.width, c.height) != (width, height)) {
            let back = self.shelved.remove(&map).filter(|c| (c.width, c.height) == (width, height));
            let mut fresh = back.unwrap_or_else(|| Cells::new(width, height));
            if let Some(old) = self.maps.remove(&map) {
                for i in (0..old.seen.len()).filter(|&i| old.seen[i]) {
                    let (x, y) = (i % old.width, i / old.width);
                    if x < width && y < height {
                        fresh.seen[y * width + x] = true;
                    }
                }
                self.shelved.insert(map, old);
            }
            self.maps.insert(map, fresh);
        }
        let Some(cells) = self.maps.get_mut(&map) else { return false };
        let span = |from: i32, to: i32, most: usize| from.max(0) as usize..(to + 1).clamp(0, most as i32) as usize;
        let mut new = false;
        for y in span(rect.y0, rect.y1, height) {
            for x in span(rect.x0, rect.x1, width) {
                new |= !std::mem::replace(&mut cells.seen[y * width + x], true);
            }
        }
        new
    }

    /// Notes something found out, by a number of the game's own; true when it is new.
    pub fn learn(&mut self, fact: u32) -> bool {
        self.facts.insert(fact)
    }

    pub fn knows(&self, fact: u32) -> bool {
        self.facts.contains(&fact)
    }

    pub fn facts(&self) -> impl Iterator<Item = u32> + '_ {
        self.facts.iter().copied()
    }

    /// The text it is stored as. Saved states hold it, so the form must not change.
    pub fn write(&self) -> String {
        let mut parts = vec!["1".to_string()];
        let numbers: BTreeSet<_> = self.maps.keys().chain(self.shelved.keys()).collect();
        for map in numbers {
            // The later of two of the same number is the one in use.
            for cells in [self.shelved.get(map), self.maps.get(map)].into_iter().flatten().filter(|c| c.any()) {
                parts.push(format!("{map}:{}:{}:{}", cells.width, cells.height, cells.runs()));
            }
        }
        if !self.facts.is_empty() {
            let facts: Vec<_> = self.facts.iter().map(|&f| base36(f.into())).collect();
            parts.push(format!("f:{}", facts.join(",")));
        }
        parts.join(";")
    }

    /// Reads what `write` made. Damaged parts are left out.
    pub fn read(text: &str) -> Explored {
        let mut all = Explored::default();
        let mut parts = text.split(';');
        if parts.next() != Some("1") {
            return all;
        }
        for part in parts {
            if let Some(facts) = part.strip_prefix("f:") {
                all.facts.extend(facts.split(',').filter_map(|f| u32::from_str_radix(f, 36).ok()));
            } else if let Some((map, cells)) = map_of(part) {
                if let Some(earlier) = all.maps.insert(map, cells) {
                    all.shelved.insert(map, earlier);
                }
            }
        }
        all
    }
}

fn map_of(part: &str) -> Option<(i32, Cells)> {
    let mut fields = part.split(':');
    let map = fields.next()?.parse().ok().filter(|m| *m >= 0)?;
    let mut side = || fields.next()?.parse().ok().filter(|n| (1..=MOST).contains(n));
    let (width, height) = (side()?, side()?);
    Some((map, Cells::read(width, height, fields.next()?)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_record_comes_back_as_it_was_kept() {
        let mut all = Explored::default();
        assert!(all.mark(16, 40, 30, Rect { x0: -3, y0: 0, x1: 5, y1: 2 }));
        assert!(!all.mark(16, 40, 30, Rect { x0: 0, y0: 0, x1: 5, y1: 2 }));
        assert!(all.mark(7, 4, 4, Rect { x0: 3, y0: 3, x1: 90, y1: 90 }));
        assert!(all.learn(1234) && !all.learn(1234));
        // The map grew: what was seen of it stays seen, and the smaller one is not forgotten.
        assert!(all.mark(16, 60, 30, Rect { x0: 50, y0: 0, x1: 51, y1: 0 }));
        assert_eq!(all.write(), "1;7:4:4:f,1;16:40:30:0,6,y,6,y,6;16:60:30:0,6,18,2,8,6,1i,6;f:ya");
        assert_eq!(Explored::read(&all.write()), all);
        assert_eq!(Explored::read("1;5:9:9:zz;x;3:0:4:1;f:!"), Explored::default());
    }
}
