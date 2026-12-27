// SPDX-License-Identifier: GPL-3.0-only
//! What goods and spells do, in our own words, with figures seen in play.

use shared::facts::Table;

#[derive(Default)]
pub struct Goods {
    /// Life it gives back, 255 at most.
    pub life: Option<i32>,
    pub cures: bool,
    /// What the dungeon's traders pay, 0 when they will not have it.
    pub pays: i32,
    /// For things that do neither: what they do, said once, and in two or three words for a list.
    pub does: Option<&'static str>,
    pub short: Option<&'static str>,
    pub good: i32,
}

const fn food(life: i32, pays: i32) -> Goods {
    Goods { life: Some(life), cures: false, pays, does: None, short: None, good: 0 }
}
const CURE: Goods = Goods { life: None, cures: true, pays: 20, does: None, short: None, good: 0 };
const fn other(pays: i32, does: &'static str, short: &'static str, good: i32) -> Goods {
    Goods { life: None, cures: false, pays, does: Some(does), short: Some(short), good }
}

pub static GOODS: Table<i32, Goods> = Table(&[
    (0x05, CURE),
    (0x06, food(100, 50)),
    (0x07, other(1501, "All four elements to 99 uses at once", "elements to 99", 1)),
    (0x08, other(2000, "Enemies do not see you for about three and a half minutes", "enemies blind", 1)),
    (0x09, other(250, "It only poisons you: the pad works the wrong way round", "poison", -1)),
    (0x0a, food(60, 40)),
    (0x0b, food(100, 50)),
    (0x0c, food(60, 40)),
    (0x0d, other(70, "Used, it breaks: a Broken Egg gives 10 life", "breaks", 0)),
    (0x0e, food(10, 10)),
    (0x0f, food(60, 40)),
    (0x10, food(60, 40)),
    (0x11, food(10, 10)),
    (0x12, food(10, 10)),
    (0x13, food(10, 10)),
    (0x14, food(10, 10)),
    (0x15, food(10, 10)),
    (0x16, food(30, 20)),
    (0x17, CURE),
    (0x18, CURE),
    (0x19, food(30, 20)),
    (0x1a, CURE),
    (0x1b, other(250, "Of no use to you: buy it to sell it on", "to sell on", 0)),
    (0x1c, other(0, "Brings you back with full life when you fall, once, by itself", "a second life", 1)),
    (0x21, other(0, "Saves the game where you stand, once", "saves anywhere", 1)),
]);

pub struct Spell {
    /// Where it strikes; None for a spell that harms in no such way.
    pub strength: Option<i32>,
    pub pieces: bool,
    /// What it does otherwise, and in the few words a row has room for.
    pub does: &'static str,
    pub short: &'static str,
}

const fn strikes(strength: i32, pieces: bool) -> Spell {
    Spell { strength: Some(strength), pieces, does: "", short: "" }
}
const fn does(does: &'static str, short: &'static str) -> Spell {
    Spell { strength: None, pieces: false, does, short }
}

/// Each mix of the elements: 1 Air, 2 Fire, 4 Earth, 8 Water.
pub static SPELLS: [Spell; 16] = [
    does("", ""),
    strikes(26, false),
    strikes(30, false),
    strikes(28, false),
    does("5 life off every enemy that stands in the room, whatever its defence", "5 off all in room"),
    strikes(35, false),
    strikes(28, false),
    strikes(34, true),
    does("Gives 10 life back", "10 life back"),
    does("Freezes an enemy for about 2 seconds, without harm", "freezes an enemy"),
    does("Ends poison", "ends poison"),
    strikes(34, true),
    does("A ball circles David. It does enemies no harm", "circles, no harm"),
    does("Destroys skeletons near David", "ends skeletons"),
    does("Takes the next few blows for you", "takes blows"),
    does("5 life off every enemy in the room, about three times", "5 off all, 3 times"),
];
