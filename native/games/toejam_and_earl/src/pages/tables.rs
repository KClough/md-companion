// SPDX-License-Identifier: GPL-3.0-only
//! What presents, Earthlings, food and ranks are, in plain words. The figures are the cartridge's.

use shared::Bytes;

/// Good to open, bad to open, or either way.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Luck {
    Good,
    Bad,
    Mixed,
}

pub struct PresentFacts {
    /// The name as the game's own list of presents has it.
    pub name: &'static str,
    pub luck: Luck,
    /// What it does; {A} is the game's action button.
    pub what: &'static str,
}

const fn present(name: &'static str, luck: Luck, what: &'static str) -> PresentFacts {
    PresentFacts { name, luck, what }
}

/// Each kind, 0 to 27 (ROM $016F40 to $0174A0, and watched in play, opening each kind once).
pub static PRESENTS: [PresentFacts; 28] = [
    present("Icarus wings", Luck::Good, "Hold {A} to fly over water and gaps"),
    present("Spring shoes", Luck::Good, "{A} for a big bounce, over gaps too. Not on Level 0"),
    present("Innertube", Luck::Good, "Cross water without losing health"),
    present("Tomatoes", Luck::Good, "Hold {A} and a direction to throw at Earthlings"),
    present("Sling shot", Luck::Good, "Hold {A} and a direction: tomatoes fly faster"),
    present("Rocket skates", Luck::Good, "Very fast, over water too. Hard to steer"),
    present("Rose bushes", Luck::Good, "Bushes grow behind you"),
    present("Super hitops", Luck::Good, "Hold {A} to run, up to 3 times as fast"),
    present("Doorway", Luck::Good, "A door to another place on this level"),
    present("Food", Luck::Mixed, "+8 health 7 times in 10, else -8"),
    present("Rootbeer", Luck::Good, "+4 health, then 12 to 18 burps. Santa hears them"),
    present("Promotion", Luck::Good, "The next rank at once"),
    present("Togetherness", Luck::Good, "Takes you to your partner"),
    present("Rain cloud", Luck::Bad, "Follows you. Each strike -2 health"),
    present("Fudge sundae", Luck::Good, "+12 health"),
    present("Decoy", Luck::Good, "Earthlings go for it, not you. Gone after 3 hits"),
    present("Total bummer", Luck::Bad, "Costs a life"),
    present("Extra life", Luck::Good, "One more life, 8 at most"),
    present("Randomizer", Luck::Mixed, "Mixes up all wrappings: what you knew is unknown again"),
    present("Telephone", Luck::Good, "Answer it to see more of this level's map"),
    present("Extra buck", Luck::Good, "+1 buck"),
    present("Jackpot", Luck::Good, "+5 bucks"),
    present("Tomato rain", Luck::Bad, "Tomatoes fall on you, -4 health a hit"),
    present("Earthling", Luck::Bad, "An Earthling jumps out"),
    present("School book", Luck::Bad, "Puts you to sleep. Press buttons to wake"),
    present("Boombox", Luck::Good, "Earthlings on the screen stand still"),
    present("Mystery present", Luck::Mixed, "May be any kind. Opening it tells you nothing about the others"),
    present("Bonus hitops", Luck::Good, "Hold {A} to run, up to 3 times as fast"),
];

/// The seconds a present lasts, 0 where it does not: what is left of it goes down 15 times a second.
pub fn present_seconds(rom: &[u8], kind: i32) -> i32 {
    // What the code at $017302 and $0173CC sets it to.
    let (most, hitops) = (rom.u16(0x17304), rom.u16(0x173ce));
    let left = match kind {
        0 => most / 2,
        1..=4 | 6 => most,
        5 => most / 4,
        7 | 27 => hitops,
        // These two were timed in play.
        13 => return 30,
        25 => return 20,
        _ => 0,
    };
    (left + 7) / 15
}

/// How often a kind, 0 to 26, turns up, of 84 presents.
pub fn present_odds(rom: &[u8], kind: i32) -> i32 {
    rom.u8(0xabe38 + kind)
}

/// Points for the next rank, by rank from 0, as the code at $00B878 adds them up.
pub fn rank_next_points(rank: i32) -> Option<i32> {
    (rank < 8).then(|| 10 * (rank + 1) * (rank + 4))
}

/// The ranks as the status bar spells them (ROM $0A9FAA).
pub static RANK_NAMES: [&str; 9] = [
    "Wiener",
    "Dufus",
    "Poindexter",
    "Peanut",
    "Dude",
    "Bro",
    "Homey",
    "Rapmaster",
    "Funklord",
];

pub struct Folk {
    pub name: &'static str,
    /// Does good rather than harm.
    pub friend: bool,
    pub what: &'static str,
}

const fn folk(name: &'static str, friend: bool, what: &'static str) -> Folk {
    Folk { name, friend, what }
}

/// Each kind of Earthling. Speeds against a walk were measured in play.
pub static FOLK: [Folk; 25] = [
    folk("Ship piece", true, ""),
    folk("Little devil", false, "Slower than you: walk away"),
    folk("Hamster ball", false, "Rolls over you. Slower than you"),
    folk("Shopper", false, "Slower than you: walk away"),
    folk("Dentist", false, "Faster than you when he lunges: keep far off"),
    folk("Hula dancer", false, "Near her you must dance along"),
    folk("Bees", false, "Fly over gaps. Slower than you"),
    folk("Cupid", false, "His arrow mixes up your directions"),
    folk("Tornado", false, "Carries you off and drops you elsewhere"),
    folk("Mailbox", false, ""),
    folk("Wizard", true, "Fills your health for 1 buck"),
    folk("Wise man", true, "Names a present for 2 bucks"),
    folk("Nerd herd", false, "A bit slower than you"),
    folk("Lawn mower", false, "As fast as you: throw or stay away"),
    folk("Shark", false, "Stays in the water"),
    folk("Chickens", false, "Fire tomatoes from afar"),
    folk("Boogie man", false, "Hard to see. As fast as you"),
    folk("Opera singer", true, "Sings for 3 bucks: harms all Earthlings in sight"),
    folk("Mole", false, "Steals presents"),
    folk("Ice cream truck", false, "Much faster than you"),
    folk("Santa", true, "Sneak up and touch him: 2 or 3 presents"),
    folk("Mad dentist", false, "Faster than you when he lunges: keep far off"),
    folk("Angry bees", false, "Fly over gaps. Slower than you"),
    folk("Lemonade stand", true, "A free drink gives a life"),
    folk("Hot tub", true, "Fills your health for free"),
];

/// Item kinds $40 to $4F, in order.
pub static FOODS: [&str; 16] = [
    "hamburger",
    "fudge sundae",
    "fudge cake",
    "candy cane",
    "fries",
    "pancakes",
    "watermelon",
    "bacon and eggs",
    "cherry pie",
    "pizza",
    "cereal",
    "fish bones",
    "moldy cheese",
    "moldy bread",
    "slimy fungus",
    "old cabbage",
];
