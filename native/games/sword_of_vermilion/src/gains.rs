// SPDX-License-Identifier: GPL-3.0-only
//! A thing given or found, and a level gained. Each is told until the hero walks on.

use crate::automap::{is_playing, MENU, STATE};
use crate::compare::{found, is_shopping};
use crate::kit::*;
use crate::offer::{figure, more, row, Answer, Kind, Offer};
use shared::Bytes;

/// Frames for which it is still told once he can walk again.
const FREE: u64 = 480;
const GROWN: [(&str, i32); 7] =
    [("Max HP", MAX_HP), ("Max MP", MAX_MP), ("STR", STR), ("AC", AC), ("INT", INT), ("DEX", DEX), ("LUK", LUK)];
/// The step in a town, the way he faces, the room, and the square and sector outside.
const PLACE: [i32; 8] = [0xc606, 0xc608, 0xc60c, 0xc556, 0xc662, 0xc664, 0xc666, 0xc668];

#[derive(Clone, Copy)]
struct Standing {
    level: i32,
    figures: [i32; 7],
}

struct Last {
    place: [i32; 8],
    menu: i32,
    now: Standing,
    held: [Vec<i32>; 3],
}

#[derive(Default)]
pub struct Gains {
    last: Option<Last>,
    /// How he stood before the level.
    from: Option<Standing>,
    /// The kind of a thing and its word.
    thing: Option<(usize, i32)>,
    until: Option<u64>,
}

impl Gains {
    /// The player tapped the table of a level gained away.
    pub fn level_seen(&mut self) {
        self.from = None;
    }

    fn drop(&mut self) {
        (self.from, self.thing, self.until) = (None, None, None);
    }

    /// To be called at every look, so that the bag and the level before a gain are known.
    pub fn look(&mut self, frame: u64, ram: &[u8], rom: &[u8], t: &Tables) -> Option<Offer> {
        if !is_playing(ram) || ram.u16(MAX_HP) == 0 {
            *self = Gains::default();
            return None;
        }
        let now = Standing { level: ram.u16(LEVEL), figures: GROWN.map(|grown| ram.u16(grown.1)) };
        let held = [GOODS, KIT, BOOK].map(|kind| bag(ram, kind).iter().map(|word| word & 0xff).collect::<Vec<_>>());
        let place = PLACE.map(|at| ram.u16(at));
        let menu = ram.u16(MENU);
        let last = self.last.replace(Last { place, menu, now, held: held.clone() })?;
        if last.place != place || self.from.is_some() && menu != 0 && last.menu == 0 {
            self.drop();
        }
        if now.level > last.now.level {
            self.from.get_or_insert(last.now);
            (self.thing, self.until) = (None, None);
        }
        if !is_shopping(ram) {
            for (kind, ids) in held.iter().enumerate() {
                let count = |list: &[i32], id| list.iter().filter(|&&x| x == id).count();
                let Some(&id) = ids.iter().find(|&&id| count(ids, id) > count(&last.held[kind], id)) else { continue };
                self.drop();
                self.thing = bag(ram, kind).into_iter().find(|word| word & 0xff == id).map(|word| (kind, word));
            }
        }
        if self.from.is_none() && self.thing.is_none() {
            return None;
        }
        if menu == 0 && !FIGHT.contains(&ram.u16(STATE)) && frame > *self.until.get_or_insert(frame + FREE) {
            self.drop();
        }
        if let Some(from) = &self.from {
            return Some(level(from, &now));
        }
        let (kind, word) = self.thing?;
        // Once it is put on, sold, used or dropped the choice is made.
        let mut rest = bag(ram, kind);
        rest.remove(rest.iter().position(|&w| w == word)?);
        // Compared with what he had before it came.
        let mut before = ram.to_vec();
        let words = std::iter::once(rest.len() as i32).chain(rest);
        for (at, word) in (BAGS[kind] as usize..).step_by(2).zip(words) {
            before[at..at + 2].copy_from_slice(&(word as u16).to_be_bytes());
        }
        Some(found(&before, rom, t, kind, word))
    }
}

fn level(from: &Standing, now: &Standing) -> Offer {
    let by = |label| GROWN.iter().position(|grown| grown.0 == label).map_or(0, |i| now.figures[i] - from.figures[i]);
    let line = |((label, _), (&from, &now)): ((&str, i32), (&i32, &i32))| row(label, "", vec![figure(from, now)]);
    let rows = GROWN.into_iter().zip(from.figures.iter().zip(&now.figures)).map(line).collect();
    // A level cuts STR back to the game's most, a worn sword included.
    let told = |label, what| format!("{} {} {what}", n(by(label).abs()), if by(label) < 0 { "less" } else { "more" });
    let blocked = blocks(now.figures[3]) - blocks(from.figures[3]);
    let mut answer = Answer::new(format!("{}, {}", told("STR", "damage a hit"), told("Max HP", "HP")), i32::from(by("STR") >= 0));
    if blocked != 0 {
        answer = answer.note(format!("Blocks {} HP {} of each hit", n(blocked.abs()), more(blocked)));
    }
    answer.rows(rows, ["Before", "Now"]).offer(Kind::Level, "Level gained", format!("Level {} to {}", from.level + 1, now.level + 1))
}
