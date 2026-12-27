// SPDX-License-Identifier: GPL-3.0-only
//! Might and Magic II: the place index (the game's area number to a name), the arrangement of the 20 outdoor sectors,
//! the skills the world asks for, and the place notes.
//!
//! The area number is the byte at $FFF3A2. Measured on the running game, by button input only: 0 in Middlegate; 11
//! after leaving by its gate (5,15), at 7,3 of the sector; 7 after walking north off that sector (arriving at y 0),
//! where the game's own Auto-Map screen says "Area C1"; 10 after walking west off it (arriving at x 15). So the
//! numbers are the public map list's (dungeoncrawl-classics.com, MM2 map details), letters run west to east, and row
//! 1 is the north.
//!
//! The notes are written in our own words from public sources (dungeoncrawl-classics.com's
//! walkthrough checklist and secondary skills pages; the oldgames.sk community maps for
//! Middlegate and sector C2). Nothing here is the game's own text.

pub struct Place {
    pub name: &'static str,
    pub kind: &'static str,
}
pub struct WorldSkill {
    /// The skill's number in a party record (panels.rs, SKILLS_BY_NUMBER).
    pub number: i32,
    pub name: &'static str,
    /// How many members must have it before it works for the party.
    pub need: i32,
    /// One line on where it matters.
    pub matters: &'static str,
    /// Where it is taught (shown at Hints and Full).
    pub taught: &'static str,
}
pub struct PlaceNote {
    pub area: i32,
    /// The square, when the note is about one.
    pub x: Option<i32>,
    pub y: Option<i32>,
    /// What is there, in plain words (Full; and Seen once the party has stood on or next to it).
    pub what: &'static str,
    /// A nudge with no square (Hints, while the party has not stood next to it).
    pub hint: Option<&'static str>,
    /// A way into another place: drawn on the world map once seen.
    pub mark: Option<&'static str>,
}
pub struct Service {
    pub area: i32,
    pub kind: &'static str,
    /// The square, when the public sources give one.
    pub x: Option<i32>,
    pub y: Option<i32>,
    /// What it offers and what it costs, in our own words.
    pub what: &'static str,
    /// A nudge with no square (Hints).
    pub hint: Option<&'static str>,
}
pub struct NotesLevels {
    pub value: &'static str,
    pub label: &'static str,
}
/// Every area, by the game's own number (0 to 59).
pub static PLACES: &[Place] = &[
    Place { name: "Middlegate", kind: "town" }, // 0
    Place { name: "Atlantium", kind: "town" },
    Place { name: "Tundara", kind: "town" },
    Place { name: "Vulcania", kind: "town" },
    Place { name: "Sandsobar", kind: "town" },
    Place { name: "Sector A1", kind: "sector" }, // 5
    Place { name: "Sector B1", kind: "sector" },
    Place { name: "Sector C1", kind: "sector" },
    Place { name: "Sector D1", kind: "sector" },
    Place { name: "Sector A2", kind: "sector" }, // 9
    Place { name: "Sector B2", kind: "sector" },
    Place { name: "Sector C2", kind: "sector" },
    Place { name: "Sector A3", kind: "sector" }, // 12
    Place { name: "Sector B3", kind: "sector" },
    Place { name: "Sector C3", kind: "sector" },
    Place { name: "Sector A4", kind: "sector" }, // 15
    Place { name: "Sector B4", kind: "sector" },
    Place { name: "Cavern under Middlegate", kind: "cavern" }, // 17
    Place { name: "Cavern under Atlantium", kind: "cavern" },
    Place { name: "Cavern under Tundara", kind: "cavern" },
    Place { name: "Cavern under Vulcania", kind: "cavern" },
    Place { name: "Cavern under Sandsobar", kind: "cavern" },
    Place { name: "Corak's Cave", kind: "cavern" }, // 22
    Place { name: "Square Lake Cave", kind: "cavern" },
    Place { name: "Ice Cavern", kind: "cavern" },
    Place { name: "Sarakin's Mine", kind: "cavern" },
    Place { name: "Murray's Cave", kind: "cavern" },
    Place { name: "Druid's Cave", kind: "cavern" },
    Place { name: "Forbidden Forest Cavern", kind: "cavern" },
    Place { name: "Dragon's Dominion", kind: "cavern" },
    Place { name: "Dawn's Cavern", kind: "cavern" },
    Place { name: "Gemmaker's Cave", kind: "cavern" },
    Place { name: "Nomadic Rift Cave", kind: "cavern" },
    Place { name: "Sector E1", kind: "sector" }, // 33
    Place { name: "Sector D2", kind: "sector" },
    Place { name: "Sector E2", kind: "sector" },
    Place { name: "Sector D3", kind: "sector" },
    Place { name: "Sector E3", kind: "sector" },
    Place { name: "Sector C4", kind: "sector" },
    Place { name: "Sector D4", kind: "sector" },
    Place { name: "Sector E4", kind: "sector" }, // 40
    Place { name: "Plane of Air", kind: "plane" },
    Place { name: "Plane of Fire", kind: "plane" },
    // Identified by the lords, the shrines and the entrances in the cartridge's own event scripts.
    Place { name: "Plane of Earth", kind: "plane" },
    Place { name: "Plane of Water", kind: "plane" },
    Place { name: "Castle Hillstone, first level below", kind: "dungeon" }, // 45
    Place { name: "Castle Hillstone, second level below", kind: "dungeon" },
    Place { name: "Castle Woodhaven, first level below", kind: "dungeon" },
    Place { name: "Castle Woodhaven, second level below", kind: "dungeon" },
    Place { name: "Castle Pinehurst, first level below", kind: "dungeon" },
    Place { name: "Castle Pinehurst, second level below", kind: "dungeon" },
    Place { name: "Luxus Palace Royal, first level below", kind: "dungeon" },
    Place { name: "Luxus Palace Royal, second level below", kind: "dungeon" },
    Place { name: "Castle of Evil", kind: "castle" }, // 53
    Place { name: "Castle of Good", kind: "castle" },
    Place { name: "Castle Hillstone", kind: "castle" },
    Place { name: "Castle Woodhaven", kind: "castle" },
    Place { name: "Castle Pinehurst", kind: "castle" },
    Place { name: "Luxus Palace Royal", kind: "castle" },
    Place { name: "Castle Xabran", kind: "castle" }, // 59
];

fn kind_of(area: i32) -> &'static str {
    PLACES.get(area as usize).map_or("", |p| p.kind)
}

/// The name of an area, or "Area n" for a number outside the list.
pub fn place_name(area: i32) -> String {
    PLACES.get(area as usize).map_or_else(|| format!("Area {area}"), |p| p.name.into())
}

/// True for an elemental plane, where the square bytes are pictures of the ground, not walls.
pub fn is_plane(area: i32) -> bool {
    kind_of(area) == "plane"
}

/// True for one of the 20 outdoor sectors: there the square bytes are ground, not walls.
pub fn is_sector(area: i32) -> bool {
    kind_of(area) == "sector"
}

/// True for one of the five towns.
pub fn is_town(area: i32) -> bool {
    kind_of(area) == "town"
}

/// The sectors as they lie: SECTOR_GRID[row][col], row 0 the north (row "1"), col 0 the west ("A").
pub static SECTOR_GRID: &[[i32; 5]] = &[
    [5, 6, 7, 8, 33],
    [9, 10, 11, 34, 35],
    [12, 13, 14, 36, 37],
    [15, 16, 38, 39, 40],
];

/// What a sector is called by its place: letters run west to east, row 1 is the north.
pub fn sector_label(col: usize, row: usize) -> String {
    format!("{}{}", ["A", "B", "C", "D", "E"][col], row + 1)
}

/// Where a sector lies (col 0 west, row 0 north), or None for an area that is not a sector.
pub fn sector_at(area: i32) -> Option<(usize, usize)> {
    SECTOR_GRID.iter().enumerate().find_map(|(row, areas)| Some((areas.iter().position(|&a| a == area)?, row)))
}

/// The skills the world asks for first, then the ones that only help their owner.
pub static WORLD_SKILLS: &[WorldSkill] = &[
    WorldSkill {
        number: 3,
        name: "Cartographer",
        need: 1,
        matters: "Fills the game's own Auto-Map.",
        taught: "Middlegate 0,15, 10 gold",
    },
    WorldSkill {
        number: 11,
        name: "Mountaineer",
        need: 2,
        matters: "Mountain squares outdoors cannot be crossed without two.",
        taught: "Middlegate 3,12, 2000 gold",
    },
    WorldSkill {
        number: 13,
        name: "Pathfinder",
        need: 2,
        matters: "Dense forest squares outdoors are impassable without two.",
        taught: "Middlegate 1,9, 2000 gold",
    },
    WorldSkill {
        number: 12,
        name: "Navigator",
        need: 1,
        matters: "Keeps the party from getting lost in wide open ground.",
        taught: "Tundara 8,13, 750 gold",
    },
    WorldSkill {
        number: 4,
        name: "Crusader",
        need: 1,
        matters: "The lords of the castles give their quests only to a party with one.",
        taught: "Tundara 2,14, 250 gold",
    },
    WorldSkill {
        number: 8,
        name: "Hero",
        need: 1,
        matters: "Some quests ask for one; also raises every statistic by one.",
        taught: "Atlantium 9,2, 1000 gold",
    },
    WorldSkill {
        number: 9,
        name: "Linguist",
        need: 1,
        matters: "Needed to read some finds; also raises intellect.",
        taught: "Atlantium 8,4, 500 gold",
    },
    WorldSkill {
        number: 10,
        name: "Merchant",
        need: 1,
        matters: "Better prices when buying and selling.",
        taught: "Tundara 5,13, 1000 gold",
    },
    WorldSkill {
        number: 1,
        name: "Arms Master",
        need: 0,
        matters: "Its owner hits more often.",
        taught: "Vulcania 15,3, 500 gold",
    },
    WorldSkill {
        number: 2,
        name: "Athlete",
        need: 0,
        matters: "Its owner is faster.",
        taught: "Atlantium 6,2, 500 gold",
    },
    WorldSkill {
        number: 5,
        name: "Diplomat",
        need: 0,
        matters: "Raises its owner's personality.",
        taught: "Sandsobar 3,4, 500 gold",
    },
    WorldSkill {
        number: 6,
        name: "Gambler",
        need: 0,
        matters: "Raises its owner's luck.",
        taught: "Sandsobar 3,0, 200 gold",
    },
    WorldSkill {
        number: 7,
        name: "Gladiator",
        need: 0,
        matters: "Raises its owner's might.",
        taught: "Vulcania, 500 gold",
    },
    WorldSkill {
        number: 14,
        name: "Pickpocket",
        need: 0,
        matters: "Raises its owner's thieving.",
        taught: "Sandsobar 0,5, 300 gold",
    },
    WorldSkill {
        number: 15,
        name: "Soldier",
        need: 0,
        matters: "Raises its owner's endurance.",
        taught: "Vulcania 0,3, 500 gold",
    },
];
pub static PLACE_NOTES: &[PlaceNote] = &[
    // Middlegate (0)
    PlaceNote {
        area: 0,
        x: Some(5),
        y: Some(15),
        what: "The city gate: the way out to sector C2.",
        hint: Some("The way out of town is on the north wall."),
        mark: None,
    },
    PlaceNote {
        area: 0,
        x: Some(0),
        y: Some(15),
        what: "A teacher of the Cartographer skill, 10 gold.",
        hint: Some("Someone in the north-west corner teaches map-making for very little."),
        mark: None,
    },
    PlaceNote {
        area: 0,
        x: Some(7),
        y: Some(3),
        what: "The inn: the party gathers here and the game is saved here.",
        hint: Some("The inn is in the south of town."),
        mark: None,
    },
    PlaceNote {
        area: 0,
        x: Some(7),
        y: Some(7),
        what: "The temple: healing and blessings for gold.",
        hint: Some("A temple stands near the middle of town."),
        mark: None,
    },
    PlaceNote {
        area: 0,
        x: Some(4),
        y: Some(6),
        what: "The tavern: food for the road, and talk worth hearing.",
        hint: Some("Buy food before leaving; a tavern is west of the middle."),
        mark: None,
    },
    PlaceNote {
        area: 0,
        x: Some(4),
        y: Some(4),
        what: "The blacksmith: weapons, armour and other gear.",
        hint: Some("A blacksmith trades in the south-west."),
        mark: None,
    },
    PlaceNote {
        area: 0,
        x: Some(10),
        y: Some(7),
        what: "The training ground: members with enough experience gain a level here, for gold.",
        hint: Some("Levels are not gained in the field; look for a training ground."),
        mark: None,
    },
    PlaceNote {
        area: 0,
        x: Some(7),
        y: Some(14),
        what: "The mage guild: spells for sale to members.",
        hint: Some("Spells are sold in the north, to members only."),
        mark: None,
    },
    PlaceNote {
        area: 0,
        x: Some(1),
        y: Some(12),
        what: "Guild membership is sold here, 20 gold a member.",
        hint: Some("Guild membership is sold somewhere in the west."),
        mark: None,
    },
    PlaceNote {
        area: 0,
        x: Some(3),
        y: Some(12),
        what: "A teacher of the Mountaineer skill, 2000 gold.",
        hint: Some("Two costly outdoor skills are taught in the west of town."),
        mark: None,
    },
    PlaceNote {
        area: 0,
        x: Some(1),
        y: Some(9),
        what: "A teacher of the Pathfinder skill, 2000 gold.",
        hint: None,
        mark: None,
    },
    PlaceNote {
        area: 0,
        x: Some(12),
        y: Some(10),
        what: "Someone who takes away a member's skills, 100 gold, so that others can be learned.",
        hint: Some("A member holds two skills at most; someone in town can clear them."),
        mark: None,
    },
    PlaceNote {
        area: 0,
        x: Some(1),
        y: Some(8),
        what: "A locksmith's key for sale, 500 gold.",
        hint: None,
        mark: None,
    },
    PlaceNote {
        area: 0,
        x: Some(13),
        y: Some(2),
        what: "The arena: a fight for a prize.",
        hint: Some("There is an arena in the south-east."),
        mark: None,
    },
    PlaceNote {
        area: 0,
        x: Some(8),
        y: Some(0),
        what: "Stairs down to the cavern under Middlegate.",
        hint: Some("The town has a cavern under it; the way down is on the south wall."),
        mark: Some("cave"),
    },
    PlaceNote {
        area: 0,
        x: Some(0),
        y: Some(5),
        what: "A portal to Sandsobar, for a small fee.",
        hint: Some("A town can be reached without walking: look along the west wall."),
        mark: None,
    },
    PlaceNote {
        area: 0,
        x: Some(14),
        y: Some(8),
        what: "A travel agent: a far journey for 5000 gold.",
        hint: None,
        mark: None,
    },
    PlaceNote { area: 0, x: Some(8), y: Some(4), what: "A fountain.", hint: None, mark: None },
    PlaceNote {
        area: 0,
        x: Some(15),
        y: Some(15),
        what: "A fountain in the north-east corner.",
        hint: None,
        mark: None,
    },
    // Atlantium (1)
    PlaceNote {
        area: 1,
        x: None,
        y: None,
        what: "Atlantium lies in sector A4, the south-west corner of the world.",
        hint: Some("This town is in a corner of the world."),
        mark: None,
    },
    PlaceNote {
        area: 1,
        x: Some(6),
        y: Some(2),
        what: "A teacher of the Athlete skill, 500 gold.",
        hint: Some("Three skills are taught in the south of town."),
        mark: None,
    },
    PlaceNote {
        area: 1,
        x: Some(9),
        y: Some(2),
        what: "A teacher of the Hero skill, 1000 gold.",
        hint: None,
        mark: None,
    },
    PlaceNote {
        area: 1,
        x: Some(8),
        y: Some(4),
        what: "A teacher of the Linguist skill, 500 gold.",
        hint: None,
        mark: None,
    },
    PlaceNote {
        area: 1,
        x: Some(0),
        y: Some(15),
        what: "Stairs down to the cavern under Atlantium.",
        hint: Some("The way down to the cavern is in a corner."),
        mark: Some("cave"),
    },
    // Tundara (2)
    PlaceNote {
        area: 2,
        x: None,
        y: None,
        what: "Tundara lies in sector A1, the north-west corner of the world.",
        hint: Some("This town is in a corner of the world."),
        mark: None,
    },
    PlaceNote {
        area: 2,
        x: Some(15),
        y: Some(11),
        what: "The city gate.",
        hint: Some("The way out is on the east wall."),
        mark: None,
    },
    PlaceNote {
        area: 2,
        x: Some(2),
        y: Some(14),
        what: "A teacher of the Crusader skill, 250 gold: the castle lords want one in the party.",
        hint: Some("Three skills are taught along the north of town; one opens the castles' quests."),
        mark: None,
    },
    PlaceNote {
        area: 2,
        x: Some(5),
        y: Some(13),
        what: "A teacher of the Merchant skill, 1000 gold.",
        hint: None,
        mark: None,
    },
    PlaceNote {
        area: 2,
        x: Some(8),
        y: Some(13),
        what: "A teacher of the Navigator skill, 750 gold.",
        hint: None,
        mark: None,
    },
    // Vulcania (3)
    PlaceNote {
        area: 3,
        x: None,
        y: None,
        what: "Vulcania lies in sector E1, the north-east corner of the world. A Gladiator teacher is in town too (500 gold).",
        hint: Some("This town is in a corner of the world; fighting skills are taught here."),
        mark: None,
    },
    PlaceNote {
        area: 3,
        x: Some(15),
        y: Some(3),
        what: "A teacher of the Arms Master skill, 500 gold.",
        hint: None,
        mark: None,
    },
    PlaceNote {
        area: 3,
        x: Some(0),
        y: Some(3),
        what: "A teacher of the Soldier skill, 500 gold.",
        hint: None,
        mark: None,
    },
    PlaceNote {
        area: 3,
        x: Some(10),
        y: Some(0),
        what: "Stairs down to the cavern under Vulcania.",
        hint: Some("The way down to the cavern is on the south wall."),
        mark: Some("cave"),
    },
    // Sandsobar (4)
    PlaceNote {
        area: 4,
        x: None,
        y: None,
        what: "Sandsobar lies in sector E4, the south-east corner of the world.",
        hint: Some("This town is in a corner of the world; a portal in Middlegate leads here."),
        mark: None,
    },
    PlaceNote {
        area: 4,
        x: Some(3),
        y: Some(4),
        what: "A teacher of the Diplomat skill, 500 gold.",
        hint: Some("Three skills of a less honest kind are taught in the south-west."),
        mark: None,
    },
    PlaceNote {
        area: 4,
        x: Some(3),
        y: Some(0),
        what: "A teacher of the Gambler skill, 200 gold.",
        hint: None,
        mark: None,
    },
    PlaceNote {
        area: 4,
        x: Some(0),
        y: Some(5),
        what: "A teacher of the Pickpocket skill, 300 gold.",
        hint: None,
        mark: None,
    },
    PlaceNote {
        area: 4,
        x: Some(10),
        y: Some(0),
        what: "Stairs down to the cavern under Sandsobar, reached from 11,0.",
        hint: Some("The way down to the cavern is on the south wall."),
        mark: Some("cave"),
    },
    // The 20 sectors, row by row from the north-west.
    PlaceNote {
        area: 5,
        x: None,
        y: None,
        what: "Sector A1: the frozen north-west. Tundara is here.",
        hint: Some("A town stands in this sector."),
        mark: None,
    },
    PlaceNote {
        area: 5,
        x: Some(12),
        y: Some(3),
        what: "Tundara (the square is from a community map, not checked).",
        hint: None,
        mark: Some("town"),
    },
    PlaceNote {
        area: 6,
        x: None,
        y: None,
        what: "Sector B1: no named place in our notes yet.",
        hint: Some("Nothing is recorded here yet."),
        mark: None,
    },
    PlaceNote {
        area: 7,
        x: None,
        y: None,
        what: "Sector C1: north of Middlegate's sector; the road from C2 comes in at 3,0.",
        hint: Some("A castle stands in this sector."),
        mark: None,
    },
    PlaceNote {
        area: 7,
        x: Some(3),
        y: Some(14),
        what: "Castle Woodhaven, at the north end of the road.",
        hint: Some("Follow the road north."),
        mark: Some("castle"),
    },
    PlaceNote {
        area: 8,
        x: None,
        y: None,
        what: "Sector D1.",
        hint: Some("A dragon's lair is in this sector."),
        mark: None,
    },
    PlaceNote {
        area: 8,
        x: Some(12),
        y: Some(14),
        what: "The way into Dragon's Dominion.",
        hint: None,
        mark: Some("cave"),
    },
    PlaceNote {
        area: 9,
        x: None,
        y: None,
        what: "Sector A2.",
        hint: Some("A castle stands in this sector."),
        mark: None,
    },
    PlaceNote {
        area: 9,
        x: Some(1),
        y: Some(1),
        what: "Castle Pinehurst.",
        hint: None,
        mark: Some("castle"),
    },
    PlaceNote {
        area: 10,
        x: None,
        y: None,
        what: "Sector B2: west of Middlegate's sector; the road from C2 comes in at 15,7.",
        hint: Some("The road west leads on towards a castle."),
        mark: None,
    },
    PlaceNote {
        area: 11,
        x: None,
        y: None,
        what: "Sector C2: the middle of the world, around Middlegate. Roads leave it north at 3,15 and west at 0,7. The circus is said to set up in this sector on days 140 to 170.",
        hint: Some("Middlegate's own sector: signposts stand where the roads meet."),
        mark: None,
    },
    PlaceNote {
        area: 11,
        x: Some(7),
        y: Some(3),
        what: "Middlegate: stepping south from this square offers the way in.",
        hint: None,
        mark: Some("town"),
    },
    PlaceNote {
        area: 11,
        x: Some(7),
        y: Some(4),
        what: "The Guardian Pegasus greets the party here: it helps once a year, once its name is known.",
        hint: Some("Something greets the party just north of town."),
        mark: None,
    },
    PlaceNote {
        area: 11,
        x: Some(7),
        y: Some(7),
        what: "A signpost: Castle Pinehurst lies west.",
        hint: None,
        mark: None,
    },
    PlaceNote {
        area: 11,
        x: Some(7),
        y: Some(12),
        what: "A signpost: Vulcania lies east.",
        hint: None,
        mark: None,
    },
    PlaceNote {
        area: 11,
        x: Some(3),
        y: Some(13),
        what: "A signpost: Tundara and Castle Woodhaven lie north.",
        hint: None,
        mark: None,
    },
    PlaceNote {
        area: 11,
        x: Some(5),
        y: Some(11),
        what: "The half-fallen way into Corak's Cave.",
        hint: Some("A cave lies in the woods north-west of town."),
        mark: Some("cave"),
    },
    PlaceNote {
        area: 11,
        x: Some(10),
        y: Some(7),
        what: "Square Lake Cave, in the lake: a sign says it is for the chosen only, and a force keeps others out.",
        hint: Some("Something stands in the middle of the square lake."),
        mark: Some("cave"),
    },
    PlaceNote {
        area: 11,
        x: Some(14),
        y: Some(8),
        what: "The ruins of Castle Xabran.",
        hint: Some("Ruins lie east of the lake."),
        mark: Some("castle"),
    },
    PlaceNote {
        area: 11,
        x: Some(11),
        y: Some(1),
        what: "A man who teaches the Walk on Water spell, 50 gold.",
        hint: Some("Someone by the river south-east of town sells a way across water."),
        mark: None,
    },
    PlaceNote {
        area: 11,
        x: Some(10),
        y: Some(4),
        what: "A ferry across the water, for a fare (also at 12,4, 10,12 and 12,12).",
        hint: Some("Ferries cross the lake for gold."),
        mark: None,
    },
    PlaceNote {
        area: 11,
        x: Some(4),
        y: Some(4),
        what: "A pit of monsters: the party is asked whether to jump in.",
        hint: Some("West of town is a pit best left until the party is strong."),
        mark: None,
    },
    PlaceNote {
        area: 11,
        x: Some(1),
        y: Some(14),
        what: "A fountain that sharpens accuracy for a while.",
        hint: None,
        mark: None,
    },
    PlaceNote {
        area: 11,
        x: Some(14),
        y: Some(10),
        what: "A three-tiered fountain.",
        hint: None,
        mark: None,
    },
    PlaceNote {
        area: 34,
        x: None,
        y: None,
        what: "Sector D2.",
        hint: Some("A palace stands in this sector."),
        mark: None,
    },
    PlaceNote {
        area: 34,
        x: Some(14),
        y: Some(14),
        what: "Luxus Palace Royal.",
        hint: None,
        mark: Some("castle"),
    },
    PlaceNote {
        area: 35,
        x: None,
        y: None,
        what: "Sector E2: no named place in our notes yet.",
        hint: Some("Nothing is recorded here yet."),
        mark: None,
    },
    PlaceNote {
        area: 12,
        x: None,
        y: None,
        what: "Sector A3: no named place in our notes yet.",
        hint: Some("Nothing is recorded here yet."),
        mark: None,
    },
    PlaceNote {
        area: 13,
        x: None,
        y: None,
        what: "Sector B3.",
        hint: Some("A dark castle stands in this sector."),
        mark: None,
    },
    PlaceNote {
        area: 13,
        x: Some(4),
        y: Some(4),
        what: "The Castle of Evil.",
        hint: None,
        mark: Some("castle"),
    },
    PlaceNote {
        area: 14,
        x: None,
        y: None,
        what: "Sector C3: south of Middlegate's sector. Druid's Cave is somewhere in it.",
        hint: Some("Two caves are in this sector."),
        mark: None,
    },
    PlaceNote {
        area: 14,
        x: Some(15),
        y: Some(0),
        what: "The way into the Forbidden Forest Cavern.",
        hint: None,
        mark: Some("cave"),
    },
    PlaceNote {
        area: 36,
        x: None,
        y: None,
        what: "Sector D3.",
        hint: Some("A cave with a rift is in this sector."),
        mark: None,
    },
    PlaceNote {
        area: 36,
        x: Some(13),
        y: Some(7),
        what: "The Nomadic Rift Cave.",
        hint: None,
        mark: Some("cave"),
    },
    PlaceNote {
        area: 37,
        x: None,
        y: None,
        what: "Sector E3: no named place in our notes yet.",
        hint: Some("Nothing is recorded here yet."),
        mark: None,
    },
    PlaceNote {
        area: 15,
        x: None,
        y: None,
        what: "Sector A4: the south-west corner. Atlantium is here.",
        hint: Some("A town stands in this sector."),
        mark: None,
    },
    PlaceNote {
        area: 15,
        x: Some(13),
        y: Some(10),
        what: "Atlantium (the square is from a community map, not checked).",
        hint: None,
        mark: Some("town"),
    },
    PlaceNote {
        area: 16,
        x: None,
        y: None,
        what: "Sector B4.",
        hint: Some("A bright castle and a cave are in this sector."),
        mark: None,
    },
    PlaceNote {
        area: 16,
        x: Some(4),
        y: Some(10),
        what: "The Castle of Good.",
        hint: None,
        mark: Some("castle"),
    },
    PlaceNote {
        area: 16,
        x: Some(2),
        y: Some(2),
        what: "Murray's Cave.",
        hint: None,
        mark: Some("cave"),
    },
    PlaceNote {
        area: 38,
        x: None,
        y: None,
        what: "Sector C4: no named place in our notes yet.",
        hint: Some("Nothing is recorded here yet."),
        mark: None,
    },
    PlaceNote {
        area: 39,
        x: None,
        y: None,
        what: "Sector D4.",
        hint: Some("A castle and a cavern are in this sector."),
        mark: None,
    },
    PlaceNote {
        area: 39,
        x: Some(13),
        y: Some(1),
        what: "Castle Hillstone.",
        hint: None,
        mark: Some("castle"),
    },
    PlaceNote {
        area: 39,
        x: Some(3),
        y: Some(7),
        what: "Dawn's Cavern.",
        hint: None,
        mark: Some("cave"),
    },
    PlaceNote {
        area: 33,
        x: None,
        y: None,
        what: "Sector E1: the north-east corner. Vulcania is here; Gemmaker's Cave is one square east and three north of the town.",
        hint: Some("A town stands in this sector, and a cave close to it."),
        mark: None,
    },
    PlaceNote {
        area: 40,
        x: None,
        y: None,
        what: "Sector E4: the south-east corner. Sandsobar is here.",
        hint: Some("A town stands in this sector."),
        mark: None,
    },
];
pub static NOTES_LEVELS: &[NotesLevels] = &[
    NotesLevels { value: "off", label: "Off" },
    NotesLevels { value: "seen", label: "Seen" },
    NotesLevels { value: "hints", label: "Hints" },
    NotesLevels { value: "full", label: "Full" },
];
/// The setting "Place notes": off as the original game, or one of three reveal levels.
pub fn notes_level(text: Option<&str>) -> &'static str {
    match text {
        Some("seen") => "seen",
        Some("hints") => "hints",
        Some("full") => "full",
        _ => "off",
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct HereLine {
    pub text: &'static str,
    /// The square, when the line names one.
    pub x: Option<i32>,
    pub y: Option<i32>,
    /// True when the party has stood on or next to the square.
    pub seen: bool,
}
say::fields!(HereLine { text, x, y, seen });

/// The notes on one area at a reveal level. `near(x, y)` says whether the party has stood on or
/// next to a square. Seen: only squares stood next to. Hints: those, and a nudge (no square) for
/// the rest. Full: everything, with its square.
pub fn place_notes(area: i32, level: &str, near: impl Fn(i32, i32) -> bool) -> Vec<HereLine> {
    let line = |n: &PlaceNote| {
        let seen = n.x.zip(n.y).is_some_and(|(x, y)| near(x, y));
        match n.hint {
            _ if seen || level == "full" => Some(HereLine { text: n.what, x: n.x, y: n.y, seen }),
            Some(hint) if level == "hints" => Some(HereLine { text: hint, x: None, y: None, seen: false }),
            _ => None,
        }
    };
    PLACE_NOTES.iter().filter(|n| level != "off" && n.area == area).filter_map(line).collect()
}

/// The public map list (dungeoncrawl-classics.com, MM2 map details) marks the maps where
/// Teleport, Etherealize and Surface do not work. Every other map allows all three.
pub static NO_TELEPORT: &[i32] = &[22, 23, 26, 29, 30, 31, 41, 42, 43, 44, 48, 49, 50, 51, 53, 54];
pub static NO_ETHEREALIZE: &[i32] = &[23, 26, 29, 30, 41, 42, 43, 44, 48, 49, 51, 53, 54];
pub static NO_SURFACE: &[i32] = &[23, 26, 29, 30, 41, 42, 43, 44, 53, 54, 59];

/// Whether an area forbids one of the three travel spells.
pub fn is_banned(area: i32, spell: &str) -> bool {
    match spell {
        "teleport" => NO_TELEPORT.contains(&area),
        "etherealize" => NO_ETHEREALIZE.contains(&area),
        "surface" => NO_SURFACE.contains(&area),
        _ => false,
    }
}

/// The services of the five towns, from the public walkthrough checklist and skills page
/// (dungeoncrawl-classics.com; written for the PC game, in our own words). Prices are gold. Where
/// the sources disagree on a square, both are given. Not in any source read: the inns' and the
/// temples' healing prices and the training grounds' fees (they depend on level).
pub static SERVICES: &[Service] = &[
    // Middlegate (0)
    Service {
        area: 0,
        kind: "inn",
        x: Some(7),
        y: Some(3),
        what: "Inn: the party gathers, rests and is saved here; hirelings who wait in Middlegate are hired here.",
        hint: Some("The inn is in the south of town."),
    },
    Service {
        area: 0,
        kind: "blacksmith",
        x: Some(4),
        y: Some(4),
        what: "Blacksmith: weapons, armour, other gear, and a few better pieces each day.",
        hint: Some("The blacksmith is in the south-west."),
    },
    Service {
        area: 0,
        kind: "tavern",
        x: Some(4),
        y: Some(6),
        what: "Tavern: three meals at 10, 50 and 100; food for the road; rumours.",
        hint: Some("A tavern stands west of the middle."),
    },
    Service {
        area: 0,
        kind: "temple",
        x: Some(7),
        y: Some(7),
        what: "Temple: healing; a donation of 100; cleric spells for sale (two at 10, one at 1000).",
        hint: Some("A temple stands near the middle."),
    },
    Service {
        area: 0,
        kind: "training",
        x: Some(10),
        y: Some(7),
        what: "Training ground: a level for a member with the experience, for a fee.",
        hint: Some("Levels are bought, not earned in the field."),
    },
    Service {
        area: 0,
        kind: "mage guild",
        x: Some(7),
        y: Some(14),
        what: "Mage guild: sorcerer spells for members (10, 50, 100 and 1000).",
        hint: Some("Spells are sold in the north, to members only."),
    },
    Service {
        area: 0,
        kind: "guild membership",
        x: Some(1),
        y: Some(12),
        what: "Guild membership: 20 a member.",
        hint: Some("Membership is sold in the west."),
    },
    Service { area: 0, kind: "skill", x: Some(0), y: Some(15), what: "Cartographer skill: 10.", hint: None },
    Service { area: 0, kind: "skill", x: Some(3), y: Some(12), what: "Mountaineer skill: 2000.", hint: None },
    Service { area: 0, kind: "skill", x: Some(1), y: Some(9), what: "Pathfinder skill: 2000.", hint: None },
    Service {
        area: 0,
        kind: "skill",
        x: Some(12),
        y: Some(10),
        what: "Takes away a member's skills: 100.",
        hint: None,
    },
    Service { area: 0, kind: "locksmith", x: Some(1), y: Some(8), what: "Locksmith: a key for 500.", hint: None },
    Service {
        area: 0,
        kind: "arena",
        x: Some(13),
        y: Some(2),
        what: "Arena: a fight for a prize.",
        hint: Some("There is an arena in the south-east."),
    },
    Service {
        area: 0,
        kind: "portal",
        x: Some(0),
        y: Some(5),
        what: "Portal to Sandsobar: 10.",
        hint: Some("A portal stands by the west wall."),
    },
    Service {
        area: 0,
        kind: "other",
        x: Some(14),
        y: Some(8),
        what: "Travel agent: a far journey for 5000.",
        hint: None,
    },
    // Atlantium (1)
    Service {
        area: 1,
        kind: "inn",
        x: Some(9),
        y: Some(13),
        what: "Inn: hirelings who wait in Atlantium are hired here.",
        hint: Some("The inn is in the north."),
    },
    Service {
        area: 1,
        kind: "blacksmith",
        x: Some(6),
        y: Some(13),
        what: "Blacksmith: the dearest gear of the five towns.",
        hint: Some("The blacksmith is in the north."),
    },
    Service {
        area: 1,
        kind: "tavern",
        x: Some(12),
        y: Some(10),
        what: "Tavern: three meals at 1000, 2000 and 3000.",
        hint: Some("A tavern stands in the east."),
    },
    Service {
        area: 1,
        kind: "temple",
        x: Some(4),
        y: Some(7),
        what: "Temple: healing; a donation of 500; cleric spells at 20000, 50000 and 100000.",
        hint: Some("A temple stands in the west."),
    },
    Service {
        area: 1,
        kind: "mage guild",
        x: Some(5),
        y: Some(4),
        what: "Mage guild (one source says 0,8): sorcerer spells at 50000 and 100000.",
        hint: Some("The guild is in the south-west."),
    },
    Service {
        area: 1,
        kind: "guild membership",
        x: Some(11),
        y: Some(7),
        what: "Guild membership: 50000 a member.",
        hint: None,
    },
    Service { area: 1, kind: "skill", x: Some(6), y: Some(2), what: "Athlete skill: 500.", hint: None },
    Service { area: 1, kind: "skill", x: Some(9), y: Some(2), what: "Hero skill: 1000.", hint: None },
    Service { area: 1, kind: "skill", x: Some(8), y: Some(4), what: "Linguist skill: 500.", hint: None },
    Service {
        area: 1,
        kind: "arena",
        x: Some(7),
        y: Some(9),
        what: "Arena: a fight for a prize.",
        hint: Some("There is an arena near the middle."),
    },
    Service { area: 1, kind: "other", x: Some(3), y: Some(13), what: "The town jail.", hint: None },
    // Tundara (2)
    Service {
        area: 2,
        kind: "inn",
        x: Some(7),
        y: Some(11),
        what: "Inn: hirelings who wait in Tundara are hired here.",
        hint: Some("The inn is north of the middle."),
    },
    Service {
        area: 2,
        kind: "blacksmith",
        x: Some(11),
        y: Some(10),
        what: "Blacksmith.",
        hint: Some("The blacksmith is in the east."),
    },
    Service {
        area: 2,
        kind: "tavern",
        x: Some(7),
        y: Some(9),
        what: "Tavern: three meals at 100, 200 and 1000.",
        hint: None,
    },
    Service {
        area: 2,
        kind: "temple",
        x: Some(11),
        y: Some(13),
        what: "Temple: healing; a donation of 200; cleric spells at 100, 400 and 500.",
        hint: Some("A temple stands in the north-east."),
    },
    Service {
        area: 2,
        kind: "mage guild",
        x: Some(14),
        y: Some(13),
        what: "Mage guild: sorcerer spells at 600, 2000 and 3000.",
        hint: Some("The guild is in the north-east corner."),
    },
    Service {
        area: 2,
        kind: "guild membership",
        x: Some(9),
        y: Some(7),
        what: "Guild membership: 2000 a member.",
        hint: None,
    },
    Service { area: 2, kind: "skill", x: Some(2), y: Some(14), what: "Crusader skill: 250.", hint: None },
    Service { area: 2, kind: "skill", x: Some(5), y: Some(13), what: "Merchant skill: 1000.", hint: None },
    Service { area: 2, kind: "skill", x: Some(8), y: Some(13), what: "Navigator skill: 750.", hint: None },
    Service { area: 2, kind: "portal", x: Some(6), y: Some(9), what: "Portal to Vulcania: 50.", hint: None },
    // Vulcania (3)
    Service {
        area: 3,
        kind: "inn",
        x: Some(7),
        y: Some(0),
        what: "Inn: hirelings who wait in Vulcania are hired here.",
        hint: Some("The inn is on the south wall."),
    },
    Service {
        area: 3,
        kind: "blacksmith",
        x: Some(15),
        y: Some(8),
        what: "Blacksmith.",
        hint: Some("The blacksmith is on the east wall."),
    },
    Service {
        area: 3,
        kind: "tavern",
        x: Some(3),
        y: Some(2),
        what: "Tavern: three meals at 500, 1000 and 5000.",
        hint: None,
    },
    Service {
        area: 3,
        kind: "temple",
        x: Some(11),
        y: Some(8),
        what: "Temple: healing; a donation of 300; cleric spells at 2000, 3000 and 10000.",
        hint: Some("A temple stands east of the middle."),
    },
    Service {
        area: 3,
        kind: "mage guild",
        x: Some(11),
        y: Some(15),
        what: "Mage guild (one source says 11,5): sorcerer spells at 5000 and 25000.",
        hint: None,
    },
    Service {
        area: 3,
        kind: "guild membership",
        x: Some(3),
        y: Some(7),
        what: "Guild membership: 10000 a member.",
        hint: None,
    },
    Service {
        area: 3,
        kind: "skill",
        x: Some(15),
        y: Some(3),
        what: "Arms Master and Gladiator skills: 500 each.",
        hint: None,
    },
    Service { area: 3, kind: "skill", x: Some(0), y: Some(3), what: "Soldier skill: 500.", hint: None },
    // Sandsobar (4)
    Service {
        area: 4,
        kind: "inn",
        x: Some(3),
        y: Some(10),
        what: "Inn: hirelings who wait in Sandsobar are hired here.",
        hint: Some("The inn is in the west."),
    },
    Service {
        area: 4,
        kind: "blacksmith",
        x: None,
        y: None,
        what: "Blacksmith (no square in the sources read).",
        hint: None,
    },
    Service {
        area: 4,
        kind: "tavern",
        x: Some(4),
        y: Some(11),
        what: "Tavern: three meals at 20, 50 and 250.",
        hint: None,
    },
    Service {
        area: 4,
        kind: "temple",
        x: Some(6),
        y: Some(11),
        what: "Temple: healing; a donation of 200; cleric spells at 200, 250 and 300.",
        hint: Some("A temple stands north of the middle."),
    },
    Service {
        area: 4,
        kind: "mage guild",
        x: Some(6),
        y: Some(7),
        what: "Mage guild: sorcerer spells at 200, 400, 500 and 1000.",
        hint: None,
    },
    Service {
        area: 4,
        kind: "guild membership",
        x: Some(0),
        y: Some(12),
        what: "Guild membership: 200 a member.",
        hint: None,
    },
    Service { area: 4, kind: "skill", x: Some(3), y: Some(4), what: "Diplomat skill: 500.", hint: None },
    Service { area: 4, kind: "skill", x: Some(3), y: Some(0), what: "Gambler skill: 200.", hint: None },
    Service { area: 4, kind: "skill", x: Some(0), y: Some(5), what: "Pickpocket skill: 300.", hint: None },
    Service { area: 4, kind: "skill", x: Some(7), y: Some(4), what: "Sells the Wizard Eye spell: 100.", hint: None },
    Service { area: 4, kind: "locksmith", x: Some(6), y: Some(2), what: "Locksmith: a key for 1000.", hint: None },
    Service { area: 4, kind: "arena", x: Some(13), y: Some(8), what: "Arena: a fight for a prize.", hint: None },
    Service { area: 4, kind: "portal", x: Some(8), y: Some(1), what: "Portal to Middlegate: 20.", hint: None },
];

/// The service on a square of a town, or None.
pub fn service_at(area: i32, x: i32, y: i32) -> Option<&'static Service> {
    SERVICES.iter().find(|s| s.area == area && s.x == Some(x) && s.y == Some(y))
}
