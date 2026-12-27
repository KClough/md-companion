// SPDX-License-Identifier: GPL-3.0-only
//! The levels and the ways between them, read from the player's own cartridge: where each flag and teleporter leads, and
//! how many levels are left from there to the last one; and the helmets.

use crate::wideview::MAP_ORDER;
use shared::Bytes;

/// By the game's own number, 0 the first. The names on the title cards.
pub static NAMES: &[&str] = &[
    "Blue Lake Woods I",
    "Blue Lake Woods II",
    "Highwater Pass I",
    "Highwater Pass II",
    "Under Skull Mountain I",
    "Under Skull Mountain II",
    "Under Skull Mountain III",
    "Isle of the Lion Lord",
    "Hills of the Warrior I",
    "Hills of the Warrior II",
    "Windy City",
    "Sinister Sewers",
    "The Crystal Crags I",
    "The Crystal Crags II",
    "Dragonspike",
    "Stormwalk Mountain",
    "Shishkaboss",
    "The Whispering Woods I",
    "The Whispering Woods II",
    "Devil's Marsh I",
    "Devil's Marsh II",
    "Knight's Isle",
    "Whale Grotto",
    "Hoverboard Beach",
    "Pyramids of Peril",
    "Madmaze Mountain",
    "The Deadly Skyscrapers",
    "Skydragon Castle I",
    "Skydragon Castle II",
    "Coral Blade Grotto",
    "Boomerang Bosses",
    "Woods of Despair I",
    "Woods of Despair II",
    "Forced Entry",
    "The Cliffs of Illusion",
    "Lion's Den",
    "Wind Castles I",
    "Wind Castles II",
    "Blizzard Mountain",
    "Caves of Ice",
    "The Nightmare Peaks I",
    "The Nightmare Peaks II",
    "Bagel Brothers",
    "Diamond Edge",
    "The Hills Have Eyes",
    "Secrets in the Rocks",
    "Ice God's Vengeance",
    "Beneath the Twisted Hills",
    "Alien Isle",
    "The Land Below",
    "The Final Marathon",
    "Plethora",
    // Off the way of the flags.
    "The Pinnacle",
    "Hidden Canyon",
    "The Caged Beasts",
    "Crab Cove",
    "The Crypt",
    "The Forbidden Tombs",
    "Stairway to Oblivion",
    "The Valley of Life",
    "The Black Pit",
    "Frosty Doom",
    "Bloody Swamp",
    "Scorpion Isle",
    "Towers of Blood",
    "The Crypt",
    "Alien Twilight",
    "Tunnels Beneath the Woods",
    "Hills of Forever",
    "Monster Island",
    "The Shimmering Caves",
    "The Crypt",
    "Sky Fortress",
    // Small rooms between two levels.
    "Elsewhere 1",
    "Elsewhere 2",
    "Elsewhere 3",
    "Elsewhere 4",
    "Elsewhere 5",
    "Elsewhere 6",
    "Elsewhere 7",
    "Elsewhere 8",
    "Elsewhere 10",
    "Elsewhere 9",
    "Elsewhere 11",
    "Elsewhere 12",
    "Elsewhere 13",
    "Elsewhere 14",
    "Elsewhere 32",
    "Elsewhere 16",
    "Elsewhere 15",
    "Elsewhere 17",
    "Elsewhere 19",
    "Elsewhere 18",
    "Elsewhere 22",
    "Elsewhere 20",
    "Elsewhere 21",
    "Elsewhere 23",
    "Elsewhere 24",
    "Elsewhere 25",
    "Elsewhere 26",
    "Elsewhere 27",
    "Elsewhere 28",
    "Elsewhere 29",
    "Elsewhere 30",
    "Elsewhere 31",
];
/// The last level, the first off the way of the flags, and the first of the small rooms.
pub const LAST: i32 = 0x33;
pub const SIDE: i32 = 0x34;
pub const ELSEWHERE: i32 = 0x49;
/// Copies of The Crypt nothing leads to.
pub const UNUSED: [i32; 2] = [0x38, 0x47];
/// Two ways that stand in no list: a crouch at one place, and a score. Each from a level to another.
pub const SECRET: (i32, i32) = (1, LAST);
/// Where that place is, in pixels of its level.
pub const SECRET_PLACE: (i32, i32) = (0x9d3, 0x5f);
const SCORE_WAY: (i32, i32) = (4, 0x1f);

const HEADERS: i32 = 0x4033a;
const HEADER_INDEX: i32 = 0x40342;
const NO_FLAG: i32 = 0xffb0;
const END_OF_KINDS: i32 = 31;
const TELEPORTER: i32 = 4;

struct Bits<'a> {
    rom: &'a [u8],
    at: i32,
}

impl Bits<'_> {
    fn take(&mut self, count: i32) -> i32 {
        (0..count).fold(0, |value, _| {
            let bit = self.rom.u8(self.at >> 3) >> (7 - (self.at & 7)) & 1;
            self.at += 1;
            value * 2 + bit
        })
    }
}

fn header_of(rom: &[u8], level: i32) -> i32 {
    HEADERS + rom.u16(HEADER_INDEX + rom.u8(MAP_ORDER + level) * 2)
}

/// The first level that uses a map: that is the one a teleporter goes to.
pub fn level_of(rom: &[u8], map: i32) -> Option<i32> {
    (0..NAMES.len() as i32).find(|&level| rom.u8(MAP_ORDER + level) == map)
}

fn flag_of(rom: &[u8], level: i32) -> bool {
    level != LAST && rom.u16(header_of(rom, level) + 8) != NO_FLAG
}

/// The levels to which the teleporters lead that are among the special blocks of a level.
fn pads_of(rom: &[u8], level: i32) -> Vec<i32> {
    let mut pads = Vec::new();
    let at = rom.address(header_of(rom, level) + 16);
    if at < 0x200 || rom.u8(at) != 0x40 {
        return pads;
    }
    let mut bits = Bits { rom, at: (at + 1) * 8 };
    let (across, down) = (bits.take(4), bits.take(4));
    let end = (1 << across) - 1;
    // More than any level has.
    let mut left = 3000;
    while left > 0 {
        // Whether the blocks are hidden.
        bits.take(1);
        let kind = bits.take(5);
        if kind == END_OF_KINDS {
            break;
        }
        while bits.take(across) != end && left > 0 {
            left -= 1;
            bits.take(down);
            match kind {
                TELEPORTER => {
                    pads.extend(level_of(rom, bits.take(8)).filter(|&to| to != level));
                    // The place there: down, then across.
                    bits.at += 8 + 9;
                }
                3 => bits.at += 3 + 1 + 27,
                11 => {}
                _ => {
                    let count = bits.take(4) + 1;
                    let each = match kind {
                        1 => 5,
                        10 | 12 => 4,
                        16 => 3,
                        _ => 0,
                    };
                    bits.at += 1 + count * each;
                }
            }
        }
    }
    pads
}

#[derive(Clone, Debug, PartialEq)]
pub struct Place {
    pub to: i32,
    /// Levels from there to the last by the shortest way: 0 for the last itself, -1 when unknown.
    pub left: i32,
}
say::fields!(Place { to, left });

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum By {
    Flag,
    Pad,
    Secret,
    Score,
}

impl say::Say for By {
    fn say(&self, at: &str, out: &mut String) {
        ["flag", "pad", "secret", "score"][*self as usize].say(at, out);
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Way {
    pub by: By,
    /// The small room it leads into first, or -1.
    pub over: i32,
    /// Where it leads in the end: more than one place where the small room has more than one way out.
    pub ends: Vec<Place>,
}
say::fields!(Way { by, over, ends });

/// The ways out of every level of one cartridge, by level.
pub struct Chart(Vec<Vec<Way>>);

const UNKNOWN: i32 = 99;

impl Chart {
    pub fn new(rom: &[u8]) -> Chart {
        let all = 0..NAMES.len() as i32;
        let pads: Vec<Vec<i32>> = all.clone().map(|level| pads_of(rom, level)).collect();
        let steps = |level: i32| pads[level as usize].iter().copied().chain(flag_of(rom, level).then_some(level + 1));
        // The small rooms count for nothing: they are a way, not a level. The two ways in no list are left out of the count.
        let mut left: Vec<i32> = all.clone().map(|level| if level == LAST { 0 } else { UNKNOWN }).collect();
        loop {
            let mut changed = false;
            for level in all.clone() {
                for to in steps(level) {
                    let n = left.get(to as usize).map_or(UNKNOWN, |n| n + (to < ELSEWHERE) as i32);
                    if n < left[level as usize] {
                        left[level as usize] = n;
                        changed = true;
                    }
                }
            }
            if !changed {
                break;
            }
        }
        let ways = |level: i32| {
            let mut ways: Vec<Way> = Vec::new();
            let mut add = |by: By, to: i32| {
                let ends = if to >= ELSEWHERE { beyond(&pads, to, 0) } else { vec![to] };
                let over = if to >= ELSEWHERE { to } else { -1 };
                let first = |w: &Way| w.ends.first().map_or(w.over, |e| e.to);
                let left = |to: i32| Some(left[to as usize]).filter(|&n| n < UNKNOWN).unwrap_or(-1);
                let way = Way { by, over, ends: ends.into_iter().map(|to| Place { to, left: left(to) }).collect() };
                if !ways.iter().any(|w| w.by == by && w.over == over && first(w) == first(&way)) {
                    ways.push(way);
                }
            };
            if flag_of(rom, level) {
                add(By::Flag, level + 1);
            }
            pads[level as usize].iter().for_each(|&to| add(By::Pad, to));
            for (by, (from, to)) in [(By::Secret, SECRET), (By::Score, SCORE_WAY)] {
                if level == from {
                    add(by, to);
                }
            }
            ways
        };
        Chart(all.map(ways).collect())
    }

    pub fn ways(&self, level: i32) -> &[Way] {
        self.0.get(level as usize).map_or(&[], |ways| ways)
    }
}

/// The levels a small room leads to, through another one where it must be.
fn beyond(pads: &[Vec<i32>], room: i32, depth: i32) -> Vec<i32> {
    let mut ends = Vec::new();
    for &to in &pads[room as usize] {
        let more = if to < ELSEWHERE || depth > 2 { vec![to] } else { beyond(pads, to, depth + 1) };
        for to in more {
            if !ends.contains(&to) {
                ends.push(to);
            }
        }
    }
    ends
}

pub struct Helmet {
    pub name: &'static str,
    /// What it does by itself, and what the button for the special move does; empty for none.
    pub does: &'static str,
    pub special: &'static str,
    pub hits: i32,
    pub powers: &'static [Power],
}

pub struct Power {
    /// In diamonds.
    pub cost: i32,
    pub name: &'static str,
    pub does: &'static str,
}

impl Helmet {
    /// Which power these diamonds buy: the dear one as soon as it can be paid.
    pub fn buys(&self, diamonds: i32) -> Option<usize> {
        self.powers.iter().rposition(|p| diamonds >= p.cost)
    }
}

/// By helmet number. The hits and costs are the game's own figures; what a move does is from the manual.
pub static HELMETS: &[Helmet] = &[
    Helmet {
        name: "No helmet",
        does: "At a ledge, Jump again to flip up onto it.",
        special: "",
        hits: 2,
        powers: &[
            Power { cost: 20, name: "Circle of Doom", does: "A ring that kills what it touches." },
            Power { cost: 50, name: "Death Snake", does: "Seeks and kills enemies. 20 seconds." },
        ],
    },
    Helmet {
        name: "Skycutter",
        does: "The board rides safely over spikes.",
        special: "In a jump, flip and ride the ceiling. Again to come down.",
        hits: 3,
        powers: &[
            Power { cost: 20, name: "Invulnerability", does: "Nothing hurts you. 8 seconds." },
            Power { cost: 50, name: "Death Snake", does: "Seeks and kills enemies. 20 seconds." },
        ],
    },
    Helmet {
        name: "Cyclone",
        does: "Flies, and drills through blocks and enemies.",
        special: "In a jump, tap it fast to fly.",
        hits: 3,
        powers: &[
            Power { cost: 20, name: "Slashing Rain", does: "Diamonds fall on enemies. 12 seconds." },
            Power { cost: 50, name: "Tracking Rain", does: "The rain seeks enemies. 30 seconds." },
        ],
    },
    Helmet {
        name: "Red Stealth",
        does: "Jumps higher than all the others.",
        special: "Sword. In a jump, strike down and break blocks.",
        hits: 3,
        powers: &[
            Power { cost: 20, name: "Samurai Haze", does: "Enemies are slow. 8 seconds." },
            Power { cost: 50, name: "Death Snake", does: "Seeks and kills enemies. 20 seconds." },
        ],
    },
    Helmet {
        name: "Eyeclops",
        does: "",
        special: "Light that shows hidden blocks for a moment.",
        hits: 3,
        powers: &[Power { cost: 2, name: "Fatal Beam", does: "One beam. It hurts every enemy in it." }],
    },
    Helmet {
        name: "Juggernaut",
        does: "A tank, too big for tight places.",
        special: "Fire skull bombs.",
        hits: 3,
        powers: &[Power { cost: 5, name: "5 Way Shot", does: "Five shots at once." }],
    },
    Helmet {
        name: "Iron Knight",
        does: "A jump on some blocks breaks them.",
        special: "At a wall, tap it fast to climb.",
        hits: 5,
        powers: &[
            Power { cost: 20, name: "Circle of Doom", does: "A ring that kills what it touches." },
            Power { cost: 50, name: "Extra Hit Point", does: "One more hit. 4 more at most." },
        ],
    },
    Helmet {
        name: "Berzerker",
        does: "Run a little and he charges, breaks rock and pushes iron.",
        special: "",
        hits: 3,
        powers: &[
            Power { cost: 20, name: "Invulnerability", does: "Nothing hurts you. 8 seconds." },
            Power { cost: 50, name: "Wall of Death", does: "Clears enemies and obstacles. 20 seconds." },
        ],
    },
    Helmet {
        name: "Maniaxe",
        does: "",
        special: "Throw an axe, also in a jump.",
        hits: 3,
        powers: &[
            Power { cost: 20, name: "Circle of Doom", does: "A ring that kills what it touches." },
            Power { cost: 50, name: "Extra Life", does: "One more life." },
        ],
    },
    Helmet {
        name: "Micromax",
        does: "Small. Fits tight places. Jump at a wall to stick to it.",
        special: "",
        hits: 3,
        powers: &[
            Power { cost: 20, name: "Mini Snake", does: "Seeks and kills enemies. 8 seconds." },
            Power { cost: 50, name: "Swift Mini Snake", does: "The same, but faster. 20 seconds." },
        ],
    },
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn diamonds_buy_the_dear_power() {
        assert_eq!([19, 20, 49, 50].map(|n| HELMETS[0].buys(n)), [None, Some(0), Some(0), Some(1)]);
    }

    #[test]
    fn a_small_room_leads_through_another() {
        let mut pads = vec![Vec::new(); NAMES.len()];
        pads[ELSEWHERE as usize] = vec![ELSEWHERE + 1, 7];
        pads[ELSEWHERE as usize + 1] = vec![9, 7];
        assert_eq!(beyond(&pads, ELSEWHERE, 0), [9, 7]);
    }
}
