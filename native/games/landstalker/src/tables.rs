// SPDX-License-Identifier: GPL-3.0-only
//! What Nigel carries, wears and meets, in our own words. The rules are the game's own code (US cartridge): the sword's
//! blow at $01657E, harm at $0165D0, the armours' shares at $00770E, the ring that fills the sword's bar at $017870, the
//! boots at $006446.

use shared::facts::Table;

pub struct GearFact {
    /// The game's own number of it.
    pub item: i32,
    /// Its one figure, short enough for a column.
    pub figure: &'static str,
    pub does: &'static str,
}

/// Direction of travel on the outbound trip, not a story flag. These are
/// the last floor cells at the doors or the take-off for the raft.
pub static WAYPOINTS: Table<i32, (i32, i32, &'static str)> = Table(&[
    (144, (13, 15, "Run up-right and jump at the end.")),
    (146, (29, 31, "Follow the high path down-right, then turn down-left.")),
    (149, (17, 31, "Use the gap down-left. Jump up the narrow steps.")),
    (151, (18, 22, "Pass beside the chest and jump up the steps.")),
    (153, (18, 34, "Cross the trenches. Turn down-left at the high corner.")),
    (155, (26, 33, "Follow the lower left passage.")),
    (157, (24, 25, "Carry the box up two steps. Drop it against the ledge and jump on it.")),
    (159, (25, 49, "Run down-left and jump for the raft.")),
]);
pub static SWORDS: &[GearFact] = &[
    GearFact { item: 58, figure: "x1", does: "No magic: every blow is the plain one." },
    GearFact { item: 1, figure: "x1.75", does: "Fire on the blade while the bar is full." },
    GearFact { item: 3, figure: "x2", does: "The strongest single blow, with a full bar." },
    GearFact { item: 2, figure: "x1.5", does: "With a full bar it throws a whirl of ice across the room." },
    GearFact { item: 4, figure: "x1.25", does: "With a full bar it shakes the room and hits every foe in sight." },
];
/// What an armour lets through, of 256 parts, and in words: the game's letters have no percent sign.
pub static THROUGH: Table<i32, i32> = Table(&[(9, 0xe6), (10, 0xcc), (11, 0xb3), (12, 0x80)]);
pub static ARMOURS: &[GearFact] = &[
    GearFact { item: 59, figure: "x1", does: "Lets all harm through." },
    GearFact { item: 9, figure: "x0.9", does: "The share of all harm that gets through to you." },
    GearFact { item: 10, figure: "x0.8", does: "The share of all harm that gets through to you." },
    GearFact { item: 11, figure: "x0.7", does: "The share of all harm that gets through to you." },
    GearFact { item: 12, figure: "x0.5", does: "The share of all harm that gets through to you." },
];
pub static BOOTS: &[GearFact] = &[
    GearFact { item: 60, figure: "nothing", does: "Nothing special." },
    GearFact { item: 7, figure: "+1 heart", does: "Heal one heart every 256 steps you walk." },
    GearFact {
        item: 5,
        figure: "lava",
        does: "Lava does not hurt. Without them it takes 5 hearts a time, less with armour.",
    },
    GearFact {
        item: 6,
        figure: "spikes",
        does: "Spikes in the floor do not hurt. Without them they take 1 heart a time.",
    },
    GearFact { item: 8, figure: "ice", does: "No sliding on ice." },
];
pub static RINGS: &[GearFact] = &[
    GearFact { item: 13, figure: "no poison", does: "Keeps off poison and paralysis." },
    GearFact { item: 14, figure: "no curse", does: "Keeps off confusion and curses." },
    GearFact { item: 15, figure: "bar x2", does: "The sword's bar fills twice as fast." },
    GearFact { item: 16, figure: "bar x3", does: "The sword's bar fills three times as fast." },
];
/// Where each piece lies, in the order the story passes them: rooms and chests from the cartridge's lists, the words ours.
pub static LIES: &[(i32, &str)] = &[
    (1, "a gift of Kado, up the hill past Gumi"),
    (9, "for sale at Mercator's shop"),
    (15, "in Helga's hut, high on the furniture"),
    (10, "in the Verla Mines, a corner of the great lava room"),
    (3, "in Verla's well, once the miners are free"),
    (13, "on a ledge outside Destel"),
    (7, "in Destel Well, after the Stone Warrior"),
    (2, "in the Lake Shrine, on the lowest floor"),
    (11, "in the Lake Shrine, past the turning gold statues"),
    (5, "under Massan, behind its two sacred trees"),
    (14, "in the mountain caves, behind a hidden way"),
    (6, "in King Nole's Labyrinth, the room of the ninjas"),
    (4, "in King Nole's Labyrinth, down the hole under the four trees"),
    (16, "in King Nole's Labyrinth, up the ladder near Ifrit"),
    (8, "in King Nole's Labyrinth, on one of the floating hands"),
    (12, "in King Nole's Labyrinth, behind the waterfall after Spinner"),
];
/// The families of foes, by the game's own numbers of them.
pub static FOES: &[(i32, i32, &str)] = &[
    (0x04, 0x06, "Orc"),
    (0x07, 0x09, "Worm"),
    (0x17, 0x19, "Ninja"),
    (0x1a, 0x1c, "Lizard"),
    (0x1d, 0x1f, "Knight"),
    (0x20, 0x22, "Ghost"),
    (0x23, 0x25, "Mummy"),
    (0x26, 0x28, "Unicorn"),
    (0x29, 0x2b, "Skeleton"),
    (0x2c, 0x2e, "Mimic"),
    (0x36, 0x38, "Mushroom"),
    (0x39, 0x3b, "Giant"),
    (0x3c, 0x3e, "Bubble"),
    (0x6e, 0x70, "Duke"),
    (0x7c, 0x7c, "Mir"),
    (0x81, 0x83, "Bubble"),
    (0x85, 0x85, "Zak"),
    (0x88, 0x8a, "Reaper"),
    (0x8f, 0x91, "Ghost maker"),
    (0x92, 0x94, "Golem"),
    (0x95, 0x97, "Spectre"),
    (0x9d, 0x9d, "Spinner"),
    (0x9f, 0x9f, "Miro"),
    (0xa0, 0xa0, "Ifrit"),
    (0xa2, 0xa2, "Gola"),
    (0xa5, 0xa5, "Nole"),
    (0xa7, 0xa7, "Stone Warrior"),
    (0xaa, 0xaa, "Spinner"),
    (0xab, 0xab, "Gold Warrior"),
];
/// What the things in shops do, by item.
pub static DOES: Table<i32, &str> = Table(&[
    (0, "Heals half your hearts, 10 at least. Friday uses one when you fall."),
    (9, ""),
    (17, "Saves your game, once."),
    (18, "Cures poison."),
    (19, "Shakes the room and hits every foe in sight."),
    (20, "The sword's bar fills in an instant, again and again, for a while."),
    (21, "Cures confusion."),
    (28, "Cures paralysis."),
    (44, "A gamble: an illness, all hearts, or nine of one thing."),
    (45, "Heals all your hearts."),
    (46, "Cures poison, confusion and paralysis."),
    (48, "Tells how far you are."),
    (53, "Rings when a Life Stock is in the room. Kept for good."),
    (54, "A gamble: all hearts and nine EkeEke, or a sliver of a heart and no EkeEke."),
    (62, "One heart more for good, and four of them make every blow one heart stronger."),
]);
pub static SHOPS: Table<i32, &str> = Table(&[
    (517, "Kelketo"),
    (526, "Greedly"),
    (596, "Massan"),
    (608, "Gumi's inn"),
    (615, "Ryuma"),
    (719, "Verla"),
    (733, "Destel"),
    (747, "Kazalt"),
]);
