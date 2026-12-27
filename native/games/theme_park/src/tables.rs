// SPDX-License-Identifier: GPL-3.0-only
//! What the cartridge says of the rides, shops and countries, and the names of those. What changes from park to park is read
//! from work RAM (`guide`).

use crate::park::s8;
use shared::Bytes;

/// By kind, with the extra that can go into what it sells.
pub static SHOPS: [(&str, Option<&str>); 17] = [
    ("Mr. Walley", Some("Sugar")),
    ("Fries", Some("Salt")),
    ("Burger", Some("Fat")),
    ("Steak house", Some("Fat")),
    ("Pokey cola", Some("Ice")),
    ("Saloon", Some("Water")),
    ("Coffee shop", Some("Caffeine")),
    ("Toy land", None),
    ("Balloon land", None),
    ("Gift shop", None),
    ("Arcade", None),
    ("Novelty shop", None),
    ("Coconut shy", None),
    ("Race track", None),
    ("Hook a duck", None),
    ("Gun shoot", None),
    ("Duck shoot", None),
];

/// By kind.
pub static RIDES: [&str; 35] = [
    "Flight sim", "Tree house", "Pirate boat", "Plane flyer", "Maze", "Ghost house", "Spooky house", "Tubing",
    "Speedway", "Roll coaster", "Subride", "Magic carpet", "Big wheel", "Merrygoround", "Castle", "Mars shuttle",
    "Big dipper", "Water splash", "Monorail", "Snakes ride", "High tower", "Clown ride", "Cowboy acts", "Clown acts",
    "Dolphin acts", "Medieval acts", "Super spin", "Observatory", "Rocket ship", "Worm hole", "Octopus", "Band",
    "Star rocket", "Barn dance", "Buzzy bee",
];

#[derive(Clone, Copy)]
pub struct ShopFacts {
    /// 1 sells food, 2 drink, 3 both, 4 a present to carry, 8 a game to play.
    pub r#type: i32,
    pub research: i32,
    /// What one helping adds to how full of food and of drink a visitor is.
    pub food: i32,
    pub drink: i32,
    /// A present or a prize: the bit a visitor who has one carries, who wants no second.
    pub bit: i32,
    /// The price it came with.
    pub usual: i32,
    /// A stall: how much the game itself draws players.
    pub pull: Option<i32>,
}

/// From the cartridge's table of shops and stalls at $6C798, 78 bytes each.
pub fn shop_facts(rom: &[u8], kind: i32) -> ShopFacts {
    let a = 0x6c798 + 78 * kind;
    let r#type = rom.u8(a + 5);
    ShopFacts {
        r#type,
        research: rom.u16(a + 0x46),
        food: s8(rom, a + 0x37),
        drink: s8(rom, a + 0x38),
        bit: rom.u16(a + 0x3a),
        usual: rom.u16(a + 0x30),
        pull: (r#type == 8).then(|| rom.u16(a + 0x4a)),
    }
}

#[derive(Clone, Copy)]
pub struct RideFacts {
    /// The research needed.
    pub research: i32,
    /// The pictures of its animation.
    pub frames: i32,
    /// It launches cars on a track.
    pub track: bool,
    /// The countries it is offered in, a bit for each.
    pub lands: u32,
}

/// From the cartridge's table of rides at $6AC18, $B0 bytes each.
pub fn ride_facts(rom: &[u8], kind: i32) -> RideFacts {
    let a = 0x6ac18 + 0xb0 * kind;
    RideFacts { research: rom.u16(a + 0x8a), frames: rom.u16(a + 0x9a), track: rom.u8(a + 14) == 2, lands: rom.u32(a + 0xac) }
}

/// The cartridge's record of a country: 24 from $6FDDE on, 34 bytes each.
fn country(land: i32) -> i32 {
    0x6fdde + 34 * if (0..24).contains(&land) { land } else { 11 }
}

/// How well parks with few, some and many rides do in this country.
pub fn land_facts(rom: &[u8], land: i32) -> [i32; 3] {
    [4, 6, 8].map(|at| rom.u16(country(land) + at))
}

/// The year's interest on a loan there, in hundredths of a percent.
pub fn loan_rate(rom: &[u8], land: i32) -> i32 {
    rom.u16(country(land) + 12)
}

pub static MONTHS: [&str; 12] =
    ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
pub static AMOUNTS: [&str; 5] = ["trace", "not much", "average", "a lot", "loads"];
pub static STAFF: [&str; 4] = ["Entertainer", "Mechanic", "Handyman", "Guard"];

/// What each extra does to whoever is served ($1AC48 to $1AD62). None changes what a helping costs.
pub static EXTRAS: [(&str, &str); 6] = [
    ("Sugar", "Sugar: every step up costs 32 mood, and from average on they are hungry again sooner. Trace is kindest."),
    ("Fat", "Fat: every step up costs 32 mood, and from average on they are hungry again sooner. Trace is kindest."),
    ("Salt", "Salt: every step up costs 32 mood, and from average on they get thirsty: good for a drinks shop next door. Trace is kindest."),
    ("Water", "Water in the beer: every step up costs 32 mood, and from average on they are thirsty again sooner. Trace is kindest."),
    ("Ice", "Ice: every step up is worth 32 mood, and it fills them more. It costs you nothing: set it to loads."),
    ("Caffeine", "Caffeine: no effect on mood. Loads makes them walk twice as fast."),
];
