// SPDX-License-Identifier: GPL-3.0-only
//! SPOILERS. The names of the floors and people, the guide notes and the goals, all in our own words.
//!
//! Only floors walked in the running game are here, square by square, every side tried; each square of a note was stepped
//! on and what the game shows or says there compared with the note. A floor that is not here has no name, no notes and no
//! full layout.

use crate::places::item_name;
use crate::record::Line;
use shared::facts::Table;

pub struct Floor {
    pub name: &'static str,
    /// Where its paper begins on the sheet it shares with other floors.
    pub paper: [i32; 2],
    pub hint: &'static str,
    pub notes: &'static [Note],
}

pub struct Note {
    pub x: i32,
    pub y: i32,
    pub text: &'static str,
}

pub const HATCH: &str = "A hatch to the roof, bolted from the other side.";
/// The eight places below or inside the castle's walls, by the game's own floor number.
pub static FLOORS: Table<i32, Floor> = Table(&[
    (
        18,
        Floor {
            name: "Magic laboratory",
            paper: [0, 0],
            hint: "One wall here is not what it seems.",
            notes: &[
                Note { x: 1, y: 2, text: "The secret panel from the magic shop." },
                Note { x: 4, y: 2, text: "A wall marked by fire and acid." },
                Note { x: 3, y: 2, text: "A Sleep spell to pick up." },
                Note { x: 2, y: 0, text: "A Wand of Lightning, through the wall north of column 2, row 1." },
            ],
        },
    ),
    (
        19,
        Floor {
            name: "Dusty cellar",
            paper: [0, 2],
            hint: "Test the walls at the far end.",
            notes: &[
                Note { x: 2, y: 5, text: "The hidden door you came in by." },
                Note { x: 2, y: 4, text: "A Potion of Healing." },
                Note { x: 3, y: 4, text: "A Potion of Healing." },
                Note { x: 4, y: 6, text: "A Staff of Healing, through the wall east of column 3, row 6." },
            ],
        },
    ),
    (
        20,
        Floor {
            name: "Castle dungeon",
            paper: [0, 8],
            hint: "Two of the cells are not empty. Go in healthy.",
            notes: &[
                Note { x: 5, y: 8, text: "Worn steps up to the hall." },
                Note { x: 4, y: 8, text: "Keys on the wall for the door to the west." },
                Note { x: 2, y: 8, text: "A small cell with a grass mat." },
                Note { x: 6, y: 12, text: "The room where prisoners were questioned." },
                Note { x: 4, y: 11, text: "Gauntlets of Ogre Power, through the wall west of column 5, row 11." },
                Note { x: 1, y: 10, text: "Monsters in this cell." },
                Note { x: 1, y: 12, text: "Monsters in this cell." },
            ],
        },
    ),
    (
        21,
        Floor {
            name: "North-east tower",
            paper: [4, 0],
            hint: "Something good is walled up near the stairs.",
            notes: &[
                Note { x: 7, y: 3, text: "The door of the guard tower." },
                Note { x: 6, y: 2, text: "A hatch to the roof, bolted from the other side." },
                Note { x: 7, y: 2, text: "A +1 sword, through the wall south of column 7, row 1." },
            ],
        },
    ),
    (
        22,
        Floor {
            name: "South tower",
            paper: [4, 3],
            hint: "A guard tower with nothing hidden in it.",
            notes: &[
                Note { x: 7, y: 7, text: "The door of the guard tower." },
                Note { x: 6, y: 6, text: "A hatch to the roof, bolted from the other side." },
            ],
        },
    ),
    (
        23,
        Floor {
            name: "Damp cellar",
            paper: [8, 0],
            hint: "Try the walls by the rotten wood.",
            notes: &[
                Note { x: 11, y: 2, text: "The trap door you came in by." },
                Note { x: 13, y: 2, text: "Rotten wood trodden into the floor." },
                Note { x: 10, y: 2, text: "Spilt flour and rice." },
                Note { x: 14, y: 3, text: "A +1 axe, through the wall east of column 13, row 3." },
            ],
        },
    ),
    (
        24,
        Floor {
            name: "Silver rooms",
            paper: [8, 3],
            hint: "There is nothing to fight here.",
            notes: &[
                Note { x: 10, y: 7, text: "A passage with silver carvings." },
                Note { x: 11, y: 5, text: "The air smells of incense." },
                Note { x: 14, y: 5, text: "A cherry-wood door to the south." },
                Note { x: 12, y: 8, text: "A small privy." },
            ],
        },
    ),
    (
        25,
        Floor {
            name: "Crypt tower",
            paper: [7, 8],
            hint: "One of the dead lies behind a wall in the north-west.",
            notes: &[
                Note { x: 13, y: 12, text: "The door of the tower that became a crypt." },
                Note { x: 11, y: 11, text: "The remains of a king." },
                Note { x: 11, y: 13, text: "A noble family's crypt." },
                Note { x: 10, y: 12, text: "A wizard's resting place." },
                Note { x: 8, y: 9, text: "A fighter's remains lie to the west." },
                Note { x: 7, y: 9, text: "+1 chain mail, past the wall north of column 9, row 10." },
                Note { x: 8, y: 11, text: "An empty crypt, kept for later." },
                Note { x: 8, y: 13, text: "A knight's crypt." },
            ],
        },
    ),
]);
/// Every one of them fits on paper this many squares wide and high: one size for all, so the paper gives nothing away.
pub const PAPER: i32 = 8;
/// Who speaks, by the game's own number; the others are left out until they have been met in the running game.
pub const KING: &str = "5";
static PEOPLE: Table<i32, &'static str> = Table(&[
    (2, "Found the magic shop."),
    (5, "The king asked the party to explore the new land and bring him allies."),
]);

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Level {
    #[default]
    Off,
    Seen,
    Hints,
    Full,
}

impl Level {
    pub fn name(self) -> &'static str {
        match self {
            Level::Off => "off",
            Level::Seen => "seen",
            Level::Hints => "hints",
            Level::Full => "full",
        }
    }
}

fn floor_of(place: &str) -> Option<&'static Floor> {
    place.parse().ok().and_then(|floor: i32| FLOORS.get(floor))
}

pub fn is_checked(place: &str) -> bool {
    floor_of(place).is_some()
}

/// The corner of a checked floor's paper; none for a floor drawn on its whole sheet.
pub fn paper_of(place: &str) -> Option<[i32; 2]> {
    floor_of(place).map(|f| f.paper)
}

pub fn place_name(place: &str, land: Option<i32>) -> &'static str {
    if place != "land" {
        return floor_of(place).map_or("A place not checked yet", |f| f.name);
    }
    match land {
        Some(0) => "The castle",
        Some(1) => "The valley",
        _ => "Above ground",
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct ShownNote {
    pub x: i32,
    pub y: i32,
    pub text: &'static str,
    pub walked: bool,
}
say::fields!(ShownNote { x, y, text, walked });

/// The notes of a floor the chosen level lets the player read, and its hint.
pub fn notes_for(place: &str, walked: impl Fn(i32, i32) -> bool, level: Level) -> (Vec<ShownNote>, &'static str) {
    let Some(floor) = floor_of(place).filter(|_| level != Level::Off) else { return (vec![], "") };
    let notes = floor.notes.iter().map(|n| ShownNote { x: n.x, y: n.y, text: n.text, walked: walked(n.x, n.y) });
    let shown = notes.filter(|n| level == Level::Full || n.walked).collect();
    (shown, if level == Level::Hints { floor.hint } else { "" })
}

#[derive(Clone, Debug, PartialEq)]
pub struct JournalLine {
    pub text: String,
    pub place: String,
}
say::fields!(JournalLine { text, place });

/// The journal, oldest first: a line for each thing that happened, gains one after another in one line.
pub fn journal_of(line: &Line, rom: &[u8]) -> Vec<JournalLine> {
    let mut out: Vec<JournalLine> = Vec::new();
    let mut gain = 0;
    for e in &line.events {
        let place = e.place.clone();
        if e.id == "gained" {
            let more = gain > 0 && out.last().is_some_and(|l| l.place == place);
            gain = if more { gain } else { 0 } + e.what.parse().unwrap_or(0);
            if more {
                out.pop();
            }
            out.push(JournalLine { text: format!("Gained {gain} experience."), place });
            continue;
        }
        gain = 0;
        let text = match &*e.id {
            "floor" if is_checked(&e.what) => format!("Entered the {}.", place_name(&e.what, None)),
            "floor" => "Went below ground to a place not checked yet.".into(),
            "land" if e.what == "1" => "Went out into the valley.".into(),
            "heard" => e.what.parse().ok().and_then(|who: i32| PEOPLE.get(who)).map_or("", |v| v).into(),
            "took" => {
                let kind = e.what.split(':').next().and_then(|kind| kind.parse().ok());
                format!("Picked up: {}.", item_name(rom, kind.unwrap_or(0)))
            }
            "level" => e.what.rsplit_once(':').map_or(String::new(), |(who, level)| format!("{who} reached level {level}.")),
            "fell" => format!("{} fell.", e.what),
            _ => String::new(),
        };
        if !text.is_empty() {
            out.push(JournalLine { text, place });
        }
    }
    out
}

#[derive(Clone, Debug, PartialEq)]
pub struct Goal {
    pub text: String,
    pub done: bool,
}
say::fields!(Goal { text, done });

/// Goals open when the player's own game has shown them, and close the same way.
pub fn goals_of(line: &Line) -> Vec<Goal> {
    let has = |id: &str, what: &str| line.events.iter().any(|e| e.id == id && e.what == what);
    let mut goals = Vec::new();
    let all = FLOORS.0.len();
    let rooms = FLOORS.0.iter().filter(|(n, _)| has("floor", &n.to_string())).count();
    if has("heard", KING) {
        goals.push(Goal { text: "Leave the castle and explore the valley.".into(), done: has("land", "1") });
        goals.push(Goal { text: "Bring the king allies.".into(), done: false });
    }
    if rooms > 0 {
        goals.push(Goal { text: format!("Look inside the castle's towers and cellars: {rooms} of {all}."), done: rooms == all });
    }
    goals
}
