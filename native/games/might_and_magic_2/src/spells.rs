// SPDX-License-Identifier: GPL-3.0-only
//! Might and Magic II: the spell book.
//!
//! - Which spells a member knows: 48 bits from +$56 of the party record (`SPELLS` in panels.rs).
//! - The spells' names: read from the player's own ROM at run time (text block $395: 96 names, the
//!   sorcerer's 48 then the cleric's 48, by level).
//! - What each costs and when it may be cast: read from the player's ROM as well (`rule_of`).
//! - Where the unknown ones are sold: the public spell list (dungeoncrawl-classics.com, MM2 spells
//!   database, written for the PC game), in our own short words.
//! - What each does (DOES, STRIKES): read in this game's own spell code, in our own words.
//! - The spells a member is taught free when training brings a new spell level: ROM $BF74B and $BF76B.
//! - The level needed: spell level N at character level 2N - 1 for a cleric or sorcerer, and
//!   2N + 5 (levels 1 to 7 only) for a paladin or archer, as every row of the public list agrees.
//! - Where the map bans Teleport, Etherealize or Surface: the public map list (`is_banned` in places.rs).

use crate::foes::{text_block, Foe, Odds};
use crate::panels::MemberView;
use crate::places::{is_banned, is_sector};
use shared::facts::Table;
use shared::Bytes;

pub const BLOCK_SPELL_NAMES: i32 = 0x395;
/// What a spell costs and when it may be cast.
pub struct SpellRule {
    /// The spell level, 1 to 9. A rule's index in its list (0 to 47) is the spell's bit number.
    pub level: i32,
    /// Spell points. `per` says how the cost grows: "lv", this many for each level of the caster; "foes", plus one a
    /// foe; None, not at all.
    pub sp: i32,
    pub gems: i32,
    pub when: &'static str,
    pub r#where: &'static str,
    pub per: Option<&'static str>,
    /// Which of the map's bans applies (`is_banned` in places.rs).
    pub ban: Option<&'static str>,
}

/// The level of each of the 96, and where it is sold or found, in our own words (shown with "Where sold").
static SPELLS: [(i32, &str); 96] = [
    // The sorcerer's 48, in the game's order (the ROM's list of names agrees with the public list's order).
    (1, "Middlegate mage guild (7,14), 10 gold"),
    (1, "known from the start or found"),
    (1, "Middlegate mage guild (7,14), 1000 gold"),
    (1, "known from the start or found"),
    (1, "known from the start or found"),
    (1, "known from the start or found"),
    (1, "Middlegate mage guild (7,14), 50 gold"),
    (2, "a reward from the wizard Nordon in Middlegate (10,2)"),
    (2, "not sold"),
    (2, "Middlegate mage guild (7,14), 100 gold"),
    (2, "not sold"),
    (2, "not sold"),
    (2, "found in Corak's Cave (Lloyd waits at 7,11)"),
    (2, "Sandsobar mage guild (6,7), 400 gold"),
    (3, "Sandsobar mage guild (6,7), 200 gold"),
    (3, "not sold"),
    (3, "not sold"),
    (3, "Sandsobar mage guild (6,7), 1000 gold"),
    (3, "not sold"),
    (3, "Sandsobar, 7,4, 100 gold"),
    (4, "Sandsobar mage guild (6,7), 500 gold"),
    (4, "Tundara mage guild (14,13), 600 gold"),
    (4, "Tundara mage guild (14,13), 2000 gold"),
    (4, "not sold"),
    (4, "not sold"),
    (4, "not sold"),
    (5, "Tundara mage guild (14,13), 3000 gold"),
    (5, "found in sector C1 (1,8)"),
    (5, "Tundara mage guild (14,13), 3000 gold"),
    (5, "not sold"),
    (5, "not sold"),
    (6, "Vulcania mage guild, 5000 gold"),
    (6, "not sold"),
    (6, "Vulcania mage guild, 5000 gold"),
    (6, "not sold"),
    (6, "Vulcania mage guild, 5000 gold"),
    (7, "found in sector A2 (15,11)"),
    (7, "Vulcania mage guild, 25000 gold"),
    (7, "not sold"),
    (7, "not sold"),
    (8, "not sold"),
    (8, "Atlantium mage guild, 50000 gold"),
    (8, "Atlantium mage guild, 50000 gold"),
    (8, "not sold"),
    (9, "Atlantium mage guild, 100000 gold"),
    (9, "Atlantium mage guild, 100000 gold"),
    (9, "found in sector D1 (5,6), on one day of the year only"),
    (9, "found in Gemmaker's Cave (3,3)"),
    // The cleric's 48 (also the paladin's).
    (1, "Middlegate temple (7,7), 10 gold"),
    (1, "Middlegate temple (7,7), 10 gold"),
    (1, "known from the start or found"),
    (1, "known from the start or found"),
    (1, "known from the start or found"),
    (1, "Middlegate temple (7,7), 1000 gold"),
    (1, "known from the start or found"),
    (2, "not sold"),
    (2, "Sandsobar temple (6,11), 250 gold"),
    (2, "the old druid in sector C3 (1,9)"),
    (2, "not sold"),
    (2, "Sandsobar temple (6,11), 300 gold"),
    (2, "not sold"),
    (2, "Sandsobar temple (6,11), 200 gold"),
    (3, "Tundara temple (11,13), 400 gold"),
    (3, "not sold"),
    (3, "not sold"),
    (3, "not sold"),
    (3, "Tundara temple (11,13), 100 gold"),
    (3, "a man by the river in sector C2 (11,1), 50 gold"),
    (4, "not sold"),
    (4, "found in sector A1 (8,8)"),
    (4, "not sold"),
    (4, "Tundara temple (11,13), 500 gold"),
    (4, "not sold"),
    (4, "Vulcania temple (11,8), 2000 gold"),
    (5, "found in sector A1 (1,14)"),
    (5, "not sold"),
    (5, "found in sector B4 (8,1)"),
    (5, "not sold"),
    (5, "Vulcania temple (11,8), 3000 gold"),
    (6, "found in sector E4 (8,8)"),
    (6, "not sold"),
    (6, "not sold"),
    (6, "found in sector A4 (1,1)"),
    (6, "found in sector A4 (8,8)"),
    (7, "found in sector E4 (14,1)"),
    (7, "Vulcania temple (11,8), 10000 gold"),
    (7, "not sold"),
    (7, "not sold"),
    (8, "found in sector E1 (14,14)"),
    (8, "found in sector E1 (8,8)"),
    (8, "Atlantium temple (4,7), 20000 gold"),
    (8, "not sold"),
    (9, "the elder druid in Druid's Cave (15,14)"),
    (9, "found in sector C1 (5,5), facing south"),
    (9, "Atlantium temple (4,7), 50000 gold"),
    (9, "Atlantium temple (4,7), 100000 gold"),
];

/// The cartridge's table: two bytes a spell.
const RULES: i32 = 0xbf842;

/// The rule of one of the 96 spells from that table. First byte: bit 7 out of a fight only, bit 6 in a fight only, then the gems. Second:
/// bit 7 outdoors only, then the points for each level of the caster in three bits and the fixed points in four.
fn rule_of(rom: &[u8], id: i32) -> SpellRule {
    let (first, second) = (rom.u8(RULES + 2 * id), rom.u8(RULES + 2 * id + 1));
    let a_level = second >> 4 & 7;
    let (sp, per) = match id {
        // The cartridge's code works these two out ($11504).
        42 => (8, Some("foes")),
        46 => (10, Some("foes")),
        _ if a_level > 0 => (a_level, Some("lv")),
        _ => (second & 15, None),
    };
    SpellRule {
        level: SPELLS[id as usize].0,
        sp,
        // More than 50 stands for 100 ($11480).
        gems: if first & 63 > 50 { 100 } else { first & 63 },
        when: if first & 128 != 0 { "peace" } else if first & 64 != 0 { "fight" } else { "any" },
        r#where: if second & 128 != 0 { "out" } else if id == 19 { "in" } else { "any" },
        per,
        ban: match id {
            30 => Some("teleport"),
            38 => Some("etherealize"),
            72 => Some("surface"),
            _ => None,
        },
    }
}

/// The rules of all 96.
pub fn spell_rules(rom: &[u8]) -> Vec<SpellRule> {
    (0..96).map(|id| rule_of(rom, id)).collect()
}

/// How a class casts: from which list, and whether it starts late, as paladins and archers do.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Caster {
    /// "sorcerer" or "cleric".
    pub list: &'static str,
    late: bool,
}

impl Caster {
    /// The level the class needs for spell level N, None when it never gets there.
    pub fn needs(&self, level: i32) -> Option<i32> {
        if self.late { (level <= 7).then_some(2 * level + 5) } else { Some(2 * level - 1) }
    }

    /// The highest spell level that may be cast at a character level (0 for none).
    pub fn highest(&self, level: i32) -> i32 {
        (1..=9).rev().find(|&n| self.needs(n).is_some_and(|need| level >= need)).unwrap_or(0)
    }

    /// The rules of its list, of those of all 96.
    pub fn rules<'a>(&self, all: &'a [SpellRule]) -> &'a [SpellRule] {
        &all[self.offset() as usize..][..48]
    }

    /// Where the list begins in the ROM's list of 96.
    pub fn offset(&self) -> i32 {
        if self.list == "sorcerer" { 0 } else { 48 }
    }
}

/// The two lists, in the ROM's order.
pub const LISTS: [&str; 2] = ["sorcerer", "cleric"];

/// How a class casts, or None for a class that casts nothing.
pub fn caster_of(job: i32) -> Option<Caster> {
    // 0 Knight, 1 Paladin, 2 Archer, 3 Cleric, 4 Sorcerer, 5 Robber, 6 Ninja, 7 Barbarian.
    match job {
        1 => Some(Caster { list: "cleric", late: true }),
        2 => Some(Caster { list: "sorcerer", late: true }),
        3 => Some(Caster { list: "cleric", late: false }),
        4 => Some(Caster { list: "sorcerer", late: false }),
        _ => None,
    }
}

/// A spell's cost in spell points at a caster's level.
pub fn sp_cost(rule: &SpellRule, level: i32) -> i32 {
    if rule.per == Some("lv") { rule.sp * level } else { rule.sp }
}

/// The cost as text, with the part that depends on the fight.
pub fn sp_words(rule: &SpellRule, level: i32) -> String {
    let more = match rule.per {
        Some("foes") => " + 1 a foe",
        _ => "",
    };
    format!("{}{more}", sp_cost(rule, level))
}

pub struct Taught {
    pub sorcerer: &'static [i32],
    pub cleric: &'static [i32],
}
/// The spells that come free with a new spell level at the training ground, by place in each list.
pub static TAUGHT: Taught = Taught {
    sorcerer: &[1, 3, 4, 5, 8, 10, 11, 15, 16, 18, 23, 24, 25, 29, 30, 32, 34, 38, 39, 40, 43],
    cleric: &[2, 3, 4, 6, 7, 10, 12, 15, 16, 17, 20, 22, 24, 27, 29, 32, 33, 38, 39, 43],
};
/// What each spell does in this game, read from its spell code.
pub static DOES: Table<&'static str, &'static [&'static str]> = Table(&[
    (
        "sorcerer",
        &[
            "wakes everybody who sleeps",
            "shows the bonus and the charges of what the caster carries",
            "2-6 damage a level to one foe",
            "4-8 fire damage to one foe",
            "one step of light",
            "tells the square the party is on",
            "puts foes to sleep: 4 and the caster's level, ten at most",
            "a view from above for 5 steps a level",
            "8-16 electric damage to one foe",
            "tells about one foe",
            "jumps two squares ahead",
            "the party floats above the ground",
            "marks a square, and brings the party back to it",
            "adds the caster's level and 10 to the party's guard against magic",
            "4-8 acid damage a level to one foe",
            "flies the party to another sector",
            "nothing found: this game's fight code never asks for it",
            "2-6 electric damage a level to each of 4 foes",
            "holds foes in a web: 4 and the caster's level, ten at most",
            "a view of the walls around for 5 steps a level",
            "6 cold damage a level to one foe",
            "takes the wits of 5 foes",
            "2-6 fire damage a level to each of 6 foes",
            "keeps the party from being taken by surprise",
            "halves the blows struck close by, for this fight",
            "leaves the fight at once",
            "100 damage to one foe",
            "kills 3 foes outright",
            "2-8 damage a level to each of 10 foes",
            "one rest without an ambush",
            "moves the party up to 9 squares",
            "destroys 3 foes; one that withstands it takes 50 damage",
            "weak foes cannot run away",
            "10 cold damage a level to each of 3 foes",
            "gives an item 1 to 6 charges more",
            "20 electric damage a level to one foe",
            "2-12 damage a level to each of 10 foes",
            "makes a second of an item in the backpack, but not of the rarest",
            "walks the party through one wall",
            "strikes 10 foes with something different each time",
            "20-40 fire damage a level to one foe",
            "8-16 electric damage a level to each of 10 foes",
            "25-45 damage to every foe",
            "halves all that hits the party, for this fight",
            "1000 damage to one foe",
            "5-20 fire damage a level to each of 10 foes",
            "40-200 damage to every foe",
            "adds 1 to an item's bonus",
        ],
    ),
    (
        "cleric",
        &[
            "frightens 10 foes",
            "wakes everybody who sleeps",
            "the whole party hits more often, for this fight",
            "heals 8 hit points",
            "one step of light",
            "heals 1-10 hit points a level",
            "destroys the undead, stronger ones from a higher level",
            "heals 15 hit points",
            "one member fights as if 6 levels higher, for this fight",
            "opens a way to another sector, by the day",
            "4-15 damage to one foe",
            "adds to the party's guard against fire, cold, electricity and acid",
            "silences foes: 4 and the caster's level, ten at most",
            "weakens 10 foes",
            "25 cold damage to each of 5 foes",
            "8 food more for each member with room for it",
            "cures poison",
            "holds 5 foes still",
            "20 steps of light",
            "the party walks on water",
            "12-60 acid damage to each of 3 foes",
            "opens the way to the Plane of Air",
            "cures disease",
            "brings a member back to the alignment they were born with",
            "brings the party out to the surface",
            "adds half the caster's level to the party's blows, for this fight",
            "shuts one foe in air",
            "8-40 damage to each of 10 foes",
            "one member strikes 10 foes at once, then falls unconscious",
            "paralyses 10 foes",
            "cures every condition but death, stone and worse",
            "opens the way to the Plane of Earth",
            "makes a member 1 to 10 years younger, now and then older",
            "turns stone back to flesh",
            "shuts one foe in water",
            "opens the way to the Plane of Water",
            "shuts one foe in earth",
            "256-655 fire damage to one foe",
            "10-100 damage to each of 10 foes, and heals each member as much",
            "raises the dead, 9 times in 10; it costs them a year",
            "shuts one foe in fire",
            "opens the way to the Plane of Fire",
            "halves the hit points of 2 foes",
            "takes the party to a town",
            "heals the whole party; the caster ages 5 years; once a fight",
            "destroys the undead",
            "brings back even the eradicated; it costs Endurance and 5 years",
            "frees an item of its curse",
        ],
    ),
]);
pub struct Strike {
    pub least: i32,
    pub most: i32,
    pub foes: i32,
    pub kind: &'static str,
    pub each: bool,
}
pub static STRIKES: Table<&'static str, Table<i32, Strike>> = Table(&[
    (
        "sorcerer",
        Table(&[
            (2, Strike { least: 2, most: 6, foes: 1, kind: "", each: true }),
            (3, Strike { least: 4, most: 8, foes: 1, kind: "Fire", each: false }),
            (8, Strike { least: 8, most: 16, foes: 1, kind: "Electricity", each: false }),
            (14, Strike { least: 4, most: 8, foes: 1, kind: "Acid", each: true }),
            (17, Strike { least: 2, most: 6, foes: 4, kind: "Electricity", each: true }),
            (20, Strike { least: 6, most: 6, foes: 1, kind: "Cold", each: true }),
            (22, Strike { least: 2, most: 6, foes: 6, kind: "Fire", each: true }),
            (26, Strike { least: 100, most: 100, foes: 1, kind: "", each: false }),
            (28, Strike { least: 2, most: 8, foes: 10, kind: "", each: true }),
            (33, Strike { least: 10, most: 10, foes: 3, kind: "Cold", each: true }),
            (35, Strike { least: 20, most: 20, foes: 1, kind: "Electricity", each: true }),
            (36, Strike { least: 2, most: 12, foes: 10, kind: "", each: true }),
            (40, Strike { least: 20, most: 40, foes: 1, kind: "Fire", each: true }),
            (41, Strike { least: 8, most: 16, foes: 10, kind: "Electricity", each: true }),
            (42, Strike { least: 25, most: 45, foes: 10, kind: "", each: false }),
            (44, Strike { least: 1000, most: 1000, foes: 1, kind: "", each: false }),
            (45, Strike { least: 5, most: 20, foes: 10, kind: "Fire", each: true }),
            (46, Strike { least: 40, most: 200, foes: 10, kind: "", each: false }),
        ]),
    ),
    (
        "cleric",
        Table(&[
            (10, Strike { least: 4, most: 15, foes: 1, kind: "", each: false }),
            (14, Strike { least: 25, most: 25, foes: 5, kind: "Cold", each: false }),
            (20, Strike { least: 12, most: 60, foes: 3, kind: "Acid", each: false }),
            (27, Strike { least: 8, most: 40, foes: 10, kind: "", each: false }),
            (37, Strike { least: 256, most: 655, foes: 1, kind: "Fire", each: false }),
            (38, Strike { least: 10, most: 100, foes: 10, kind: "", each: false }),
        ]),
    ),
]);

/// One of the ROM's 96 spells: its list, its level and what it does.
pub fn spell_at(id: i32) -> (&'static str, i32, &'static str) {
    let (list, at) = (LISTS[(id >= 48) as usize], (id % 48) as usize);
    (list, SPELLS[id as usize].0, DOES.get(list).map_or("", |does| does[at]))
}

/// As the guilds and temples number them: "S1/3", "C2/1".
pub fn spell_tag(id: i32) -> String {
    format!("{}{}/{}", if id < 48 { "S" } else { "C" }, spell_at(id).1, number_in_level(id))
}

/// The name a spell has in the ROM, or how the guilds number it.
pub fn spell_name(names: Option<&[String]>, id: i32) -> String {
    names.and_then(|n| n.get(id as usize)).cloned().unwrap_or_else(|| spell_tag(id))
}

/// Why a member cannot learn a spell now, or "" when they can.
pub fn learnable(m: &MemberView, id: i32) -> String {
    let (list, level, _) = spell_at(id);
    if caster_of(m.job_number).is_none_or(|c| c.list != list) {
        format!("not for {}", m.name)
    } else if m.spells.contains(&(id % 48)) {
        format!("{} knows it", m.name)
    } else if m.spell_level < level {
        format!("{} needs spell level {level}", m.name)
    } else {
        String::new()
    }
}

/// A level as text, "?" for one that is never reached.
fn level_words(level: Option<i32>) -> String {
    level.map_or("?".into(), |n| n.to_string())
}

/// Where a spell not known comes from: the training ground, or the shop or place in `SPELLS`.
pub fn source_of(c: &Caster, i: i32) -> String {
    let (level, sold) = SPELLS[(c.offset() + i) as usize];
    if (if c.list == "sorcerer" { TAUGHT.sorcerer } else { TAUGHT.cleric }).contains(&i) {
        format!("free at the training ground with level {}", level_words(c.needs(level)))
    } else {
        sold.into()
    }
}

pub struct SpellLevels {
    pub value: &'static str,
    pub label: &'static str,
}
pub static SPELL_LEVELS: &[SpellLevels] = &[
    SpellLevels { value: "off", label: "Off" },
    SpellLevels { value: "known", label: "Known" },
    SpellLevels { value: "where", label: "Where sold" },
];
/// The setting "Spell book": off (as the original game), the spells known, or those and where the rest are sold.
pub fn spell_level(text: Option<&str>) -> &'static str {
    match text {
        Some("known") => "known",
        Some("where") => "where",
        _ => "off",
    }
}

/// The names of the 96 spells from the ROM, sorcerer's then cleric's, or None for a ROM without them. The game
/// shortens long names with a full stop or a slash; they are shown as the game has them.
pub fn spell_names(rom: &[u8]) -> Option<Vec<String>> {
    text_block(rom, BLOCK_SPELL_NAMES, 96)
}

/// Where the party is, which decides what can be cast.
#[derive(Clone, Copy)]
pub struct Here {
    pub area: i32,
    pub fighting: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct SpellLine {
    /// 1 to 9, and the number within the level (as the game's Cast menu counts).
    pub level: i32,
    pub number: i32,
    pub name: String,
    pub cost: String,
    pub gems: i32,
    /// True when it may be cast here and now (setting aside spell points and gems).
    pub usable: bool,
    /// Why not, or when it may be cast, in a few words.
    pub note: String,
    /// False when the caster's level is too low for it.
    pub level_ok: bool,
    /// True when the caster has the spell points and gems for it now.
    pub afford: bool,
}
say::fields!(SpellLine { level, number, name, cost, gems, usable, note, level_ok, afford });

#[derive(Clone, Debug, PartialEq)]
pub struct UnknownSpell {
    pub level: i32,
    pub number: i32,
    pub name: String,
    pub sold: String,
}
say::fields!(UnknownSpell { level, number, name, sold });

#[derive(Clone, Debug, PartialEq)]
pub struct CasterView {
    pub name: String,
    /// Which of the two lists the member casts from.
    pub list: &'static str,
    pub job: &'static str,
    pub level: i32,
    pub sp: i32,
    pub sp_max: i32,
    pub gems: i32,
    /// The highest spell level the member's level allows (0: none yet).
    pub highest: i32,
    /// The level at which the member's class casts its first spell.
    pub first: i32,
    pub known: Vec<SpellLine>,
    /// With "Where sold": the spells not known up to one level above what the member may cast now, and where each is sold or found.
    pub unknown: Vec<UnknownSpell>,
}
say::fields!(CasterView { name, list, job, level, sp, sp_max, gems, highest, first, known, unknown });

#[derive(Clone, Debug, PartialEq)]
pub struct SpellBookView {
    pub on: bool,
    pub why: &'static str,
    pub level: &'static str,
    pub casters: Vec<CasterView>,
    /// The same by class and level, as the Spells page draws it.
    pub parts: Vec<BookPart>,
}
say::fields!(SpellBookView { on, why, level, casters, parts });

/// The number of one of the 96 spells within its level (1 to 7).
pub fn number_in_level(id: i32) -> i32 {
    (id - id % 48..=id).filter(|&other| SPELLS[other as usize].0 == SPELLS[id as usize].0).count() as i32
}

/// Why a spell cannot be cast here, or "" when it can.
pub fn not_here(rule: &SpellRule, here: Option<Here>) -> &'static str {
    let Some(here) = here else { return "" };
    let outdoor = is_sector(here.area);
    match (rule.when, rule.r#where) {
        ("fight", _) if !here.fighting => "only in a fight",
        ("peace", _) if here.fighting => "not in a fight",
        (_, "out") if !outdoor => "only outdoors",
        (_, "in") if outdoor => "only indoors",
        _ if rule.ban.is_some_and(|ban| is_banned(here.area, ban)) => "this place forbids it",
        _ => "",
    }
}

/// The spell book: for each member who casts, the spells known with their cost at the member's
/// level and whether each may be cast here and now; with "Where sold", the ones not known that the
/// member's class casts and where each is sold or found.
pub fn spell_book_view(
    rules: &[SpellRule],
    names: Option<&[String]>,
    party: &[MemberView],
    here: Option<Here>,
    level: &'static str,
) -> SpellBookView {
    if level == "off" {
        let why = "The spell book is off, as in the original game (the Spell book setting).";
        return SpellBookView { on: false, why, level, casters: vec![], parts: vec![] };
    }
    let caster = |m: &MemberView| {
        let c = caster_of(m.job_number)?;
        let list = c.rules(rules);
        let highest = c.highest(m.level);
        let name_of = |i: i32| spell_name(names, c.offset() + i);
        let known = |&i: &i32| {
            let rule = &list[i as usize];
            let level_ok = rule.level <= highest;
            let why = if level_ok { not_here(rule, here).into() } else { format!("needs level {}", level_words(c.needs(rule.level))) };
            let when = match rule.when {
                "fight" => "fight",
                "peace" => "out of a fight",
                _ => "any time",
            };
            let r#where = match rule.r#where {
                "out" => ", outdoors",
                "in" => ", indoors",
                _ => "",
            };
            SpellLine {
                level: rule.level,
                number: number_in_level(c.offset() + i),
                name: name_of(i),
                cost: sp_words(rule, m.level),
                gems: rule.gems,
                usable: why.is_empty(),
                note: if why.is_empty() { format!("{when}{where}") } else { why },
                level_ok,
                afford: m.sp >= sp_cost(rule, m.level) && m.gems >= rule.gems,
            }
        };
        let unknown = |i: i32| {
            let rule = &list[i as usize];
            // Up to one level above what the member may cast now, so the list stays short.
            let near = rule.level <= highest.max(1) + 1 && c.needs(rule.level).is_some();
            (level == "where" && near && !m.spells.contains(&i)).then(|| UnknownSpell {
                level: rule.level,
                number: number_in_level(c.offset() + i),
                name: name_of(i),
                sold: source_of(&c, i),
            })
        };
        Some(CasterView {
            name: m.name.clone(),
            list: c.list,
            job: m.job,
            level: m.level,
            sp: m.sp,
            sp_max: m.sp_max,
            gems: m.gems,
            highest,
            first: c.needs(1).unwrap_or(1),
            known: m.spells.iter().map(known).collect(),
            unknown: (0..48).filter_map(unknown).collect(),
        })
    };
    let casters: Vec<_> = party.iter().filter_map(caster).collect();
    let why = if casters.is_empty() { "Nobody in the party casts spells." } else { "" };
    SpellBookView { on: true, why, level, casters, parts: book_parts(rules, names, party, here, level) }
}

/// Who knows a spell: `ok` when they can cast it here and now, else why not.
#[derive(Clone, Debug, PartialEq)]
pub struct Knower {
    pub name: String,
    pub ok: bool,
    pub why: String,
}
say::fields!(Knower { name, ok, why });

/// One spell in the book by class and level.
#[derive(Clone, Debug, PartialEq)]
pub struct BookSpell {
    pub tag: String,
    pub name: String,
    pub does: &'static str,
    /// "3 a level, 2 gems".
    pub cost: String,
    /// Out of a fight, outdoors and so on, or "".
    pub when: String,
    pub who: Vec<Knower>,
    /// With "Where sold", for a caster who lacks it: where it is learnt.
    pub missing: String,
}
say::fields!(BookSpell { tag, name, does, cost, when, who, missing });

#[derive(Clone, Debug, PartialEq)]
pub struct BookLevel {
    pub level: i32,
    pub needs: String,
    pub spells: Vec<BookSpell>,
}
say::fields!(BookLevel { level, needs, spells });

#[derive(Clone, Debug, PartialEq)]
pub struct BookPart {
    pub title: &'static str,
    pub casters: Vec<String>,
    pub levels: Vec<BookLevel>,
}
say::fields!(BookPart { title, casters, levels });

fn cost_words(rule: &SpellRule) -> String {
    let points = if rule.per == Some("lv") { format!("{} a level", rule.sp) } else { sp_words(rule, 1) };
    match rule.gems {
        0 => format!("{points} SP"),
        1 => format!("{points} SP, 1 gem"),
        n => format!("{points} SP, {n} gems"),
    }
}

fn when_words(rule: &SpellRule) -> String {
    let when = [("fight", "in a fight"), ("peace", "out of a fight")].iter().find(|w| w.0 == rule.when);
    let r#where = [("out", "outdoors"), ("in", "indoors")].iter().find(|w| w.0 == rule.r#where);
    when.into_iter().chain(r#where).map(|w| w.1).collect::<Vec<_>>().join(", ")
}

/// Every spell of the classes in the party, by class and level: what it does, what it costs, who can cast it
/// now. Known: the levels somebody has reached. Where sold: every level, and where a missing one is learnt.
pub fn book_parts(
    rules: &[SpellRule],
    names: Option<&[String]>,
    party: &[MemberView],
    here: Option<Here>,
    level: &str,
) -> Vec<BookPart> {
    let part = |list: &'static str| {
        let casters = party.iter().filter_map(|m| Some((m, caster_of(m.job_number)?)));
        let who: Vec<_> = casters.filter(|(_, c)| c.list == list).collect();
        let (_, first) = who.first()?;
        let (rules, offset) = (first.rules(rules), first.offset());
        let reached = who.iter().flat_map(|(m, c)| {
            let known = m.spells.iter().map(|&i| rules[i as usize].level);
            known.chain([c.highest(m.level)])
        });
        let last = if level == "where" { 9 } else { reached.max().unwrap_or(1).max(1) };
        let spell = |i: i32| {
            let rule = &rules[i as usize];
            let knower = |m: &MemberView, c: &Caster| {
                let points = sp_cost(rule, m.level);
                let mut why = if rule.level > c.highest(m.level) {
                    format!("from level {}", level_words(c.needs(rule.level)))
                } else {
                    not_here(rule, here).into()
                };
                if why.is_empty() && m.sp < points {
                    why = format!("{} SP short", points - m.sp);
                } else if why.is_empty() && m.gems < rule.gems {
                    why = format!("{} gems short", rule.gems - m.gems);
                }
                Knower { name: m.name.clone(), ok: why.is_empty(), why }
            };
            let lacking = who.iter().find(|(m, _)| level == "where" && !m.spells.contains(&i));
            BookSpell {
                tag: spell_tag(offset + i),
                name: spell_name(names, offset + i),
                does: spell_at(offset + i).2,
                cost: cost_words(rule),
                when: when_words(rule),
                who: who.iter().filter(|(m, _)| m.spells.contains(&i)).map(|(m, c)| knower(m, c)).collect(),
                missing: lacking.map_or(String::new(), |(_, c)| source_of(c, i)),
            }
        };
        let level = |n: i32| {
            let needs = |(m, c): &(&MemberView, Caster)| {
                (c.highest(m.level) < n).then(|| match c.needs(n) {
                    Some(level) => format!("{} from level {level}", m.name),
                    None => format!("{} never", m.name),
                })
            };
            BookLevel {
                level: n,
                needs: who.iter().filter_map(needs).collect::<Vec<_>>().join(", "),
                spells: (0..48).filter(|&i| rules[i as usize].level == n).map(spell).collect(),
            }
        };
        Some(BookPart {
            title: if list == "sorcerer" { "Sorcerer spells" } else { "Cleric spells" },
            casters: who.iter().map(|(m, _)| format!("{}: {} SP, {} gems", m.name, m.sp, m.gems)).collect(),
            levels: (1..=last).map(level).collect(),
        })
    };
    LISTS.into_iter().filter(|_| level != "off").filter_map(part).collect()
}

/// What the party's known spells would take from a foe now: the hit points at the caster's level, and how
/// often the spell works. A spell works when the caster's level and a roll of 1 to 90 reach the foe's
/// resistance to magic and it does not resist the kind; then, the higher the foe's number among the 256
/// kinds, the more often only a quarter goes through ($1E422).
pub fn spell_odds(rules: &[SpellRule], names: Option<&[String]>, party: &[MemberView], foe: &Foe) -> Vec<Odds> {
    let mut out = vec![];
    for (m, c) in party.iter().filter_map(|m| Some((m, caster_of(m.job_number)?))) {
        for &i in &m.spells {
            let rule = &c.rules(rules)[i as usize];
            let Some(strike) = STRIKES.get(c.list).and_then(|s| s.get(i)).filter(|_| rule.level <= c.highest(m.level)) else { continue };
            let times = if strike.each { m.level } else { 1 };
            let (least, most) = (strike.least * times, strike.most * times);
            let resisted = foe.resists.contains(&strike.kind);
            let works = if foe.magic != 0 { (90 - (foe.magic - m.level) + 1).clamp(0, 90) as f64 / 90.0 } else { 1.0 };
            let whole = works * (1.0 - foe.index.min(191) as f64 / 191.0);
            let harm = if least == most { least.to_string() } else { format!("{least}-{most}") };
            let foes = if strike.foes > 1 { format!(" to each of {}", strike.foes) } else { String::new() };
            let short = if m.sp < sp_cost(rule, m.level) {
                ", short of SP"
            } else if m.gems < rule.gems {
                ", short of gems"
            } else {
                ""
            };
            out.push(Odds {
                name: format!("{}: {}", m.name, spell_name(names, c.offset() + i)),
                what: format!("{harm}{foes}{short}"),
                chance: if resisted { "resisted".into() } else { format!("{}%", (whole * 100.0).round()) },
                tone: if resisted { -1 } else { 0 },
            });
        }
    }
    out
}

pub struct Effects {
    pub list: &'static str,
    pub at: i32,
    pub effect: EffectsEffect,
}
pub struct EffectsEffect {
    pub kind: &'static str,
    pub element: Option<&'static str>,
}
/// The spells whose names say what they do to a foe, by index in the class's list of 48. The elements,
/// and Sleep, are spelt as in `Foe::resists`. Spells whose names do not tell what a foe could resist are left out.
pub static EFFECTS: &[Effects] = &[
    Effects {
        list: "sorcerer",
        at: 3,
        effect: EffectsEffect { kind: "element", element: Some("Fire") },
    },
    Effects { list: "sorcerer", at: 6, effect: EffectsEffect { kind: "sleep", element: None } },
    Effects {
        list: "sorcerer",
        at: 8,
        effect: EffectsEffect { kind: "element", element: Some("Electricity") },
    },
    Effects {
        list: "sorcerer",
        at: 14,
        effect: EffectsEffect { kind: "element", element: Some("Acid") },
    },
    Effects {
        list: "sorcerer",
        at: 17,
        effect: EffectsEffect { kind: "element", element: Some("Electricity") },
    },
    Effects {
        list: "sorcerer",
        at: 20,
        effect: EffectsEffect { kind: "element", element: Some("Cold") },
    },
    Effects {
        list: "sorcerer",
        at: 22,
        effect: EffectsEffect { kind: "element", element: Some("Fire") },
    },
    Effects {
        list: "sorcerer",
        at: 33,
        effect: EffectsEffect { kind: "element", element: Some("Cold") },
    },
    Effects {
        list: "sorcerer",
        at: 40,
        effect: EffectsEffect { kind: "element", element: Some("Fire") },
    },
    Effects {
        list: "sorcerer",
        at: 41,
        effect: EffectsEffect { kind: "element", element: Some("Electricity") },
    },
    Effects {
        list: "sorcerer",
        at: 45,
        effect: EffectsEffect { kind: "element", element: Some("Fire") },
    },
    Effects { list: "cleric", at: 6, effect: EffectsEffect { kind: "undead", element: None } },
    Effects {
        list: "cleric",
        at: 14,
        effect: EffectsEffect { kind: "element", element: Some("Cold") },
    },
    Effects {
        list: "cleric",
        at: 20,
        effect: EffectsEffect { kind: "element", element: Some("Acid") },
    },
    Effects {
        list: "cleric",
        at: 37,
        effect: EffectsEffect { kind: "element", element: Some("Fire") },
    },
    Effects { list: "cleric", at: 45, effect: EffectsEffect { kind: "undead", element: None } },
];

/// How a spell fares against a foe: "suits", "resisted" (the foe's kind resists it), or "" when it does nothing to
/// this foe.
pub fn verdict(effect: &EffectsEffect, foe: &Foe) -> &'static str {
    let kind = match effect.kind {
        "undead" => return if foe.undead { "suits" } else { "" },
        "sleep" => "Sleep",
        _ => effect.element.unwrap_or(""),
    };
    if foe.resists.contains(&kind) { "resisted" } else { "suits" }
}

/// The lines of a foe card about the party's spells: which known fight spells suit this foe and which it resists,
/// with who casts them. Only spells the caster's level allows and that may be cast in a fight are named.
pub fn suit_lines(rules: &[SpellRule], names: Option<&[String]>, party: &[MemberView], foe: &Foe) -> Vec<String> {
    let (mut suits, mut resisted): (Vec<(String, Vec<String>)>, Vec<_>) = (vec![], vec![]);
    for (m, c) in party.iter().filter_map(|m| Some((m, caster_of(m.job_number)?))) {
        for e in EFFECTS.iter().filter(|e| e.list == c.list && m.spells.contains(&e.at)) {
            let rule = &c.rules(rules)[e.at as usize];
            let into = match verdict(&e.effect, foe) {
                _ if rule.level > c.highest(m.level) || rule.when == "peace" => continue,
                "suits" => &mut suits,
                "resisted" => &mut resisted,
                _ => continue,
            };
            let spell = spell_name(names, c.offset() + e.at);
            let short = if m.sp < sp_cost(rule, m.level) { ", short of points" } else { "" };
            let who = format!("{}{short}", m.name);
            match into.iter_mut().find(|s| s.0 == spell) {
                Some(s) => s.1.push(who),
                None => into.push((spell, vec![who])),
            }
        }
    }
    let words = |all: &[(String, Vec<String>)]| all.iter().map(|(s, who)| format!("{s} ({})", who.join(", "))).collect::<Vec<_>>().join("; ");
    let mut out = vec![];
    if !suits.is_empty() {
        let aside = if foe.magic != 0 { format!(" It turns {}% of spells aside.", foe.magic) } else { String::new() };
        out.push(format!("Spells that suit it: {}.{aside}", words(&suits)));
    }
    if !resisted.is_empty() {
        out.push(format!("Spells it resists: {}.", words(&resisted)));
    }
    out
}
