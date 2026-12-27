// SPDX-License-Identifier: GPL-3.0-only
//! All that the pages show, read from the game, and what is kept between plays: the squares seen, and what the player asked
//! to be told.

use crate::atlas::Atlas;
use crate::automap::{is_playing, mark_seen, Guide, Land, LandView, MapView};
use crate::compare::asked;
use crate::fight::Fight;
use crate::gains::Gains;
use crate::kit::Tables;
use crate::offer::Offer;
use crate::party::{Party, Travel};
use crate::story::Story;
use crate::world::World;
use mdpages::explored::Explored;
use shared::follow::{Around, Follow, Frame, Records};
use shared::serde_json::{json, Value};
use shared::View;

/// Names of the records, the same in every version of the app.
const SEEN: &str = "seen.json";
const GUIDE: &str = "guide.json";

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Views {
    pub on: bool,
    pub map: MapView,
    pub party: Party,
    pub travel: Travel,
    pub guide: Option<Guide>,
    pub story: Option<Story>,
    pub fight: Option<Fight>,
    pub land: Option<LandView>,
    pub compare: Option<Offer>,
}
say::fields!(Views { on, map, party, travel, guide, story, fight, land, compare });

/// The cartridge's own tables.
struct Tomes {
    world: World,
    atlas: Atlas,
    tables: Tables,
}

#[derive(Default)]
pub struct Reader {
    records: Option<Records>,
    tomes: Option<Tomes>,
    seen: Explored,
    land: Land,
    pub guide: Guide,
    pub gains: Gains,
}

impl Reader {
    pub fn set_guide(&mut self, guide: Guide) {
        self.guide = guide;
        let Guide { how, signs, towns } = guide;
        self.keep(GUIDE, json!({ "how": how, "signs": signs, "towns": towns }));
    }

    fn keep(&mut self, name: &str, record: Value) {
        if let Some(records) = &mut self.records {
            records.keep(name, &record);
        }
    }
}

impl View for Reader {
    type Seen = Views;

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Views {
        if self.tomes.is_none() {
            return Views::default();
        }
        if mark_seen(ram, &mut self.seen) {
            let seen = json!(self.seen.write());
            self.keep(SEEN, seen);
        }
        let Some(Tomes { world, atlas, tables }) = &self.tomes else { return Views::default() };
        let story = is_playing(ram).then(|| Story::read(ram));
        let goal = story.as_ref().and_then(|story| story.at);
        let map = MapView::read(ram, world, atlas, &self.seen, &mut self.land, self.guide, goal);
        let party = Party::read(ram, world);
        let gain = self.gains.look(frame, ram, rom, tables);
        let mut travel = Travel::read(ram, &map, &party);
        // The first towns have hints of their own; after them the story's next aim stands there.
        if let Some(story) = story.as_ref().filter(|_| !travel.place.is_empty() && travel.hint.is_empty()) {
            travel.hint = format!("{}.", story.aim);
        }
        let land = story.is_some().then(|| {
            self.land.read(ram, world, &self.seen);
            self.land.view(ram, self.guide, goal)
        });
        Views {
            on: map.on || party.on,
            travel,
            guide: Some(self.guide),
            fight: Fight::read(ram, rom, tables, atlas),
            compare: asked(ram, rom, tables).or(gain),
            land,
            story,
            map,
            party,
        }
    }

    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(self)
    }
}

impl Follow for Reader {
    fn open(&mut self, rom: &[u8], _now: u64, around: Around) {
        let mut records = Records::new(around.notes);
        let guide = records.value(GUIDE);
        let asks = |name: &str| guide[name] == true;
        let tomes = World::read(rom).and_then(|world| {
            Some(Tomes { atlas: Atlas::read(rom, &world), tables: Tables::read(rom, &world)?, world })
        });
        *self = Reader {
            tomes,
            seen: Explored::read(records.value(SEEN).as_str().unwrap_or("")),
            guide: Guide { how: asks("how"), signs: asks("signs"), towns: asks("towns") },
            records: Some(records),
            ..Reader::default()
        };
    }

    fn jumped(&mut self, _at: Frame, _name: &str) {
        // What was seen before is not play that led here.
        self.gains = Gains::default();
    }

    fn act(&mut self, action: &Value, _now: u64) {
        if action["levelSeen"] == true {
            self.gains.level_seen();
        }
        if let Some(asked) = action["guide"].as_object() {
            let turn = |name: &str, was: bool| asked.get(name).map_or(was, |value| *value == true);
            let Guide { how, signs, towns } = self.guide;
            self.set_guide(Guide { how: turn("how", how), signs: turn("signs", signs), towns: turn("towns", towns) });
        }
    }
}
