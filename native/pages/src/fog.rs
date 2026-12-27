// SPDX-License-Identifier: GPL-3.0-only
//! What has been explored, kept correct when time jumps: a rewind takes back what was seen since, and saved states and
//! the game's own saves each have their own record. In doubt it holds less, never more.

use crate::explored::{Explored, Rect};
use std::collections::VecDeque;

/// Records kept for the game's own saves; the oldest goes first.
const SAVES: usize = 32;
/// Marks kept to step back by. Past this many the older half can no longer be taken back.
const LOG: usize = 100_000;
/// Loads of the game's own saves that can be stepped back over.
const EARLIER: usize = 4;

/// The game wrote or read one of its own saves; the number is a checksum of that save.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Slot {
    Saved(u32),
    Loaded(u32),
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum What {
    Seen { map: i32, width: usize, height: usize, rect: Rect },
    Fact(u32),
}

/// What was noted since `base`, from the frame `start` on.
#[derive(Clone, Default, Debug)]
struct Log {
    base: Explored,
    start: u64,
    marks: VecDeque<(u64, What)>,
}

impl Log {
    fn from(base: &Explored, start: u64) -> Log {
        Log { base: base.clone(), start, marks: VecDeque::new() }
    }

    fn push(&mut self, frame: u64, what: What) {
        if self.marks.back().is_some_and(|m| m.1 == what) {
            return;
        }
        self.marks.push_back((frame, what));
        if self.marks.len() > LOG {
            for (_, what) in self.marks.drain(..LOG / 2) {
                note(&mut self.base, what);
            }
            self.start = self.marks[0].0;
        }
    }
}

fn note(all: &mut Explored, what: What) -> bool {
    match what {
        What::Seen { map, width, height, rect } => all.mark(map, width, height, rect),
        What::Fact(fact) => all.learn(fact),
    }
}

#[derive(Default, Debug)]
pub struct Fog {
    explored: Explored,
    log: Log,
    earlier: Vec<Log>,
    saves: VecDeque<(u32, String)>,
    /// The frame expected next.
    next: Option<u64>,
    /// Time went back: `explored` is made anew when play goes on, not at every step back.
    stale: bool,
}

impl Fog {
    pub fn explored(&self) -> &Explored {
        &self.explored
    }

    /// Call this first in every frame.
    pub fn frame(&mut self, frame: u64, slot: Option<Slot>) {
        let expected = self.next.replace(frame + 1);
        match expected {
            Some(expected) if frame < expected => self.stepped_back(frame),
            // A jump ahead, or the first frame there is.
            Some(expected) if frame > expected => self.restart(Explored::default(), frame),
            _ => self.refresh(),
        }
        match slot {
            Some(Slot::Saved(key)) => {
                self.saves.retain(|s| s.0 != key);
                self.saves.push_back((key, self.explored.write()));
                if self.saves.len() > SAVES {
                    self.saves.pop_front();
                }
            }
            Some(Slot::Loaded(key)) => {
                self.stale = false;
                let found = self.saves.iter().find(|s| s.0 == key).map(|s| Explored::read(&s.1));
                self.explored = found.unwrap_or_default();
                let before = std::mem::replace(&mut self.log, Log::from(&self.explored, frame));
                self.earlier.push(before);
                if self.earlier.len() > EARLIER {
                    self.earlier.remove(0);
                }
            }
            None => {}
        }
    }

    /// Notes what this frame's picture shows of a map, in cells.
    pub fn seen(&mut self, map: i32, width: usize, height: usize, rect: Rect) {
        self.note(What::Seen { map, width, height, rect });
    }

    pub fn learn(&mut self, fact: u32) {
        self.note(What::Fact(fact));
    }

    fn note(&mut self, what: What) {
        note(&mut self.explored, what);
        self.log.push(self.next.map_or(0, |n| n - 1), what);
    }

    fn restart(&mut self, explored: Explored, frame: u64) {
        self.log = Log::from(&explored, frame);
        self.earlier.clear();
        self.explored = explored;
        self.stale = false;
    }

    fn stepped_back(&mut self, frame: u64) {
        while frame < self.log.start {
            match self.earlier.pop() {
                Some(before) => self.log = before,
                None => return self.restart(Explored::default(), frame),
            }
        }
        while self.log.marks.back().is_some_and(|m| m.0 >= frame) {
            self.log.marks.pop_back();
        }
        self.stale = true;
    }

    fn refresh(&mut self) {
        if std::mem::take(&mut self.stale) {
            self.explored = self.log.base.clone();
            for (_, what) in &self.log.marks {
                note(&mut self.explored, *what);
            }
        }
    }

    /// What goes into a saved state.
    pub fn save(&mut self) -> String {
        self.refresh();
        self.explored.write()
    }

    /// A saved state was loaded; `frame` is the next one played. Without a record nothing is explored.
    pub fn load(&mut self, record: Option<&str>, frame: u64) {
        self.restart(record.map(Explored::read).unwrap_or_default(), frame);
        self.next = Some(frame);
    }

    /// What is kept beside the game's own saves, a line for each.
    pub fn keep(&self) -> String {
        self.saves.iter().map(|(key, record)| format!("{key:08x} {record}\n")).collect()
    }

    pub fn take_kept(&mut self, text: &str) {
        let read = |line: &str| {
            let (key, record) = line.split_once(' ')?;
            Some((u32::from_str_radix(key, 16).ok()?, record.to_string()))
        };
        self.saves = text.lines().filter_map(read).collect();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn see(fog: &mut Fog, frame: u64, x: i32, slot: Option<Slot>) {
        fog.frame(frame, slot);
        fog.seen(1, 100, 1, Rect { x0: x, y0: 0, x1: x, y1: 0 });
    }

    fn seen(fog: &Fog) -> Vec<i32> {
        (0..100).filter(|&x| fog.explored().map(1).is_some_and(|c| c.has(x, 0))).collect()
    }

    #[test]
    fn what_was_seen_goes_with_time() {
        let mut fog = Fog::default();
        for frame in 0..10 {
            see(&mut fog, frame, frame as i32, None);
        }
        see(&mut fog, 4, 50, None);
        fog.refresh();
        assert_eq!(seen(&fog), [0, 1, 2, 3, 50]);
        see(&mut fog, 5, 51, Some(Slot::Saved(7)));
        see(&mut fog, 6, 52, None);
        // The save holds what was seen before its own frame.
        see(&mut fog, 7, 60, Some(Slot::Loaded(7)));
        assert_eq!(seen(&fog), [0, 1, 2, 3, 50, 60]);
        // Back to before the load.
        see(&mut fog, 6, 70, None);
        fog.refresh();
        assert_eq!(seen(&fog), [0, 1, 2, 3, 50, 51, 70]);
        let state = fog.save();
        let mut other = Fog::default();
        other.load(Some(&state), 900);
        see(&mut other, 900, 80, None);
        assert_eq!(seen(&other), [0, 1, 2, 3, 50, 51, 70, 80]);
        other.take_kept(&fog.keep());
        see(&mut other, 901, 90, Some(Slot::Loaded(7)));
        assert_eq!(seen(&other), [0, 1, 2, 3, 50, 90]);
        // Never seen before: nothing is known.
        see(&mut other, 902, 91, Some(Slot::Loaded(8)));
        assert_eq!(seen(&other), [91]);
    }
}
