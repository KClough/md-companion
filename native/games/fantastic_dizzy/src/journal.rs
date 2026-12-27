// SPDX-License-Identifier: GPL-3.0-only
//! What this playthrough has shown: the screens the player saw, the stars that came into the picture, and what Dizzy put
//! down. It is part of every saved state and goes back with a rewind. Nothing is guessed from a difference across a load.

use crate::area::{self, CAMERA_X, HEIGHT, IN_PLAY};
use crate::pickups::{pickups, placed, Pickup, STAR};
use crate::things::{self, Lying, CARRIED};
use crate::told::Told;
use mdpages::explored::{Explored, Rect};
use shared::pages::PictureShown;
use shared::serde_json::{self, json, Value};
use shared::Bytes;
use widescreen::{is_dark, Machine};

/// The width of the console's picture, and of the screens an area is divided into.
pub const SCREEN: i32 = 320;
/// The list of sprites in video memory in play.
const SPRITES: i32 = 0xd800;
/// Work RAM: how far the pack still slides, in either direction.
const SLIDES: [i32; 2] = [0x80ce, 0x80d0];
/// Moments kept to go back to.
const MOST: usize = 512;

/// Something put down, where it lies.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Drop {
    pub index: i32,
    pub area: i32,
    pub x: i32,
    pub y: i32,
}

impl Drop {
    pub fn remains(&self, ram: &[u8]) -> bool {
        things::area(ram, self.index) == self.area && things::place(ram, self.index) == [self.x, self.y]
    }
}

#[derive(Clone, Default, PartialEq)]
pub struct Record {
    /// An area is as many cells wide as it has screens, and one high. A fact is a star, by its number.
    pub seen: Explored,
    /// The last one first.
    pub drops: Vec<Drop>,
    /// The object picked up last, until something is put down.
    pub picked: Option<i32>,
}

impl Record {
    pub fn write(&self) -> String {
        let drops: Vec<Value> = self.drops.iter().map(|d| json!({ "index": d.index, "area": d.area, "x": d.x, "y": d.y })).collect();
        let mut record = json!({ "seen": self.seen.write(), "drops": drops });
        if let Some(picked) = self.picked {
            record["picked"] = picked.into();
        }
        record.to_string()
    }

    /// An empty one for a state from before there was a record.
    pub fn read(text: &str) -> Record {
        let record: Value = serde_json::from_str(text).unwrap_or_default();
        let number = |of: &Value, name: &str| of[name].as_i64().map(|n| n as i32);
        let drop = |d: &Value| {
            let index = number(d, "index").filter(|n| (0..things::COUNT).contains(n))?;
            Some(Drop { index, area: number(d, "area")?, x: number(d, "x")?, y: number(d, "y")? })
        };
        Record {
            seen: Explored::read(record["seen"].as_str().unwrap_or("")),
            drops: record["drops"].as_array().map_or(Vec::new(), |all| all.iter().filter_map(drop).collect()),
            picked: number(&record, "picked"),
        }
    }
}

/// The screens of an area that the picture shows, with the console's left edge at this pixel.
pub fn screens(left: i32, picture: PictureShown) -> [i32; 2] {
    let left = left - picture.left;
    [left, left + picture.width - 1].map(|x| x.max(0) / SCREEN)
}

pub fn slides(ram: &[u8]) -> bool {
    SLIDES.iter().any(|&at| ram.u16(at) != 0)
}

/// Whether the chip shows this sprite.
pub fn is_shown(vram: &[u8], x: i32, y: i32, size: i32, attr: i32) -> bool {
    let list = (SPRITES..SPRITES + 640).step_by(8);
    let mut last = false;
    list.take_while(|at| !std::mem::replace(&mut last, vram.u8(at + 3) == 0))
        .any(|at| [vram.u16(at + 6) - 128, vram.u16(at) - 128, vram.u8(at + 2), vram.u16(at + 4)] == [x, y, size, attr])
}

#[derive(Default)]
pub struct Journal {
    pub record: Record,
    /// The record as it was from each frame on, the last one last.
    before: Vec<(u64, Record)>,
    /// What is on its way out of the pack and into it, while the pictures slide.
    out: Option<i32>,
    into: Option<i32>,
    /// The stars of the area with this number.
    stars: Option<(i32, Vec<Pickup>)>,
}

impl Journal {
    /// Another moment: the record of `frame`, or the one that came with a saved state.
    pub fn jumped(&mut self, frame: u64, with: Option<&str>) {
        if let Some(text) = with {
            *self = Journal { record: Record::read(text), ..Journal::default() };
            return;
        }
        self.before.retain(|(from, _)| *from <= frame);
        self.record = self.before.last().map_or(Record::default(), |(_, record)| record.clone());
        (self.out, self.into) = (None, None);
    }

    /// After every frame. True when the record has changed.
    pub fn after_frame(&mut self, m: &Machine, frame: u64, told: &Told, picture: PictureShown) -> bool {
        if told.new_game {
            self.record = Record::default();
            (self.out, self.into) = (None, None);
        }
        self.out = told.dropped.or(self.out);
        self.into = told.picked.or(self.into);
        if m.ram.u8(IN_PLAY) == 1 {
            self.record.drops.retain(|d| d.remains(m.ram));
            self.look(m, picture);
        }
        let new = self.before.last().is_none_or(|(_, record)| *record != self.record);
        if new {
            self.before.push((frame, self.record.clone()));
            if self.before.len() > MOST {
                self.before.remove(0);
            }
        }
        new
    }

    fn look(&mut self, m: &Machine, picture: PictureShown) {
        let Some((area, width)) = area::loaded(m.rom, m.ram).filter(|_| !is_dark(m.vdp)) else { return };
        if self.stars.as_ref().is_none_or(|(of, _)| *of != area) {
            self.stars = Some((area, pickups(m.rom, area).into_iter().filter(|p| p.kind == STAR).collect()));
        }
        let camera = m.ram.u16(CAMERA_X);
        let record = &mut self.record;
        let [x0, x1] = screens(camera + 1, picture);
        record.seen.mark(area, (width as usize).div_ceil(10), 1, Rect { x0, x1, y0: 0, y1: 0 });
        for star in self.stars.iter().flat_map(|(_, stars)| stars) {
            let whole = star.x >= camera && star.x + 16 <= camera + SCREEN && star.y + 16 <= HEIGHT;
            if whole && !record.seen.knows(star.id as u32) {
                let shown = placed(m.ram, star, camera).is_some_and(|s| is_shown(&m.vdp.vram[..], s.x, s.y, s.size, s.attr));
                shown.then(|| record.seen.learn(star.id as u32));
            }
        }
        // Until the pack stands still an object is neither here nor there.
        if slides(m.ram) {
            return;
        }
        let carried = |index: i32| CARRIED.iter().any(|&at| m.ram.u16(at) == index);
        if let Some(index) = self.out.take() {
            let lies = things::lies(m.ram, index).filter(|t| things::area(m.ram, index) == area && t.x < width * 32);
            if let Some(Lying { x, y, .. }) = lies.filter(|_| !carried(index)) {
                record.drops.retain(|d| d.index != index);
                record.drops.insert(0, Drop { index, area, x, y });
                record.picked = None;
            }
        }
        self.record.picked = self.into.take().filter(|&index| carried(index)).or(self.record.picked);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_record_comes_back_as_earlier_versions_wrote_it() {
        let text = r#"{"seen":"1;21:1:1:0,1;f:1q","drops":[{"index":3,"area":0,"x":700,"y":152}],"picked":2}"#;
        let record = Record::read(text);
        assert!(record.seen.knows(62) && record.seen.map(21).is_some_and(|cells| cells.has(0, 0)));
        assert_eq!((record.drops[0].index, record.drops[0].x, record.picked), (3, 700, Some(2)));
        assert!(Record::read(&record.write()) == record);
        assert!(Record::read("") == Record::default());
        assert!(Record::read(r#"{"drops":[{"index":700,"area":0,"x":0,"y":0}]}"#).drops.is_empty());
    }

    #[test]
    fn a_rewind_takes_back_what_came_later() {
        let mut journal = Journal::default();
        let record = |picked| Record { picked: Some(picked), ..Record::default() };
        journal.before = vec![(10, record(1)), (20, record(2))];
        journal.jumped(15, None);
        assert!(journal.record == record(1));
        journal.jumped(5, None);
        assert!(journal.record == Record::default());
    }
}
