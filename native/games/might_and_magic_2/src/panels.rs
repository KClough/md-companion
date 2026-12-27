// SPDX-License-Identifier: GPL-3.0-only
//! Might and Magic II's readers for the automap of the current 16 by 16 area and for the party.
//!
//! Measured on the running game, by button input only:
//! - Position: x is the byte $FFF3A4 (east adds 1), y the byte $FFF3A6 (north adds 1), the facing letter (N, E, S, W)
//!   the byte $FFF3B4, the area the byte $FFF3A2 (0 is Middlegate, 11 the sector outside it). places.rs names the
//!   areas.
//! - Outdoors (the 20 sectors) the square byte is not walls but the ground's picture: $00 grass, $1x road (with a
//!   signpost, town or castle on it), $21 and $22 trees, $43 open ground with a few trees (walked onto at C2 8,3),
//!   $64 dense forest (walking into C2 7,14 the game says "Impassable!"), $8A water (seen, not walked into). Other
//!   kinds (mountains, desert, snow) were not met in sectors C1, C2, B2.
//! - Calendar: the era is the word $FFFEA4 (9 for the 900s); the day is the word at
//!   $FFFE7C + 2 * era (1 at the start, 3 after eight rests, as the screen showed) and the year the
//!   word at $FFFE90 + 2 * era (900, as the screen showed; the ten words start as 0, 100 ... 900).
//! - Walls: one byte per square at $FFF422 + y*16 + x, two bits per side: west from bit 0, then
//!   south, east, north. 0 open, 1 wall, 2 door (drawn as a door, walked through), 3 a wall drawn
//!   with a torch (the game answers "Solid!").
//! - The game's own Auto-Map record: a table from $FFF642 with 32 bytes for each of the 60 areas,
//!   in the order of their numbers, the sectors among them (marked at ROM $FB5A, drawn at $28F9C, $780
//!   bytes in an inn's save). Two bytes per row from y 0, the highest bit first by x. A square is marked
//!   with the first step or turn on it, and only while a member has the Cartographer skill.
//! - The title's demonstration walks a party of eight in Middlegate, all with place 0 in the party
//!   (+$0F), where a real party's are 0, 1, 2 and so on.
//! - Party records: $86 bytes each from $FFCE3C (the offsets are below). The condition is the byte +$2B: 0 good, $40
//!   once hit points reached 0 in a fight (unconscious), $81 after further blows (dead; the name turns grey). $44 was
//!   also seen on a member at 0 hit points. The names of the other bits are from the game's own list
//!   (`condition_of`).

use crate::places::{is_sector, place_name};
use serde_json::{json, Map, Value};
use shared::facts::Table;
use shared::Bytes;
use std::collections::BTreeMap;

pub struct AutomapModes {
    pub value: &'static str,
    pub label: &'static str,
}
pub const SIZE: i32 = 16;
pub const AREA: i32 = 0xf3a2;
pub const X: i32 = 0xf3a4;
pub const Y: i32 = 0xf3a6;
pub const FACING: i32 = 0xf3b4;
pub const WALLS: i32 = 0xf422;
pub const GAME_SEEN: i32 = 0xf642;
/// The game's Auto-Map table: bytes for each area, and the number of areas.
pub const ROW_BYTES: i32 = 32;
pub const ROWS: i32 = 60;
pub const PARTY: i32 = 0xce3c;
pub const RECORD_BYTES: i32 = 0x86;
pub const MAX_MEMBERS: i32 = 8;
/// Offsets in a party record.
pub const NAME_LENGTH: i32 = 0x00;
pub const NAME: i32 = 0x01;
/// +$0F is the member's place in the party (0 to 7), not the class: the two agree only for the starting
/// party, made in class order. The class is +$14 (the game's own roster gives Knight 0 for Sir Hyron,
/// Barbarian 7 for Thund R., Sorcerer 4 for Aeriel and Mr. Wizard, as the lists named in town.rs do).
pub const CLASS: i32 = 0x14;
/// The town whose inn the member waits at when not in the party: the area number plus 1 (1 Middlegate ... 5 Sandsobar).
pub const INN: i32 = 0x10;
pub const LEVEL: i32 = 0x25;
pub const AGE: i32 = 0x26;
pub const FOOD: i32 = 0x2a;
pub const CONDITION: i32 = 0x2b;
pub const WORN: i32 = 0x2d;
pub const PACK: i32 = 0x3f;
pub const SLOTS: i32 = 6;
/// The two skills are the two halves of one byte, the first learned in the low half; 0 is none.
/// The game's own code reads +$55 by halves ($E190 counts a skill, $5840 draws the sheet, the skill
/// remover at $24F40 clears it), and buying Cartographer for a member who had it made $33.
pub const SKILLS: i32 = 0x55;
/// The spells known: 48 bits from +$56, highest bit first, in the order of the game's own list of
/// spell names (text block $395: the sorcerer's 48, or the cleric's 48 for a cleric or paladin).
/// A starting sorcerer lacks exactly the three level-1 spells Middlegate's guild sells; the game's
/// own roster gives every hireling caster all 48 ($FF in all six bytes).
pub const SPELLS: i32 = 0x56;
pub const SPELL_BYTES: i32 = 6;
pub const SP: i32 = 0x5c;
pub const SP_MAX: i32 = 0x5e;
/// Gems: a word. Seen in the game's own roster: ten for each level of a caster hireling (30 at
/// level 3, 210 at level 21), none for the others or for the starting party.
pub const GEMS: i32 = 0x60;
pub const HP: i32 = 0x62;
pub const HP_MAX: i32 = 0x64;
pub const GOLD: i32 = 0x6a;
/// Experience is a long, as the training code reads it ($1970E).
pub const EXPERIENCE: i32 = 0x66;
pub const SPELL_LEVEL: i32 = 0x28;
pub const ENDURANCE: i32 = 0x2c;
pub const INTELLECT: i32 = 0x16;
pub const PERSONALITY: i32 = 0x17;
/// Read by the game's own price routines (ROM $18E14 training, $1B304 and $1B278 the temple; prices.rs).
pub const ALIGN_BORN: i32 = 0x12;
pub const ALIGN: i32 = 0x6e;
pub const NO_FEE: i32 = 0x0e;
pub const PRICE_FACTOR: i32 = 0x75;
pub const SQUARES: usize = (SIZE * SIZE) as usize;
/// Skill numbers as the game keeps them, in the order of the game's own list of skill names (text block $37F, checked on the ROM).
pub static SKILLS_BY_NUMBER: &[&'static str] = &[
    "",
    "Arms Master",
    "Athlete",
    "Cartographer",
    "Crusader",
    "Diplomat",
    "Gambler",
    "Gladiator",
    "Hero",
    "Linguist",
    "Merchant",
    "Mountaineer",
    "Navigator",
    "Pathfinder",
    "Pickpocket",
    "Soldier",
];

/// The skill numbers held in a record's skill byte: the low half (learned first), then the high half.
pub fn skills_in(byte: i32) -> Vec<i32> {
    [byte & 15, byte >> 4].into_iter().filter(|&s| s > 0).collect()
}
pub const CARTOGRAPHER: i32 = 3;
pub const PLACE_IN_PARTY: i32 = 0x0f;

fn records() -> impl Iterator<Item = i32> {
    (0..MAX_MEMBERS).map(|i| PARTY + i * RECORD_BYTES)
}

/// True while the title's demonstration walks its own party.
pub fn is_demo(ram: &[u8]) -> bool {
    records().all(|r| ram.u8(r + NAME_LENGTH) != 0 && ram.u8(r + PLACE_IN_PARTY) == 0)
}

pub static THRESHOLDS: &[i32] = &[
    4, 6, 9, 13, 15, 17, 19, 22, 26, 30, 45, 60, 75, 90, 105, 120, 135, 150, 175, 200, 225, 250, 255,
];
/// What a statistic adds (Might to a blow, Accuracy to hitting, Speed to armour class, Endurance to a level's hit points): ROM $DECE, its table at $BF82A.
pub fn bonus_of(stat: i32) -> i32 {
    THRESHOLDS.iter().filter(|&&t| t < stat).count() as i32 - 3
}

/// The class names by the game's class number.
pub static CLASSES: &[&'static str] = &[
    "Knight",
    "Paladin",
    "Archer",
    "Cleric",
    "Sorcerer",
    "Robber",
    "Ninja",
    "Barbarian",
];
pub static SIDES: &[&'static str] = &["N", "E", "S", "W"];
pub static SHIFT: Table<&'static str, i32> = Table(&[("W", 0), ("S", 2), ("E", 4), ("N", 6)]);
pub static STEP: Table<&'static str, [i32; 2]> = Table(&[("N", [0, 1]), ("E", [1, 0]), ("S", [0, -1]), ("W", [-1, 0])]);

/// What a side of a square is: 0 open, 1 wall, 2 door, 3 wall with a torch.
pub fn side_of(cell: i32, side: &'static str) -> i32 {
    cell >> SHIFT.get(side).unwrap_or(&0) & 3
}

/// Whether the party can walk through a side: open or a door.
pub fn passable(cell: i32, side: &'static str) -> bool {
    matches!(side_of(cell, side), 0 | 2)
}

/// The game's own number for the area the party is in (places.rs).
pub fn area_of(ram: &[u8]) -> i32 {
    ram.u8(AREA)
}

/// Whether a kind of ground can be walked on by a party with no outdoor skill or spell: not dense forest ($6x) or water ($8x).
pub fn walkable_ground(cell: i32) -> bool {
    !matches!(cell >> 4, 6 | 8)
}

/// The name in a party record, or None when there is no member.
fn name_at(ram: &[u8], record: i32) -> Option<String> {
    let length = ram.u8(record + NAME_LENGTH);
    let letters = (0..length).map(|k| ram.u8(record + NAME + k) as u8 as char);
    (1..=14).contains(&length).then(|| letters.collect())
}

/// The skill numbers each member holds, for the skills check.
pub fn party_skills(ram: &[u8]) -> Vec<(String, Vec<i32>)> {
    records().map_while(|r| Some((name_at(ram, r)?.trim().into(), skills_in(ram.u8(r + SKILLS))))).collect()
}

pub const ERA: i32 = 0xfea4;
pub const DAYS: i32 = 0xfe7c;
pub const YEARS: i32 = 0xfe90;

/// The day and year the status box shows, or None when the era word is not one of the ten.
pub fn calendar_of(ram: &[u8]) -> Option<(i32, i32)> {
    let era = ram.u16(ERA);
    let (day, year) = (ram.u16(DAYS + era * 2), ram.u16(YEARS + era * 2));
    (era <= 9 && (1..=366).contains(&day) && year <= 9999).then_some((day, year))
}

/// The condition byte in words: the bits in the order of the game's own list of them (text block $37E),
/// which the cures agree with (Awaken clears $10, Cure Disease $04, Cure Poison $08). Equipping a cursed thing sets bit 0.
pub fn condition_of(byte: i32) -> String {
    if byte == 0 {
        return "Good".into();
    }
    if byte & 0x80 != 0 {
        return ["Dead", "Dead", "Stone", "Eradicated"][byte as usize & 3].into();
    }
    let names = ["Cursed", "Silenced", "Diseased", "Poisoned", "Asleep", "Paralysed", "Unconscious"];
    let set: Vec<_> = (0..7).rev().filter(|bit| byte >> bit & 1 != 0).map(|bit| names[bit]).collect();
    set.join(", ")
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct MemberView {
    pub name: String,
    /// The class name, or "" when the number is not one we know.
    pub job: &'static str,
    pub level: i32,
    pub hp: i32,
    pub hp_max: i32,
    pub sp: i32,
    pub sp_max: i32,
    pub age: i32,
    pub food: i32,
    pub gold: i64,
    pub skills: Vec<&'static str>,
    /// "Good", or what ails the member.
    pub condition: String,
    /// The class as the game numbers it (0 Knight to 7 Barbarian).
    pub job_number: i32,
    pub gems: i32,
    /// The spells known, 0 to 47 in the game's order for the member's class (spells.rs).
    pub spells: Vec<i32>,
    /// The town whose inn the member waits at (its area number), or -1.
    pub inn: i32,
    /// The numbers of the items worn and carried (`Tables::item` in foes.rs names them).
    pub worn: Vec<i32>,
    pub pack: Vec<i32>,
    /// The condition byte as the game keeps it (0 good), which the temple's price depends on.
    pub condition_byte: i32,
    /// The two alignment bytes (+$6E now, +$12 what the temple restores it to) and the two other bytes the price routines test (prices.rs).
    pub alignment: i32,
    pub alignment_born: i32,
    pub no_fee: i32,
    pub price_factor: i32,
    pub experience: i64,
    /// The highest level of spells the member has been trained to (0 for none).
    pub spell_level: i32,
    pub endurance: i32,
    pub intellect: i32,
    pub personality: i32,
}
say::fields!(MemberView {
    name, job, level, hp, hp_max, sp, sp_max, age, food, gold, skills, condition, job_number, gems, spells, inn, worn, pack,
    condition_byte, alignment, alignment_born, no_fee, price_factor, experience, spell_level, endurance, intellect, personality
});

/// The party from one work-RAM snapshot: records are read until one has no name.
pub fn party_view(ram: &[u8]) -> Vec<MemberView> {
    let member = |r: i32| {
        let name = name_at(ram, r).filter(|n| n.chars().all(|c| (' '..='~').contains(&c)))?;
        let byte = |at: i32| ram.u8(r + at);
        let word = |at: i32| ram.u16(r + at);
        let slots = |at: i32| (0..SLOTS).map(|k| ram.u8(r + at + k)).filter(|&n| n > 0).collect();
        Some(MemberView {
            name: name.trim().into(),
            job: CLASSES.get(byte(CLASS) as usize).copied().unwrap_or(""),
            level: byte(LEVEL),
            hp: word(HP),
            hp_max: word(HP_MAX),
            sp: word(SP),
            sp_max: word(SP_MAX),
            age: byte(AGE),
            food: byte(FOOD),
            gold: ram.u32(r + GOLD) as i64,
            skills: skills_in(byte(SKILLS)).into_iter().map(|s| SKILLS_BY_NUMBER[s as usize]).collect(),
            condition: condition_of(byte(CONDITION)),
            job_number: byte(CLASS),
            gems: word(GEMS),
            // Spell 0 is the highest bit of the first byte.
            spells: (0..SPELL_BYTES * 8).filter(|i| byte(SPELLS + (i >> 3)) & 0x80 >> (i & 7) != 0).collect(),
            inn: if (1..=5).contains(&byte(INN)) { byte(INN) - 1 } else { -1 },
            worn: slots(WORN),
            pack: slots(PACK),
            condition_byte: byte(CONDITION),
            alignment: byte(ALIGN),
            alignment_born: byte(ALIGN_BORN),
            no_fee: byte(NO_FEE),
            price_factor: byte(PRICE_FACTOR),
            experience: ram.u32(r + EXPERIENCE) as i64,
            spell_level: byte(SPELL_LEVEL),
            endurance: byte(ENDURANCE),
            intellect: byte(INTELLECT),
            personality: byte(PERSONALITY),
        })
    };
    records().map_while(member).collect()
}

pub fn has_cartographer(ram: &[u8]) -> bool {
    party_skills(ram).iter().any(|(_, skills)| skills.contains(&CARTOGRAPHER))
}

/// The side the party faces, or None when the byte is not one of the four letters.
pub fn facing_of(ram: &[u8]) -> Option<&'static str> {
    SIDES.iter().copied().find(|s| s.as_bytes()[0] as i32 == ram.u8(FACING))
}

/// The squares of the area as work RAM has them, row by row from y 0.
pub fn walls_of(ram: &[u8]) -> &[u8] {
    ram.get(WALLS as usize..WALLS as usize + SQUARES).unwrap_or(&[0; SQUARES])
}

/// True while the party is on a map: a facing letter and a map that is not empty.
pub fn on_map(ram: &[u8]) -> bool {
    facing_of(ram).is_some() && ram.u8(X) < SIZE && ram.u8(Y) < SIZE && walls_of(ram).iter().any(|&w| w != 0)
}

pub static AUTOMAP_MODES: &[AutomapModes] = &[
    AutomapModes { value: "with", label: "With Cartographer" },
    AutomapModes { value: "always", label: "Always" },
    AutomapModes { value: "off", label: "Off" },
];
/// The setting "Automap": as the original game (only with a Cartographer), always, or off.
pub fn automap_mode(text: Option<&str>) -> &'static str {
    match text {
        Some("always") => "always",
        Some("off") => "off",
        _ => "with",
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Square {
    pub x: i32,
    pub y: i32,
}
say::fields!(Square { x, y });

/// The party's square and the way it faces.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Pose {
    pub x: i32,
    pub y: i32,
    pub facing: &'static str,
}
say::fields!(Pose { x, y, facing });

#[derive(Clone, Debug, PartialEq)]
pub struct SquareNote {
    pub x: i32,
    pub y: i32,
    pub text: String,
}
say::fields!(SquareNote { x, y, text });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct AutomapView {
    /// False when there is nothing to draw; `why` says so in a few words.
    pub on: bool,
    pub why: &'static str,
    pub area: i32,
    pub title: String,
    /// 256 numbers, row by row from y 0: the square's wall byte, or -1 for a square not yet stood on.
    pub cells: Vec<i32>,
    pub party: Option<Pose>,
    pub cartographer: bool,
    pub notes: Vec<SquareNote>,
    /// True in one of the 20 sectors: the cells are kinds of ground, not walls.
    pub outdoor: bool,
}
say::fields!(AutomapView { on, why, area, title, cells, party, cartographer, notes, outdoor });

/// What is kept of one area: the squares stood on, the ones the game's own Auto-Map holds, their walls, and notes.
#[derive(Clone, Debug, PartialEq)]
pub struct AreaRecord {
    /// True where the party has stood (kept by the companion from the first step).
    pub stood: [bool; SQUARES],
    /// True where the game's own Auto-Map record had the square.
    pub game: [bool; SQUARES],
    /// The wall bytes as last seen; 0 where never seen.
    pub walls: [u8; SQUARES],
    pub notes: Vec<SquareNote>,
}

impl Default for AreaRecord {
    fn default() -> Self {
        Self { stood: [false; SQUARES], game: [false; SQUARES], walls: [0; SQUARES], notes: vec![] }
    }
}

/// 256 characters, "1" where it is true: the form in which squares are saved and shown.
pub fn squares_text(squares: &[bool]) -> String {
    squares.iter().map(|&s| if s { '1' } else { '0' }).collect()
}

fn squares_from(text: &Value) -> Option<[bool; SQUARES]> {
    let text = text.as_str()?.as_bytes();
    (text.len() == SQUARES).then(|| std::array::from_fn(|i| text[i] == b'1'))
}

/// A whole number from a saved record.
pub fn whole(v: &Value) -> Option<i32> {
    v.as_i64().or_else(|| v.as_f64().filter(|n| n.fract() == 0.0).map(|n| n as i64)).and_then(|n| n.try_into().ok())
}

/// The text with runs of whitespace made one space, cut to `most` characters.
pub fn plain_words(text: &str, most: usize) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(most).collect()
}

/// The companion's record of every area, fed with work-RAM snapshots. `changed` is set when it has something new to save.
#[derive(Default)]
pub struct Automap {
    pub areas: BTreeMap<i32, AreaRecord>,
    pub changed: bool,
}

impl Automap {
    /// Takes back a record made by `save`. Anything that is not the right shape is left out.
    pub fn load(&mut self, saved: &Value) {
        for (key, value) in saved.as_object().into_iter().flatten() {
            let Ok(mut area) = key.parse::<i32>() else { continue };
            // Some saved records hold the area as a word with the number in the high byte: 2816 is area 11.
            if area > 255 && area & 0xff == 0 {
                area >>= 8;
            }
            let Some(stood) = squares_from(&value["stood"]) else { continue };
            let hex = value["walls"].as_str().filter(|w| w.len() == SQUARES * 2 && w.is_ascii()).unwrap_or("");
            let wall = |i: usize| hex.get(i * 2..i * 2 + 2).and_then(|h| u8::from_str_radix(h, 16).ok()).unwrap_or(0);
            let note = |n: &Value| Some(SquareNote { x: whole(&n["x"])?, y: whole(&n["y"])?, text: n["text"].as_str()?.into() });
            let record = AreaRecord {
                stood,
                game: squares_from(&value["game"]).unwrap_or([false; SQUARES]),
                walls: std::array::from_fn(wall),
                notes: value["notes"].as_array().into_iter().flatten().filter_map(note).collect(),
            };
            self.areas.insert(area, record);
        }
    }

    pub fn save(&self) -> Map<String, Value> {
        let record = |r: &AreaRecord| {
            json!({
                "stood": squares_text(&r.stood),
                "game": squares_text(&r.game),
                "walls": r.walls.iter().map(|w| format!("{w:02x}")).collect::<String>(),
                "notes": r.notes.iter().map(|n| json!({ "x": n.x, "y": n.y, "text": n.text })).collect::<Vec<_>>(),
            })
        };
        self.areas.iter().map(|(area, r)| (area.to_string(), record(r))).collect()
    }

    /// One snapshot of work RAM: marks the party's square and copies the game's own record.
    pub fn observe(&mut self, ram: &[u8]) {
        // The title's demonstration is not the player's game.
        if is_demo(ram) || !on_map(ram) {
            return;
        }
        let area = area_of(ram);
        let new = !self.areas.contains_key(&area);
        let r = self.areas.entry(area).or_default();
        let at = (ram.u8(Y) * SIZE + ram.u8(X)) as usize;
        let mut changed = new || !r.stood[at];
        r.stood[at] = true;
        for i in 0..SQUARES as i32 {
            let there = area < ROWS && ram.u8(GAME_SEEN + area * ROW_BYTES + (i >> 3)) & 0x80 >> (i & 7) != 0;
            changed |= there && !r.game[i as usize];
            r.game[i as usize] |= there;
        }
        if r.walls != walls_of(ram) {
            r.walls.copy_from_slice(walls_of(ram));
            changed = true;
        }
        self.changed |= changed;
    }

    /// Writes, replaces or (with empty text) removes the note on a square.
    pub fn note(&mut self, area: i32, x: i32, y: i32, text: &str) {
        if !(0..SIZE).contains(&x) || !(0..SIZE).contains(&y) {
            return;
        }
        let r = self.areas.entry(area).or_default();
        r.notes.retain(|n| n.x != x || n.y != y);
        let text = plain_words(text, 80);
        if !text.is_empty() {
            r.notes.push(SquareNote { x, y, text });
        }
        self.changed = true;
    }

    /// The automap of the area the party is in, as the setting asks for it.
    pub fn view(&self, ram: Option<&[u8]>, mode: &str) -> AutomapView {
        let off = |why, cartographer| AutomapView { why, cartographer, area: -1, ..Default::default() };
        let Some(ram) = ram.filter(|ram| on_map(ram)) else { return off("Start a game to see this.", false) };
        let cartographer = has_cartographer(ram);
        if mode == "off" {
            return off("The automap is off (the Automap setting)", cartographer);
        }
        if mode == "with" && !cartographer {
            return off("Nobody in the party has the Cartographer skill. The Automap setting can show the map anyway.", false);
        }
        let area = area_of(ram);
        AutomapView {
            on: true,
            why: "",
            area,
            title: place_name(area),
            cells: self.cells(area, mode),
            party: facing_of(ram).map(|facing| Pose { x: ram.u8(X), y: ram.u8(Y), facing }),
            cartographer,
            notes: self.areas.get(&area).map(|r| r.notes.clone()).unwrap_or_default(),
            outdoor: is_sector(area),
        }
    }

    /// The squares of an area that the setting lets the map show. Always: every square stood on, with or without the
    /// skill. With Cartographer: the game's own record; outdoors the squares stood on as well.
    fn seen(r: &AreaRecord, area: i32, mode: &str, i: usize) -> bool {
        r.game[i] || r.stood[i] && (mode != "with" || is_sector(area))
    }

    /// An area's squares, -1 for those the setting hides.
    pub fn cells(&self, area: i32, mode: &str) -> Vec<i32> {
        let Some(r) = self.areas.get(&area).filter(|_| mode != "off") else { return vec![-1; SQUARES] };
        (0..SQUARES).map(|i| if Self::seen(r, area, mode, i) { r.walls[i] as i32 } else { -1 }).collect()
    }

    /// True when the party has stood on a square of an area or on one beside it.
    pub fn near(&self, area: i32, x: i32, y: i32) -> bool {
        let Some(r) = self.areas.get(&area) else { return false };
        [(0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)].iter().any(|(dx, dy)| {
            let (x, y) = (x + dx, y + dy);
            (0..SIZE).contains(&x) && (0..SIZE).contains(&y) && r.stood[(y * SIZE + x) as usize]
        })
    }
}

/// The shortest route from one square to another through sides known to be open or doors. Every square on it must
/// already be on the map, except the target. Outdoors (`outdoor`) the cells are kinds of ground, and a square is
/// closed by its ground (dense forest, water). Returns the squares after the first, in order, or None when no route
/// is known. `avoid` holds squares (y * 16 + x) the route must not pass through; the target may be one. walk.rs turns
/// a route into button presses.
pub fn route_to(cells: &[i32], from: Square, to: Square, outdoor: bool, avoid: &[i32]) -> Option<Vec<Square>> {
    let (start, goal) = (from.y * SIZE + from.x, to.y * SIZE + to.x);
    if cells.len() != SQUARES || cells.get(start as usize).is_none_or(|&c| c < 0) || !(0..SIZE * SIZE).contains(&goal) {
        return None;
    }
    let mut before = [-1; SQUARES];
    before[start as usize] = start;
    let mut queue = vec![start];
    let mut head = 0;
    while let Some(&at) = queue.get(head) {
        head += 1;
        if at == goal {
            let steps = std::iter::successors(Some(at), |&k| Some(before[k as usize]));
            let mut way: Vec<_> = steps.take_while(|&k| k != start).map(|k| Square { x: k % SIZE, y: k / SIZE }).collect();
            way.reverse();
            return Some(way);
        }
        for (side, [dx, dy]) in STEP.0 {
            if !outdoor && !passable(cells[at as usize], side) {
                continue;
            }
            let (x, y) = (at % SIZE + dx, at / SIZE + dy);
            if !(0..SIZE).contains(&x) || !(0..SIZE).contains(&y) {
                continue;
            }
            let next = y * SIZE + x;
            let cell = cells[next as usize];
            let closed = next != goal && (cell < 0 || avoid.contains(&next));
            if before[next as usize] >= 0 || closed || outdoor && cell >= 0 && !walkable_ground(cell) {
                continue;
            }
            before[next as usize] = at;
            queue.push(next);
        }
    }
    None
}
