// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show, read from the cartridge and work RAM, and the way the hero has come across the page.
//!
//! The trail is what "cleared" means. It grows as the game moves from panel to panel, is cut back when the game goes
//! back to a panel on it, and after a loaded state keeps only the panels that lie on every way to the hero's. A rewind
//! into this run's own past is told from such a state by the frame count and by where the hero stood then.

use crate::card::{card, Card};
use crate::comic::{self, Page};
use crate::memory::*;
use shared::{Bytes, View};
use std::rc::Rc;

/// How many looks at the game are remembered for telling a rewind: some minutes of play.
const LOOKS: usize = 12000;
/// A later frame than this after the last one read means another moment.
const GAP: u64 = 16;

#[derive(Clone, Copy, Default)]
pub struct Spot {
    pub x: i32,
    pub y: i32,
}

#[derive(Default)]
pub struct Trail {
    /// The page, 0 to 5, or -1 outside play.
    pub index: i32,
    /// The panel the hero is in, or -1.
    pub here: i32,
    /// The panels behind him, in order, the one he is in last.
    pub trail: Vec<i32>,
    /// His feet on the page.
    pub hero: Option<Spot>,
    /// Items lying in the panel he is in.
    pub floor: Vec<Spot>,
    /// Whether the game still holds a hidden item in the panel he is in.
    pub hidden: bool,
}

#[derive(Default)]
pub struct Hint {
    /// The player's switch, off until turned on.
    pub on: bool,
    /// Whether this frame, as it stands, has a hint.
    pub offered: bool,
    /// 0 closed, 1 the nudge, 2 the answer as well.
    pub opened: i32,
    /// The words opened so far, so that nothing is given away.
    pub nudge: &'static str,
    pub answer: &'static str,
}

#[derive(Default)]
pub struct Sight {
    pub card: Card,
    pub page: Trail,
    /// The page's panels, none outside play.
    pub layout: Option<Rc<Page>>,
    pub hints: Hint,
    /// Which hint is offered, and its words.
    pub hint: Option<((i32, i32, usize), &'static str, &'static str)>,
}

say::fields!(Spot { x, y });
say::fields!(Trail { index, here, trail, hero, floor, hidden });
say::fields!(Hint { on, offered, opened, nudge, answer });
say::fields!(Sight { card, page, layout, hints });

#[derive(Default)]
pub struct Reader {
    /// The cartridge's pages, once read.
    pages: Option<Vec<Rc<Page>>>,
    index: i32,
    trail: Vec<i32>,
    last_frame: u64,
    jumped: bool,
    /// Where the hero stood at each look: frame, panel, feet.
    looks: Vec<(u64, i32, Spot)>,
    /// The trail whenever it changed.
    trails: Vec<(u64, Vec<i32>)>,
}

impl Reader {
    /// The cartridge's pages, none before the first read.
    pub fn pages(&self) -> &[Rc<Page>] {
        self.pages.as_deref().unwrap_or(&[])
    }

    /// Another moment was loaded.
    pub fn jumped(&mut self) {
        self.jumped = true;
    }

    /// The trail as it stood at `frame`, when the state just loaded is this run's own past.
    fn own_past(&mut self, frame: u64, here: i32, me: Spot) -> Option<Vec<i32>> {
        let at = self.looks.iter().rposition(|l| l.0 <= frame)?;
        let before = self.looks[at];
        let after = if before.0 == frame { before } else { *self.looks.get(at + 1)? };
        // Between two looks he can have moved eight pixels a frame at most.
        let slack = (8 * (after.0 - before.0) as i32).min(64);
        let between = |v: i32, a: i32, b: i32| v >= a.min(b) - slack && v <= a.max(b) + slack;
        let near = between(me.x, before.2.x, after.2.x) && between(me.y, before.2.y, after.2.y);
        if (before.1 != here && after.1 != here) || !near {
            return None;
        }
        let then = self.trails.iter().rposition(|t| t.0 <= after.0 && t.1.last() == Some(&here))?;
        self.looks.truncate(at + 1);
        self.trails.truncate(then + 1);
        Some(self.trails[then].1.clone())
    }

    fn follow_trail(&mut self, page: &Page, index: i32, here: i32, me: Spot, frame: u64) {
        let forget = |reader: &mut Reader| {
            reader.looks.clear();
            reader.trails.clear();
        };
        let last = self.trail.last().copied();
        if index != self.index || last.is_none() {
            self.trail = comic::surely_visited(page, here);
            forget(self);
        } else if self.jumped {
            let walked = self.own_past(frame, here, me);
            if walked.is_none() {
                forget(self);
            }
            self.trail = walked.unwrap_or_else(|| comic::surely_visited(page, here));
        } else if Some(here) != last {
            let stepped = last.and_then(|l| page.panels.get(l as usize)).is_some_and(|p| p.exits.iter().any(|e| e.to == Some(here)));
            match self.trail.iter().position(|&p| p == here) {
                Some(at) => self.trail.truncate(at + 1),
                None if stepped => self.trail.push(here),
                None => self.trail = comic::surely_visited(page, here),
            }
        }
        (self.index, self.jumped) = (index, false);
        while self.looks.last().is_some_and(|l| l.0 >= frame) {
            self.looks.pop();
        }
        self.looks.push((frame, here, me));
        if self.looks.len() > LOOKS {
            self.looks.drain(..LOOKS / 2);
        }
        if self.trails.last().is_none_or(|t| t.1 != self.trail) {
            self.trails.push((frame, self.trail.clone()));
        }
    }
}

impl View for Reader {
    type Seen = Sight;

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Sight {
        let pages = self.pages.get_or_insert_with(|| comic::pages(rom).into_iter().map(Rc::new).collect());
        if frame < self.last_frame || frame > self.last_frame + GAP {
            self.jumped = true;
        }
        self.last_frame = frame;
        let card = card(rom, ram);
        let me = hero(ram).map(|t| Spot { x: t.x, y: t.y });
        let index = ram.u16(PAGE);
        let here = ram.u16(PANEL);
        let layout = pages.get(index as usize).filter(|p| p.panels.get(here as usize).is_some()).cloned();
        // Outside play the trail is not forgotten: the title and a pause come and go.
        let outside = Sight { card, page: Trail { index: -1, here: -1, ..Trail::default() }, ..Sight::default() };
        let (Some(me), Some(layout)) = (me, layout) else { return outside };
        self.follow_trail(&layout, index, here, me, frame);

        let all = things(ram);
        let frame_of = &layout.panels[here as usize];
        let hidden = all.iter().any(|t| {
            let inside = t.x >= frame_of.left && t.x <= frame_of.right && t.y >= frame_of.top - 16 && t.y <= frame_of.bottom;
            t.kind == HIDDEN_ITEM && inside
        });
        let in_hand = ITEM_SLOTS.map(|slot| ram.u16(slot));
        let floor = all.iter().filter(|t| is_item(t.kind) && t.kind != HIDDEN_ITEM && !in_hand.contains(&t.at));
        let floor = floor.map(|t| Spot { x: t.x, y: t.y }).collect();
        // A broken thing that keeps its place (step $FFFF) and a switch already pulled (step 1) no longer count.
        let standing: Vec<i32> =
            all.iter().filter(|t| t.step != 0xffff && !(t.kind == 0x4000 && t.step == 1)).map(|t| t.kind).collect();
        let full = item_slots(ram).iter().all(|&kind| kind != 0);
        let hint = crate::hints::hint(index, here, &standing, me.y, full).map(|(n, nudge, answer)| ((index, here, n), nudge, answer));
        Sight {
            page: Trail { index, here, trail: self.trail.clone(), hero: Some(me), floor, hidden },
            hints: Hint { offered: hint.is_some(), ..Hint::default() },
            hint,
            layout: Some(layout),
            ..outside
        }
    }
}
