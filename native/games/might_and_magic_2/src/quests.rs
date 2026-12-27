// SPDX-License-Identifier: GPL-3.0-only
//! Might and Magic II: the quest log. The public quest checklist (the castles and their lords, the class quests, time
//! travel, the four planes, the endgame), written in our own words, shown at a reveal level (Seen by default), each
//! step ticked when the journal or a known value shows it.
//!
//! SPOILERS: this file names places, people, items and story steps.
//!
//! Source: the DungeonCrawl-Classics walkthrough checklist for the PC game
//! (https://dungeoncrawl-classics.com/might-and-magic/mm2/might-and-magic-2-walkthrough-checklist/):
//! the steps are chosen and worded here, and the squares are its [x,y] (which agree with the game's
//! own for every square checked). The squares, the foes and what sets a member's marks were then read in the
//! Mega Drive cartridge's own event scripts, and what differed is given as this game has it. Nothing is the
//! game's text.
//!
//! How a step is ticked (`QuestStepTick::kind`):
//!   square   the journal kept a line on that square (someone spoke, a sign was read, a fight began);
//!   item     a member carries or wears the item, found by its name in the ROM's own item names;
//!   area     the party has been in that area (the automap's record);
//!   century  the calendar has shown a year in those hundreds (time travel);
//!   none     nothing the companion can see yet: never ticked, and said so.
//! A step may also name one of the game's own story flags (flags.rs). While a party is on screen a
//! set flag ticks the step "from the game"; a clear flag leaves it to the sign above ("from signs").
//! A step whose sign is "none" but which has a flag is ticked by the flag alone.

use crate::places::place_name;
use crate::views::Companion;

pub struct QuestStep {
    pub group: &'static str,
    pub area: i32,
    pub x: Option<i32>,
    pub y: Option<i32>,
    /// What to do, in plain words (Full; and Seen once done or once the party stood on or next to the square).
    pub what: &'static str,
    /// A nudge without a square (Hints).
    pub hint: &'static str,
    pub tick: QuestStepTick,
    /// The game's own flag for this step, when one is known (flags.rs).
    pub flag: Option<QuestStepFlag>,
}
pub struct QuestStepTick {
    pub kind: &'static str,
    pub name: Option<&'static str>,
    pub hundreds: Option<i32>,
}
pub struct QuestStepFlag {
    pub kind: &'static str,
    pub town: Option<i32>,
    pub index: Option<i32>,
    pub at: Option<i32>,
    pub bits: Option<i32>,
    pub job: Option<i32>,
}
pub struct QuestLevels {
    pub value: &'static str,
    pub label: &'static str,
}
pub static QUEST_GROUPS: &[&'static str] = &[
    "Castles and their lords",
    "Class quests",
    "Time travel",
    "The four planes",
    "The end",
];
pub static QUEST_STEPS: &[QuestStep] = &[
    // The castles: a key, a lord's quest in each, and four odd devices the end needs.
    QuestStep {
        group: "Castles and their lords",
        area: 1,
        x: Some(4),
        y: Some(7),
        what: "Make the donation at the temple in Atlantium (4,7): its iron coin is given only after one.",
        hint: "A temple far from home wants a gift before it gives one.",
        tick: QuestStepTick { kind: "none", name: None, hundreds: None },
        flag: Some(QuestStepFlag { kind: "temple", town: Some(1), index: None, at: None, bits: None, job: None }),
    },
    QuestStep {
        group: "Castles and their lords",
        area: 1,
        x: Some(4),
        y: Some(7),
        what: "Take the iron coin from the temple in Atlantium (donate there first).",
        hint: "A temple in the far south-west keeps a coin worth more than it looks.",
        tick: QuestStepTick { kind: "item", name: Some("Fe Farthing"), hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "Castles and their lords",
        area: 0,
        x: Some(15),
        y: Some(15),
        what: "Toss the iron coin into the fountain in Middlegate's north-east corner: it gives the Castle Key.",
        hint: "A fountain at home answers a coin from far away.",
        tick: QuestStepTick { kind: "item", name: Some("Castle Key"), hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "Castles and their lords",
        area: 56,
        x: Some(9),
        y: Some(11),
        what: "Castle Woodhaven (C1, 3,14): Lord Hoardall gives his lord's quest.",
        hint: "The lord of the castle in the north (C1) has a task for the bold.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "Castles and their lords",
        area: 56,
        x: Some(2),
        y: Some(11),
        what: "Castle Woodhaven: pick up the M-27 Radicon (reached from 3,11 going west).",
        hint: "A strange device lies in a side room of Castle Woodhaven.",
        tick: QuestStepTick { kind: "item", name: Some("M-27 Radicon"), hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "Castles and their lords",
        area: 57,
        x: Some(4),
        y: Some(3),
        what: "Castle Pinehurst (A2, 1,1): Lord Peabody asks for his friend Sherman back.",
        hint: "A lord in the west has lost a friend, and owns an unusual machine.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "Castles and their lords",
        area: 57,
        x: Some(7),
        y: Some(6),
        what: "Castle Pinehurst: pick up the J-26 Fluxer (reached from 10,7 going west).",
        hint: "Castle Pinehurst hides a device too.",
        tick: QuestStepTick { kind: "item", name: Some("J-26 Fluxer"), hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "Castles and their lords",
        area: 16,
        x: Some(10),
        y: Some(1),
        what: "Sector B4, 10,1: free Sherman (and Nakazawa); they wait at the inn in Atlantium afterwards.",
        hint: "Peabody's friend is held captive somewhere in the south.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: Some(QuestStepFlag { kind: "hireling", town: None, index: Some(16), at: None, bits: None, job: None }),
    },
    QuestStep {
        group: "Castles and their lords",
        area: 55,
        x: Some(3),
        y: Some(13),
        what: "Castle Hillstone (D4, 13,1): pick up the N-19 Capitor in the north-east of the castle.",
        hint: "Castle Hillstone, in the south-east, keeps the third device.",
        tick: QuestStepTick { kind: "item", name: Some("N-19 Capitor"), hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "Castles and their lords",
        area: 58,
        x: Some(7),
        y: Some(13),
        what: "Luxus Palace Royal (D2, 14,14): Queen Lamanda; she speaks only to a promoted party.",
        hint: "The queen will not see a party whose members have not been promoted.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "Castles and their lords",
        area: 58,
        x: Some(0),
        y: Some(6),
        what: "Luxus Palace Royal: pick up the A-1 Todilor (from the way in: west, north, west, west).",
        hint: "The palace holds the fourth device.",
        tick: QuestStepTick { kind: "item", name: Some("A-1 Todilor"), hundreds: None },
        flag: None,
    },
    // Class quests: one per class, each worth a mark at Mount Farview; a party made of that class (and robbers) does it.
    QuestStep {
        group: "Class quests",
        area: 34,
        x: Some(7),
        y: Some(0),
        what: "Mount Farview (south edge of D2, 7,0): the place where finished class quests are counted and members promoted.",
        hint: "Somewhere on the edge of the east, someone keeps count of great deeds.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "Class quests",
        area: 13,
        x: Some(5),
        y: Some(14),
        what: "Knights: beat the Dread Knight in sector B3 at 5,14.",
        hint: "A dark knight waits in the middle west of the world.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: Some(QuestStepFlag {
            kind: "member",
            town: None,
            index: None,
            at: Some(0x7e),
            bits: Some(3),
            job: Some(0),
        }),
    },
    QuestStep {
        group: "Class quests",
        area: 10,
        x: Some(11),
        y: Some(2),
        what: "Archers: beat Baron Wilfrey in sector B2 at 11,2.",
        hint: "A baron out west troubles the archers.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: Some(QuestStepFlag {
            kind: "member",
            town: None,
            index: None,
            at: Some(0x7e),
            bits: Some(3),
            job: Some(2),
        }),
    },
    QuestStep {
        group: "Class quests",
        area: 28,
        x: Some(8),
        y: Some(8),
        what: "Paladins: in the Forbidden Forest Cavern (C3, 15,0), follow the paladins' sign at 8,9 and beat the Frost Dragon at 8,8.",
        hint: "A dragon of ice lives under the forest in C3.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: Some(QuestStepFlag {
            kind: "member",
            town: None,
            index: None,
            at: Some(0x7e),
            bits: Some(3),
            job: Some(1),
        }),
    },
    QuestStep {
        group: "Class quests",
        area: 38,
        x: Some(0),
        y: Some(15),
        what: "Barbarians: beat Brutal Bruno in sector C4 at 0,15.",
        hint: "A brute in the south calls out the barbarians.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: Some(QuestStepFlag {
            kind: "member",
            town: None,
            index: None,
            at: Some(0x7e),
            bits: Some(3),
            job: Some(7),
        }),
    },
    QuestStep {
        group: "Class quests",
        area: 7,
        x: Some(10),
        y: Some(15),
        what: "Clerics: get Corak's Soul from the ghosts in sector C1 at 10,15 (the Admit 8 Pass from the cavern under Sandsobar opens the way).",
        hint: "The ghost of an old hero needs his soul back; ghosts in C1 have it.",
        tick: QuestStepTick { kind: "item", name: Some("Corak's Soul"), hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "Class quests",
        area: 22,
        x: Some(8),
        y: Some(0),
        what: "Clerics: take the soul into Corak's Cave (C2, 5,11) and beat the Crypt Fiend at 8,0.",
        hint: "Corak's Cave, near Middlegate, is where the soul goes.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: Some(QuestStepFlag {
            kind: "member",
            town: None,
            index: None,
            at: Some(0x7e),
            bits: Some(3),
            job: Some(3),
        }),
    },
    QuestStep {
        group: "Class quests",
        area: 53,
        x: None,
        y: None,
        what: "Sorcerers: in the Castle of Evil (B3, 4,4) beat the Iron Wizards, set the two dials and free Ybmug.",
        hint: "Two castles in the west, one of good and one of evil, each hold a prisoner the sorcerers want.",
        tick: QuestStepTick { kind: "area", name: None, hundreds: None },
        flag: Some(QuestStepFlag {
            kind: "member",
            town: None,
            index: None,
            at: Some(0x7e),
            bits: Some(0x82),
            job: None,
        }),
    },
    QuestStep {
        group: "Class quests",
        area: 54,
        x: None,
        y: None,
        what: "Sorcerers: in the Castle of Good (B4, 4,10) do the same and free Yekop.",
        hint: "The second castle is in the south-west.",
        tick: QuestStepTick { kind: "area", name: None, hundreds: None },
        flag: Some(QuestStepFlag {
            kind: "member",
            town: None,
            index: None,
            at: Some(0x7e),
            bits: Some(0x42),
            job: None,
        }),
    },
    QuestStep {
        group: "Class quests",
        area: 26,
        x: Some(1),
        y: Some(8),
        what: "Ninjas: in Murray's Cave (B4, 2,2) agree to Murray's deal (no hirelings, someone with the Hero skill), then leave at once.",
        hint: "A man in a cave in the south-west wants someone dealt with.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "Class quests",
        area: 30,
        x: Some(8),
        y: Some(9),
        what: "Ninjas: in Dawn's Cavern (D4, 3,7), from 1,14 go east and beat Dawn at 8,9; then back to Murray for the gold.",
        hint: "The one Murray wants gone lives in a cavern in the south-east.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: Some(QuestStepFlag {
            kind: "member",
            town: None,
            index: None,
            at: Some(0x81),
            bits: Some(0x20),
            job: None,
        }),
    },
    QuestStep {
        group: "Class quests",
        area: 12,
        x: Some(2),
        y: Some(2),
        what: "An all-woman party: beat the Sirens in sector A3 at 2,2.",
        hint: "Sirens in the west lure men; only women can stop them.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: None,
    },
    // Time travel: Peabody's machine, with Sherman in the party.
    QuestStep {
        group: "Time travel",
        area: 57,
        x: Some(2),
        y: Some(5),
        what: "With Sherman in the party, use the machine behind Lord Peabody in Castle Pinehurst (2,5).",
        hint: "Bring the lord's friend home and his machine will work for you.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "Time travel",
        area: 5,
        x: None,
        y: None,
        what: "Go back to the 600s.",
        hint: "The machine takes you to other centuries.",
        tick: QuestStepTick { kind: "century", name: None, hundreds: Some(6) },
        flag: None,
    },
    QuestStep {
        group: "Time travel",
        area: 5,
        x: Some(11),
        y: Some(3),
        what: "In the 600s: beat Spaz Twit in sector A1 at 11,3 for the Phaser, then rest to come home.",
        hint: "Something in the far north-west of the old world needs dealing with.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: Some(QuestStepFlag {
            kind: "member",
            town: None,
            index: None,
            at: Some(0x7f),
            bits: Some(0x80),
            job: None,
        }),
    },
    QuestStep {
        group: "Time travel",
        area: 35,
        x: None,
        y: None,
        what: "Go back to the 700s.",
        hint: "Another century, another task.",
        tick: QuestStepTick { kind: "century", name: None, hundreds: Some(7) },
        flag: None,
    },
    QuestStep {
        group: "Time travel",
        area: 35,
        x: Some(4),
        y: Some(5),
        what: "In the 700s: beat The Long One in sector E2 at 4,5 for the +7 Loincloth, then rest to come home.",
        hint: "In the east of an older world, something long waits.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "Time travel",
        area: 5,
        x: Some(5),
        y: Some(5),
        what: "Bring the Phaser and the +7 Loincloth to Lord Haart in Haart Hold (sector A1, 5,5): 250,000 experience, 50,000 gold and 500 gems.",
        hint: "A lord in the far north-west misses two things from other centuries.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "Time travel",
        area: 11,
        x: None,
        y: None,
        what: "Go back to the 800s.",
        hint: "The third century back holds a castle that is gone in your own time.",
        tick: QuestStepTick { kind: "century", name: None, hundreds: Some(8) },
        flag: None,
    },
    QuestStep {
        group: "Time travel",
        area: 59,
        x: None,
        y: None,
        what: "In the 800s: enter Castle Xabran in sector C2 at 14,8.",
        hint: "Near home, a castle stands only in the past.",
        tick: QuestStepTick { kind: "area", name: None, hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "Time travel",
        area: 59,
        x: Some(6),
        y: Some(14),
        what: "Castle Xabran: take the Fire Disc at 6,14.",
        hint: "Castle Xabran keeps four discs, one for each element.",
        tick: QuestStepTick { kind: "item", name: Some("Fire Disc"), hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "Time travel",
        area: 59,
        x: Some(15),
        y: Some(15),
        what: "Castle Xabran: take the Air Disc at 15,15.",
        hint: "Castle Xabran keeps four discs.",
        tick: QuestStepTick { kind: "item", name: Some("Air Disc"), hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "Time travel",
        area: 59,
        x: Some(6),
        y: Some(2),
        what: "Castle Xabran: take the Earth Disc at 6,2.",
        hint: "Castle Xabran keeps four discs.",
        tick: QuestStepTick { kind: "item", name: Some("Earth Disc"), hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "Time travel",
        area: 59,
        x: Some(15),
        y: Some(0),
        what: "Castle Xabran: take the Water Disc at 15,0.",
        hint: "Castle Xabran keeps four discs.",
        tick: QuestStepTick { kind: "item", name: Some("Water Disc"), hundreds: None },
        flag: None,
    },
    // The four planes: in each corner sector learn the two spells, cast the change, step through.
    QuestStep {
        group: "The four planes",
        area: 5,
        x: Some(8),
        y: Some(8),
        what: "Sector A1: learn the air spells at 8,8 and 1,14, cast the change and step through at 0,15.",
        hint: "Each corner of the world leads to a plane of one element.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "The four planes",
        area: 41,
        x: None,
        y: None,
        what: "Enter the Plane of Air.",
        hint: "The plane of air is reached from the north-west corner.",
        tick: QuestStepTick { kind: "area", name: None, hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "The four planes",
        area: 41,
        x: Some(11),
        y: Some(7),
        what: "Plane of Air: take the Air Talon at 11,7.",
        hint: "Each plane keeps a talon.",
        tick: QuestStepTick { kind: "item", name: Some("Air Talon"), hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "The four planes",
        area: 15,
        x: Some(8),
        y: Some(8),
        what: "Sector A4: learn the water spells at 8,8 and 1,1, and step through at 0,0.",
        hint: "The plane of water is reached from the south-west corner.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "The four planes",
        area: 44,
        x: None,
        y: None,
        what: "Enter the Plane of Water.",
        hint: "The plane of water is reached from the south-west corner.",
        tick: QuestStepTick { kind: "area", name: None, hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "The four planes",
        area: 44,
        x: Some(10),
        y: Some(10),
        what: "Plane of Water: take the Water Talon at 10,10.",
        hint: "Each plane keeps a talon.",
        tick: QuestStepTick { kind: "item", name: Some("Water Talon"), hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "The four planes",
        area: 33,
        x: Some(8),
        y: Some(8),
        what: "Sector E1: learn the fire spells at 8,8 and 14,14, and step through at 15,15.",
        hint: "The plane of fire is reached from the north-east corner.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "The four planes",
        area: 42,
        x: None,
        y: None,
        what: "Enter the Plane of Fire.",
        hint: "The plane of fire is reached from the north-east corner.",
        tick: QuestStepTick { kind: "area", name: None, hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "The four planes",
        area: 42,
        x: Some(4),
        y: Some(4),
        what: "Plane of Fire: take the Fire Talon at 4,4.",
        hint: "Each plane keeps a talon.",
        tick: QuestStepTick { kind: "item", name: Some("Fire Talon"), hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "The four planes",
        area: 40,
        x: Some(8),
        y: Some(8),
        what: "Sector E4: learn the earth spells at 8,8 and 14,1, and step through at 15,0.",
        hint: "The plane of earth is reached from the south-east corner.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "The four planes",
        area: 43,
        x: None,
        y: None,
        what: "Enter the Plane of Earth.",
        hint: "The plane of earth is reached from the south-east corner.",
        tick: QuestStepTick { kind: "area", name: None, hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "The four planes",
        area: 43,
        x: Some(8),
        y: Some(8),
        what: "Plane of Earth: take the Earth Talon at 8,8.",
        hint: "Each plane keeps a talon.",
        tick: QuestStepTick { kind: "item", name: Some("Earth Talon"), hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "The end",
        area: 30,
        x: Some(10),
        y: Some(15),
        what: "Dawn's Cavern: with the four devices carried, beat the Greedy Snitch and the Orb Guardian and take the Element Orb at 10,15 (no magic works there).",
        hint: "The orb that the end needs lies deep in Dawn's Cavern, guarded, where spells fail.",
        tick: QuestStepTick { kind: "item", name: Some("Element Orb"), hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "The end",
        area: 38,
        x: Some(14),
        y: Some(5),
        what: "With the orb and the four talons, take the machine to the 800s and give them to King Kalohn in sector C4 at 14,5.",
        hint: "A king of the past must be saved, and needs five things from you.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: Some(QuestStepFlag { kind: "member", town: None, index: None, at: Some(0x85), bits: Some(2), job: None }),
    },
    QuestStep {
        group: "The end",
        area: 58,
        x: Some(8),
        y: Some(13),
        what: "Back home, speak with Queen Lamanda and King Kalohn in Luxus Palace Royal (8,13): the lake's cave lets only Chosen Ones in.",
        hint: "The king and queen meet again in their palace.",
        tick: QuestStepTick { kind: "square", name: None, hundreds: None },
        flag: Some(QuestStepFlag { kind: "member", town: None, index: None, at: Some(0x85), bits: Some(1), job: None }),
    },
    QuestStep {
        group: "The end",
        area: 23,
        x: None,
        y: None,
        what: "Enter Square Lake Cave (sector C2, 10,7) and follow its one path through twelve fights.",
        hint: "The last road starts at a lake near home.",
        tick: QuestStepTick { kind: "area", name: None, hundreds: None },
        flag: None,
    },
    QuestStep {
        group: "The end",
        area: 23,
        x: Some(0),
        y: Some(15),
        what: "Beat Sheltem, then solve the king's cryptogram and enter the last code at 0,15.",
        hint: "The enemy waits at the end of the lake's road.",
        tick: QuestStepTick { kind: "none", name: None, hundreds: None },
        flag: Some(QuestStepFlag { kind: "member", town: None, index: None, at: Some(0x85), bits: Some(8), job: None }),
    },
];
pub static QUEST_LEVELS: &[QuestLevels] = &[
    QuestLevels { value: "seen", label: "Seen" },
    QuestLevels { value: "hints", label: "Hints" },
    QuestLevels { value: "full", label: "Full" },
];
/// Seen unless asked otherwise: only what the party has met.
pub fn quest_level(text: Option<&str>) -> &'static str {
    match text {
        Some("hints") => "hints",
        Some("full") => "full",
        _ => "seen",
    }
}

/// Whether a step is done, None when the companion cannot tell, and what said so: "game", the game's own flag, or
/// "signs" (the journal, an item, an area, the calendar).
pub fn step_state(step: &QuestStep, play: &Companion) -> (Option<bool>, &'static str) {
    let game = step.flag.as_ref().and_then(|f| play.flag(f));
    if game == Some(true) {
        return (game, "game");
    }
    let signs = match step.tick.kind {
        "square" => step.x.zip(step.y).map(|(x, y)| play.journal.shown_at(step.area, x, y)),
        "item" => step.tick.name.and_then(|name| play.carries(name)),
        "area" => Some(play.automap.areas.contains_key(&step.area)),
        "century" => step.tick.hundreds.map(|h| play.journal.centuries.contains(&h)),
        _ => None,
    };
    (signs.or(game), if signs == Some(true) { "signs" } else { "" })
}

#[derive(Clone, Debug, PartialEq)]
pub struct QuestLine {
    pub text: &'static str,
    /// "Castle Pinehurst, 4,3", or "" at Hints and below for a step not met.
    pub r#where: String,
    pub done: bool,
    /// What ticked it: "game" (the game's own flag), "signs" (the journal, an item, an area, the calendar), "" when not done.
    pub source: &'static str,
    /// The companion cannot tick this step.
    pub untracked: bool,
    /// True at Hints for a step not met: the line is the nudge.
    pub hint: bool,
}
say::fields!(QuestLine { text, r#where, done, source, untracked, hint });

#[derive(Clone, Debug, PartialEq)]
pub struct QuestGroup {
    pub title: &'static str,
    pub lines: Vec<QuestLine>,
}
say::fields!(QuestGroup { title, lines });

#[derive(Clone, Debug, PartialEq)]
pub struct QuestView {
    pub level: &'static str,
    pub groups: Vec<QuestGroup>,
    pub done: i32,
    /// Of those done, how many the game's own flags ticked.
    pub from_game: i32,
    pub total: usize,
}
say::fields!(QuestView { level, groups, done, from_game, total });

/// The quest log at a reveal level. Seen: steps done, and steps whose square the party has stood
/// on or next to. Hints: those, and a nudge (no square) for the rest. Full: every step with its square.
pub fn quest_view(level: &'static str, play: &Companion) -> QuestView {
    let mut groups: Vec<_> = QUEST_GROUPS.iter().map(|title| QuestGroup { title, lines: vec![] }).collect();
    let (mut done, mut from_game) = (0, 0);
    for step in QUEST_STEPS {
        let (state, source) = step_state(step, play);
        let is_done = state == Some(true);
        done += is_done as i32;
        from_game += (source == "game") as i32;
        let square = step.x.zip(step.y);
        let untracked = state.is_none();
        let line = if is_done || level == "full" || square.is_some_and(|(x, y)| play.automap.near(step.area, x, y)) {
            let name = place_name(step.area);
            let r#where = square.map_or(name.clone(), |(x, y)| format!("{name}, {x},{y}"));
            QuestLine { text: step.what, r#where, done: is_done, source, untracked, hint: false }
        } else if level == "hints" {
            QuestLine { text: step.hint, r#where: String::new(), done: false, source: "", untracked, hint: true }
        } else {
            continue;
        };
        groups[QUEST_GROUPS.iter().position(|&g| g == step.group).unwrap_or(0)].lines.push(line);
    }
    groups.retain(|g| !g.lines.is_empty());
    QuestView { level, groups, done, from_game, total: QUEST_STEPS.len() }
}
