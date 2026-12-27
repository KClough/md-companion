// SPDX-License-Identifier: GPL-3.0-only
//! What the map tells beyond what the player has found: a choice for each thing, none of which switches another on, and all
//! of them off for a new player.

use mdpages::Kept;
use shared::pages::Row;
use shared::serde_json::Value;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MapChoices {
    /// Every square of the floor, without names; chests and secret walls stay hidden.
    pub layout: bool,
    /// What stands on the floor and where it leads, by letter.
    pub names: bool,
    /// The green way to the next goal.
    pub way: bool,
    /// Walls the party can walk through.
    pub walls: bool,
    /// Every chest of the floor, or also what each shut one holds.
    pub chests: &'static str,
    /// How the map opens: large squares round the party, or the whole floor.
    pub view: &'static str,
}

impl Default for MapChoices {
    /// Only what the player has found.
    fn default() -> Self {
        MapChoices { layout: false, names: false, way: false, walls: false, chests: "off", view: "near" }
    }
}

pub const LAYOUT: Row = Row {
    name: "map-layout",
    label: "Whole layout",
    choices: &[("off", "Off"), ("on", "On")],
    normal: "off",
    hint: "Gives away the shape of the floor: every square with its doors, stairs, holes and fountains. No names, no chests, no secret walls. The map's Unexplored button is the same choice.",
};
pub const NAMES: Row = Row {
    name: "map-names",
    label: "Names of places",
    choices: &[("off", "Off"), ("on", "On")],
    normal: "off",
    hint: "Gives away what you have not found: where stairs and holes lead, which key a door needs, fountains, altars and guardians, by letter.",
};
pub const WAY: Row = Row {
    name: "map-way",
    label: "Way to the goal",
    choices: &[("off", "Off"), ("on", "On")],
    normal: "off",
    hint: "Gives away where to go next: a green line to the next goal, also over squares you have not walked.",
};
pub const WALLS: Row = Row {
    name: "map-walls",
    label: "Secret walls",
    choices: &[("off", "Off"), ("on", "On")],
    normal: "off",
    hint: "Gives away the walls you can walk through. Off, each looks like any other wall until you have gone through it.",
};
pub const CHESTS: Row = Row {
    name: "map-chests",
    label: "Treasure",
    choices: &[("off", "Off"), ("where", "Where"), ("what", "Where and what")],
    normal: "off",
    hint: "Where: gives away every chest on the floor. Where and what: also what each shut one holds. Off: a chest once you have faced it.",
};
pub const VIEW: Row = Row {
    name: "map-view",
    label: "Map opens",
    choices: &[("near", "Close"), ("whole", "Whole floor")],
    normal: "near",
    hint: "Close: large squares round the party. Whole floor: all of it at once. A pinch or the mouse wheel zooms, a drag moves.",
};

/// What is kept under a row's name; its normal value where that is not one of its choices.
fn chosen(kept: &Kept, row: &Row) -> &'static str {
    row.choices.iter().map(|c| c.0).find(|c| kept.get(row.name) == Some(c)).unwrap_or(row.normal)
}

impl MapChoices {
    pub fn read(kept: &Kept) -> MapChoices {
        let on = |row| chosen(kept, row) == "on";
        MapChoices { layout: on(&LAYOUT), names: on(&NAMES), way: on(&WAY), walls: on(&WALLS), chests: chosen(kept, &CHESTS), view: chosen(kept, &VIEW) }
    }
}

/// The records of earlier versions: `settings.json` had the unexplored squares shown or hidden, `guide.json` what was
/// opened on the pages, and once also the places (names, secret walls and the way) and the chests (what they hold, and the
/// way).
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    let mut read = |name: &str| record(name).and_then(|bytes| shared::serde_json::from_slice(&bytes).ok()).unwrap_or(Value::Null);
    let (settings, guide) = (read("settings.json"), read("guide.json"));
    let shown = settings["unexplored"] == "shown";
    // Before there was a word for the chests they were drawn with the squares.
    let drawn = if settings["treasure"].is_null() { shown } else { settings["treasure"] == "where" };
    let (places, chests) = (guide["places"] == true, guide["chests"] == true);
    for (row, on) in [(&LAYOUT, shown), (&NAMES, places), (&WALLS, places), (&WAY, places || chests)] {
        if on {
            kept.fill(row.name, "on");
        }
    }
    if chests || drawn {
        kept.fill(CHESTS.name, if chests { "what" } else { "where" });
    }
    for name in crate::companion::GUIDE {
        // Whoever kept the way to the goal open before had the goal with it.
        let on = guide[name].as_bool().or((name == "goal" && guide["how"] == true).then_some(true));
        if let Some(on) = on {
            kept.fill(name, if on { "on" } else { "off" });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn earlier_records_show_what_they_showed() {
        let mut kept = Kept::default();
        let mut record = |name: &str| Some(if name == "guide.json" { br#"{"chests":true,"how":true}"#.to_vec() } else { br#"{"unexplored":"shown"}"#.to_vec() });
        earlier(&mut record, &mut kept);
        let c = MapChoices::read(&kept);
        assert_eq!(c, MapChoices { layout: true, way: true, chests: "what", ..MapChoices::default() });
        assert!(kept.is_on("goal", false) && kept.is_on("how", false));
    }
}
