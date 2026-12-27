// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show, read every few frames, with what has been visited, offered and seen.

use crate::builds;
use crate::guide::{self, Guide};
use crate::layer::{self, Which};
use crate::status::{self, Records, Status};
use crate::story::{self, AREA, ROOM};
use shared::serde_json::{self, json, Value};
use shared::pages::PictureShown;
use shared::{Bytes, View};
use std::collections::BTreeMap;

/// A part of a room that is seen as one: 16 blocks by 12.
pub const CHUNK: [i32; 2] = [256, 192];
/// The camera's words in plane A's record.
const CAMERA: i32 = 4;
/// What the console's play field shows of the room under the status bar.
const FIELD_HEIGHT: i32 = 160;

#[derive(Clone, Debug, PartialEq)]
pub struct MapView {
    /// The room's size in pixels.
    pub width: i32,
    pub height: i32,
    /// Shion's place in it.
    pub x: i32,
    pub y: i32,
    /// Parts across, and the ones seen, numbered across then down.
    pub across: i32,
    pub seen: Vec<i32>,
    /// Parts not seen are dark.
    pub hidden: bool,
}
say::fields!(MapView { width, height, x, y, across, seen, hidden });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Views {
    pub on: bool,
    /// A cartridge whose tables do not read.
    pub other_version: bool,
    pub status: Status,
    pub guide: Option<Guide>,
    pub map: Option<MapView>,
}

impl say::Say for Views {
    fn say(&self, at: &str, out: &mut String) {
        let s = &self.status;
        let other = self.other_version.then_some(true);
        let fields: [(&str, &dyn say::Say); 16] = [
            ("on", &self.on), ("other_version", &other), ("health", &s.health), ("largest", &s.largest), ("gold", &s.gold),
            ("goal", &s.goal), ("stats", &s.stats), ("slots", &s.slots), ("magic", &s.magic), ("quick", &s.quick),
            ("items", &s.items), ("shop", &s.shop), ("area", &s.area), ("room", &s.room), ("visited", &s.visited),
            ("guide", &self.guide),
        ];
        let mut all: Vec<(String, &dyn say::Say)> = fields.into_iter().map(|(name, field)| (name.into(), field)).collect();
        all.push(("map".into(), &self.map));
        say::named(all, at, out);
    }
}

/// The room on show: area and room, as `Reader::seen` names it.
pub fn room_key(area: i32, room: i32) -> String {
    format!("wb:{area}-{room}")
}

/// The room's size in pixels, from the largest block column and row in plane A's record. None without a room.
pub fn room_size(ram: &[u8]) -> Option<[i32; 2]> {
    let record = layer::record(&builds::WESTERN, Which::Room);
    (ram.u16(record + 0x22) != 0).then(|| [(ram.u16(record + 0x44) + 1) * 16, ((ram.u16(record + 0x46) >> 6) + 1) * 16])
}

/// The parts of the room that the picture shows now.
fn parts_in_view(ram: &[u8], [width, height]: [i32; 2], picture: Option<PictureShown>) -> impl Iterator<Item = i32> {
    let record = layer::record(&builds::WESTERN, Which::Room);
    let shown = picture.unwrap_or(PictureShown { width: 256, ..Default::default() });
    let before = [shown.left, shown.top];
    let field = [shown.width, FIELD_HEIGHT + shown.height - 224];
    let at = [0, 1].map(|axis| ram.u16(record + CAMERA + axis as i32 * 2) - layer::CAMERA_ORIGIN - before[axis]);
    let across = (width + CHUNK[0] - 1) / CHUNK[0];
    let sizes = [across, (height + CHUNK[1] - 1) / CHUNK[1]];
    let [columns, rows] = [0, 1].map(|axis| {
        let last = (at[axis] + field[axis] - 1).div_euclid(CHUNK[axis]).min(sizes[axis] - 1);
        at[axis].div_euclid(CHUNK[axis]).max(0)..=last
    });
    rows.flat_map(move |row| columns.clone().map(move |column| row * across + column))
}

#[derive(Default)]
pub struct Reader {
    /// The things' names, read once; none for a cartridge whose names do not read.
    names: Option<Option<Vec<String>>>,
    pub records: Records,
    /// The parts of each room seen, by the room's key.
    pub seen: BTreeMap<String, Vec<i32>>,
    /// `seen` has grown since this was last put back.
    pub grown: bool,
    /// Parts not seen are dark.
    pub hidden: bool,
    /// None for the console's own.
    pub picture: Option<PictureShown>,
}

impl Reader {
    /// The things' names, once the cartridge's have been read.
    pub fn names(&self) -> Option<&[String]> {
        self.names.as_ref()?.as_deref()
    }

    /// Takes what `seen_record` wrote.
    pub fn read_seen(&mut self, words: &str) {
        let value: Value = serde_json::from_str(words).unwrap_or_default();
        self.seen = status::read_lists(&value["seen"], 4096);
        self.hidden = value["hidden"] == true;
    }

    pub fn seen_record(&self) -> String {
        json!({ "seen": self.seen, "hidden": self.hidden }).to_string()
    }

    fn map(&mut self, ram: &[u8]) -> Option<MapView> {
        let size = room_size(ram)?;
        let list = self.seen.entry(room_key(i32::from(ram[AREA]), i32::from(ram[ROOM]))).or_default();
        for part in parts_in_view(ram, size, self.picture) {
            if !list.contains(&part) {
                list.push(part);
                self.grown = true;
            }
        }
        let [x, y] = story::shion_at(ram);
        let across = (size[0] + CHUNK[0] - 1) / CHUNK[0];
        Some(MapView { width: size[0], height: size[1], x, y, across, seen: list.clone(), hidden: self.hidden })
    }
}

impl View for Reader {
    type Seen = Views;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Views {
        let build = builds::of(rom);
        let ram = build.map(|build| builds::western_ram(build, ram));
        let playing = ram.as_deref().filter(|ram| status::in_game(ram));
        let map = playing.and_then(|ram| self.map(ram));
        let names = self.names.get_or_insert_with(|| build.and_then(|build| status::thing_names(build, rom)));
        let (Some(build), Some(names)) = (build, names.as_deref()) else {
            return Views { other_version: true, ..Views::default() };
        };
        let Some(ram) = playing else { return Views::default() };
        let status = status::read(build, rom, ram, names, &mut self.records);
        let guide = guide::read(build, rom, ram, names, &status, &mut self.records);
        Views { on: true, other_version: false, status, guide: Some(guide), map }
    }
}
