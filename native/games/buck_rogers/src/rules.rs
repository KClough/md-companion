// SPDX-License-Identifier: GPL-3.0-only
//! The game's own sums, for the pages that tell what a choice does: what a weapon or armour makes of each member, the
//! chance and harm of a blow, what a skill point is worth, what the next level brings, and what each ship's gun does.
//! Every table is read from the player's own cartridge; every sum follows the routine that the game runs ("combat
//! figures" at $6D1E, the shot at $10400, the blast at $10FAA, the skill test at $4FB0, training at $0CD0, the ships'
//! fire at $1888E).

use crate::facts::{item_name, named, screen, text, ALL_PLACES, AREA, RECORD, RECORDS, SCREEN, STATE, STATES, TEAM_PLACES};
use shared::Bytes;
use std::collections::BTreeMap;

/// In a record's order.
pub const ABILITIES: [&str; 5] = ["Strength", "Dexterity", "Constitution", "Charisma", "Technical ability"];

// Cartridge tables.
const STATS: i32 = 0x779e;
const STR_HARM: i32 = 0x7741;
const STR_HIT: i32 = 0x7758;
const DEX_ARMOUR: i32 = 0x776f;
const DEX_HIT: i32 = 0x7786;
const BLASTS: i32 = 0x10f69;
const HITS_DIE: i32 = 0x0b78;
const CON_HITS: i32 = 0x0b7c;
const ATTACKS: i32 = 0x0bb0;
const EXPERIENCE: i32 = 0x0c16;
const RACE_CHANGES: i32 = 0x063b;
const SKILL_ABILITY: i32 = 0x4ffc;
const SHIPS: i32 = 0x17722;
const SHIP_ARMS: i32 = 0x176fa;

fn sign(v: i32) -> i32 {
    v as u8 as i8 as i32
}

fn table(rom: &[u8], at: i32, i: i32) -> i32 {
    sign(rom.u8(at + i.max(0)))
}

/// The game's own slots of a member: nine carried, then weapon, goggles, armour and ECM package.
pub const SLOTS: i32 = 13;
pub const WEAPON_SLOT: usize = 9;
pub const ARMOUR_SLOT: usize = 11;

#[derive(Clone, Debug, PartialEq)]
pub struct Item {
    /// The base item, whose figures it has.
    pub id: i32,
    pub name: String,
    /// What the maker adds: 1 Martian, 2 Venusian, 3 Mercurian, 4 Lunarian.
    pub tier: i32,
    pub price: i32,
    pub count: i32,
    /// 0 weapon or grenade, 1 armour, 3 goggles, 7 ECM package, others have no place of their own.
    pub sort: i32,
    /// For a weapon: 0 blade, 1 needles and bolts, 2 rockets, 3 laser, 5 heat, 6 stunner, 7 rocket launcher, 8 grenade,
    /// 9 plasma.
    pub kind: i32,
    /// The blast it makes (5 dazzle, 6 explosive, 8 chaff, 9 mist, 10 plasma, 11 launcher, 12 stun), 0 for none.
    pub blast: i32,
    /// Attacks a round, times two.
    pub rate: i32,
    pub dice: i32,
    pub sides: i32,
    pub bonus: i32,
    pub range: i32,
    /// For armour: what it takes off the armour class.
    pub guard: i32,
}

impl Item {
    /// The slot it is worn in, or none for a thing that is only carried.
    pub fn worn_in(&self) -> Option<usize> {
        match self.sort {
            0 => Some(WEAPON_SLOT),
            1 => Some(ARMOUR_SLOT),
            3 => Some(10),
            7 => Some(12),
            _ => None,
        }
    }
}

/// An item's ten bytes, in a member's pack, a shop or the spoils of a fight.
pub fn item_at(bytes: &[u8], at: i32, rom: &[u8]) -> Option<Item> {
    let id = bytes.u8(at);
    if id == 0 || id > 0x26 {
        return None;
    }
    let s = STATS + id * 8;
    let [sort, kind, rate, dice, sides, bonus] = [0, 1, 2, 3, 4, 5].map(|i| rom.u8(s + i));
    let (tier, blast) = (bytes.u8(at + 4), bytes.u8(at + 9));
    Some(Item {
        id,
        name: item_name(rom, &[1, 2, 3].map(|i| bytes.u8(at + i))),
        tier,
        price: bytes.u16(at + 6),
        count: bytes.u8(at + 8) & 0x7f,
        sort,
        kind,
        blast: if (5..=12).contains(&blast) && sort == 0 { blast } else { 0 },
        rate,
        dice,
        sides,
        bonus,
        range: rom.u8(s + 7).max(1),
        guard: if sort == 1 { kind - 50 + tier } else { 0 },
    })
}

fn record_of(ram: &[u8], place: i32) -> i32 {
    RECORDS + ram.u8(STATES + place * STATE + 2) * RECORD
}

/// What a place holds, slot by slot.
pub fn pack(ram: &[u8], rom: &[u8], place: i32) -> Vec<Option<Item>> {
    (0..SLOTS).map(|i| item_at(ram, record_of(ram, place) + 84 + i * 10, rom)).collect()
}

#[derive(Clone, Debug, PartialEq)]
pub struct Figures {
    /// The game's count: a d20 at or under attack less armour plus 20 hits.
    pub attack: i32,
    pub armour: i32,
    pub rate: i32,
    pub dice: i32,
    pub sides: i32,
    pub bonus: i32,
    pub range: i32,
    pub weapon: Option<Item>,
}

/// Whether the team's gear has been taken away (the game then lets it fight with bare hands).
const NO_GEAR: i32 = 0x97ae;
/// What each side of a fight adds to its attacks.
const SIDE_BONUS: i32 = 0xd499;

/// What lies on someone for a while: 32 lines of place, effect and rounds left; lasting ones are among a record's marks.
const EFFECTS: i32 = 0xd49c;
const DAZZLED: i32 = 0x0d;
const STUNNED: i32 = 0x0e;

fn has_mark(ram: &[u8], place: i32, mark: i32) -> bool {
    (67..77).any(|i| ram.u8(record_of(ram, place) + i) == mark)
}

fn under(ram: &[u8], place: i32, effect: i32) -> bool {
    has_mark(ram, place, effect) || (0..32).any(|i| ram.u8(EFFECTS + i * 3 + 1) == effect && ram.u8(EFFECTS + i * 3) == place)
}

/// Another weapon or armour than the place has: `None` leaves the slot as it is, `Some(None)` leaves it bare.
#[derive(Clone, Copy, Default)]
pub struct Change<'a> {
    pub weapon: Option<Option<&'a Item>>,
    pub armour: Option<Option<&'a Item>>,
}

/// A place's figures as the game works them out, or with something else in hand.
pub fn figures(ram: &[u8], rom: &[u8], place: i32, change: Change) -> Figures {
    let at = record_of(ram, place);
    let bare = place < TEAM_PLACES && ram.u8(NO_GEAR) != 0;
    let held = pack(ram, rom, place);
    let weapon = change.weapon.unwrap_or(held[WEAPON_SLOT].as_ref()).filter(|_| !bare);
    let armour = change.armour.unwrap_or(held[ARMOUR_SLOT].as_ref()).filter(|_| !bare);
    let (strength, dexterity) = (ram.u8(at + 16), ram.u8(at + 17));
    let mut attack = ram.u8(at + 34);
    let mut bonus = sign(ram.u8(at + 44));
    let [mut rate, mut dice, mut sides] = [38, 40, 42].map(|i| ram.u8(at + i));
    if let Some(weapon) = weapon {
        (rate, dice, sides, bonus) = (weapon.rate, weapon.dice, weapon.sides, weapon.bonus);
        let skilled = weapon.tier + (0..5).filter(|i| ram.u8(at + 77 + i) == weapon.id).count() as i32;
        attack += skilled;
        bonus += skilled;
        if weapon.kind != 0 {
            attack += table(rom, DEX_HIT, dexterity);
        }
    }
    if weapon.is_none_or(|w| w.kind == 0) {
        attack += table(rom, STR_HIT, strength);
        bonus += table(rom, STR_HARM, strength);
    }
    let worn = ram.u8(at + 37) + armour.map_or(0, |a| a.guard);
    let mut guard = worn + table(rom, DEX_ARMOUR, dexterity);
    if ram.u8(SCREEN) == screen::FIGHT {
        attack += sign(ram.u8(SIDE_BONUS + (ram.u8(STATES + place * STATE + 1) & 1)));
        let dazzled = under(ram, place, DAZZLED);
        if dazzled {
            attack -= 4;
        }
        // Whoever is dazzled or stunned cannot dodge: worse than a blow from behind.
        if dazzled || under(ram, place, STUNNED) {
            guard = worn - 4;
        }
    }
    Figures { attack, armour: guard, rate, dice, sides, bonus, range: weapon.map_or(1, |w| w.range), weapon: weapon.cloned() }
}

/// Armour class as the game shows it: lower is better.
pub fn armour_class(armour: i32) -> i32 {
    60 - armour
}

/// The chance of one blow in per cent: never under 5, never over 95. `away` in squares; none when out of reach.
pub fn chance(attack: i32, armour: i32, away: i32, range: i32) -> Option<i32> {
    if away > range {
        return None;
    }
    let mut value = attack - armour + 20;
    if range > 1 && away > range >> 1 {
        value -= if away > (range * 3) >> 2 { 5 } else { 2 };
    }
    Some(value.clamp(1, 19) * 5)
}

/// The two distances between places, the longer first.
fn apart(ram: &[u8], a: i32, b: i32) -> [i32; 2] {
    let side = |n| (ram.u8(STATES + a * STATE + n) - ram.u8(STATES + b * STATE + n)).abs();
    let (dx, dy) = (side(18), side(19));
    [dx.max(dy), dx.min(dy)]
}

/// Squares from one place to another as the game counts them: a slanting step is one and a half.
pub fn squares(ram: &[u8], a: i32, b: i32) -> i32 {
    let [long, short] = apart(ram, a, b);
    long + (short >> 1)
}

/// The least and most harm of one hit.
pub fn harm(f: &Figures) -> [i32; 2] {
    [(f.dice + f.bonus).max(0), (f.dice * f.sides + f.bonus).max(0)]
}

pub fn middle([least, most]: [i32; 2]) -> f64 {
    f64::from(least + most) / 2.0
}

/// What a round does on the whole, in hits, at a chance in per cent.
pub fn a_round(f: &Figures, percent: i32) -> f64 {
    f64::from(f.rate) / 2.0 * f64::from(percent) * middle(harm(f)) / 100.0
}

/// What a save does against the harm of a blast.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Saved {
    Same,
    Half,
    None,
}

/// Squares round the middle that a blast reaches, and what a save does against it.
pub fn blast_of(rom: &[u8], blast: i32) -> (i32, Saved) {
    let at = BLASTS + blast * 5;
    let saved = match rom.u8(at + 3) {
        1 => Saved::Half,
        2 => Saved::None,
        _ => Saved::Same,
    };
    (rom.u8(at + 1), saved)
}

/// The blasts that do harm: explosives, plasma and the launcher's rockets. The rest dazzle, stun, heal or leave a cloud.
pub fn harmful(blast: i32) -> bool {
    [6, 10, 11].contains(&blast)
}

/// The chance in per cent that a place saves against a blast.
fn saves(ram: &[u8], place: i32) -> i32 {
    (21 - ram.u8(record_of(ram, place) + 21)).clamp(1, 19) * 5
}

const GRENADE_LAUNCHER: i32 = 0x10;

/// How far a member throws or shoots a thing: a launcher in the pack carries a grenade 12 squares.
pub fn reach_of(item: &Item, held: &[Option<Item>]) -> i32 {
    let launcher = item.kind == 8 && held.iter().flatten().any(|i| i.id == GRENADE_LAUNCHER);
    if launcher { 12 } else { item.range }
}

/// The share of an item's hits that count against a foe: 0 none, 1 all. From the creature's list of marks and what it
/// carries. The marks do nothing against bare fists.
fn counts(ram: &[u8], place: i32, item: Option<&Item>) -> f64 {
    let Some(item) = item else { return 1.0 };
    let has = |mark| has_mark(ram, place, mark);
    let (kind, wears) = (item.kind, ram.u8(record_of(ram, place) + 47));
    let mut share = 1.0;
    if (has(0x17) && (item.id == 0x0e || item.id == 0x11)) || (has(0x18) && kind == 3) || (has(0x14) && kind == 2) {
        return 0.0;
    }
    if has(0x19) && [1, 2, 5].contains(&kind) {
        share /= 2.0;
    }
    if has(0x1a) && (1..=5).contains(&kind) {
        share /= 2.0;
    }
    if has(0x1b) && kind == 0 {
        share /= 2.0;
    }
    if kind == 2 && wears & 4 != 0 {
        share *= 0.25;
    } else if kind == 2 && wears & 2 != 0 {
        share *= 0.5;
    }
    share
}

// The item under the player's hand.

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Counter {
    Shop,
    Spoils,
    Pack,
}

#[derive(Clone, Debug, PartialEq)]
pub struct InHand {
    pub place: Counter,
    pub item: Item,
    /// Whose pack it is in, and the slot it lies in there.
    pub owner: Option<i32>,
    pub slot: Option<i32>,
    /// The member under the frame while a thing is held: who would get it.
    pub over: Option<i32>,
    /// What the shop asks.
    pub asks: Option<i32>,
}

const HIGHLIGHT: i32 = 0xd594;
/// The routine that writes the line under the menu, and the frame of the page that called it: they tell the screens
/// apart.
const LINE: i32 = 0xd5a0;
const FRAME: i32 = 0xd59c;
const COUNTER_LINE: u32 = 0x169c6;
const PACK_LINE: u32 = 0x7e6e;
/// In a pack's page the members stand after its thirteen slots, the shop and the way out.
const PACK_TEAM: i32 = 15;
const STOCK: i32 = 0x6af6;
const STOCKED: i32 = 0xb9f3;
const IS_SHOP: i32 = 0xba60;
/// What the shop asks of an item's own price, in sixteenths.
const MARKUP: i32 = 0x9e63;
/// Whose turn or page it is.
pub const ACTOR: i32 = 0xca20;

/// Which of a shop, the spoils and a member's pack is on show, and the item the player holds or points at there.
pub fn in_hand(ram: &[u8], rom: &[u8]) -> (Option<Counter>, Option<InHand>) {
    let line = ram.u32(LINE);
    let frame = (ram.u32(FRAME) & 0xffff) as i32;
    let highlight = ram.u8(HIGHLIGHT);
    if line == COUNTER_LINE && ram.u8(SCREEN) == screen::TREASURE {
        let place = if ram.u8(IS_SHOP) != 0 { Counter::Shop } else { Counter::Spoils };
        let held = ram.u8(frame - 12);
        let at = if held < 0x80 { held } else { highlight };
        let item = if at >= 9 && at - 9 < ram.u8(STOCKED) { item_at(ram, STOCK + (at - 9) * 10, rom) } else { None };
        let hand = item.map(|item| InHand {
            place,
            owner: None,
            slot: None,
            over: (held < 0x80 && highlight < TEAM_PLACES).then_some(highlight),
            asks: (place == Counter::Shop).then(|| (item.price * ram.u8(MARKUP)) >> 4),
            item,
        });
        return (Some(place), hand);
    }
    let owner = ram.u8(ACTOR);
    if line == PACK_LINE && ram.u8(AREA) != 0 && owner < TEAM_PLACES {
        let held = ram.u8(frame - 0x4c);
        let at = if held < 0x80 { held } else { highlight };
        let item = if at < SLOTS { item_at(ram, record_of(ram, owner) + 84 + at * 10, rom) } else { None };
        let to = highlight - PACK_TEAM;
        let hand = item.map(|item| InHand {
            place: Counter::Pack,
            item,
            owner: Some(owner),
            slot: Some(at),
            over: (held < 0x80 && (0..TEAM_PLACES).contains(&to)).then_some(to),
            asks: None,
        });
        return (Some(Counter::Pack), hand);
    }
    (None, None)
}

// A fight.

#[derive(Clone, Debug, PartialEq)]
pub struct Fighter {
    pub place: i32,
    pub name: String,
    pub foe: bool,
    pub hits: i32,
    pub most: i32,
    pub armour: i32,
    pub weapon: String,
    /// The harm of one of its hits.
    pub harm: [i32; 2],
    pub attack: i32,
    pub range: i32,
}

/// The places still standing in a fight.
pub fn fighters(ram: &[u8], rom: &[u8]) -> Vec<Fighter> {
    let fighter = |place: i32| {
        let (s, at) = (STATES + place * STATE, record_of(ram, place));
        let state = ram.u8(s);
        if state == 0 || state & 0xc0 != 0 || at + RECORD > STATES {
            return None;
        }
        let f = figures(ram, rom, place, Change::default());
        let name = text(ram, at, 16);
        let (hits, most) = (ram.u8(s + 14), ram.u8(at + 46));
        Some(Fighter {
            place,
            name: named(&single_spaces(&name)),
            foe: ram.u8(s + 1) & 1 == 0,
            hits,
            most: most.max(hits),
            armour: f.armour,
            harm: harm(&f),
            attack: f.attack,
            range: f.range,
            weapon: f.weapon.map_or(String::new(), |w| w.name),
        })
    };
    (0..ALL_PLACES).take_while(|place| STATES + (place + 1) * STATE <= ACTOR).filter_map(fighter).collect()
}

fn single_spaces(name: &str) -> String {
    let mut out = String::new();
    for c in name.chars() {
        if c != ' ' || !out.ends_with(' ') {
            out.push(c);
        }
    }
    out
}

/// The weapons and grenades a place can fight with: the one in hand first, then those in the pack, each once.
pub fn arms(ram: &[u8], rom: &[u8], place: i32) -> Vec<Option<Item>> {
    if place < TEAM_PLACES && ram.u8(NO_GEAR) != 0 {
        return vec![None];
    }
    let held = pack(ram, rom, place);
    let mut out = vec![held[WEAPON_SLOT].clone()];
    for item in held[..WEAPON_SLOT].iter().flatten().filter(|i| i.sort == 0) {
        if !out.iter().flatten().any(|i| i.id == item.id && i.tier == item.tier) {
            out.push(Some(item.clone()));
        }
    }
    out
}

pub struct Blow {
    /// Per cent, or none when it does not reach.
    pub hit: Option<i32>,
    /// What a turn takes off on the whole.
    pub about: f64,
    /// The foe shrugs the weapon off.
    pub none: bool,
}

/// What a place's turn with a weapon does to a foe, from where both stand.
pub fn blow(ram: &[u8], rom: &[u8], place: i32, weapon: Option<&Item>, foe: &Fighter) -> Blow {
    let away = squares(ram, place, foe.place);
    let f = figures(ram, rom, place, Change { weapon: Some(weapon), armour: None });
    if let Some(weapon) = weapon.filter(|w| w.blast != 0) {
        // A thing that bursts is thrown at a square: the target's armour does not help it.
        let hit = chance(f.attack, 50, away, reach_of(weapon, &pack(ram, rom, place)));
        let saved = f64::from(saves(ram, foe.place)) / 100.0;
        let (least, most) = (weapon.dice, weapon.dice * weapon.sides);
        let full = if harmful(weapon.blast) { (middle([least, most]) + f64::from(weapon.bonus + weapon.tier)).max(0.0) } else { 0.0 };
        let each = full
            * match blast_of(rom, weapon.blast).1 {
                Saved::Same => 1.0,
                Saved::Half => 1.0 - saved / 2.0,
                Saved::None => 1.0 - saved,
            };
        return Blow { hit, about: hit.map_or(0.0, |hit| each * f64::from(hit) / 100.0), none: false };
    }
    let hit = chance(f.attack, foe.armour, away, f.range);
    let share = counts(ram, foe.place, weapon);
    Blow { hit, about: hit.map_or(0.0, |hit| a_round(&f, hit) * share), none: share == 0.0 }
}

/// How many stand within a blast round a place: the foes, and the team's own side.
pub fn within(ram: &[u8], all: &[Fighter], centre: i32, reach: i32) -> [usize; 2] {
    let near = |f: &&Fighter| {
        let [long, short] = apart(ram, centre, f.place);
        2 * long + short <= 2 * reach + 1
    };
    [true, false].map(|foe| all.iter().filter(near).filter(|f| f.foe == foe).count())
}

/// Three bytes that the game's aim leaves behind: the number a d20 must not pass, the distance and the target.
const AIM: std::ops::Range<usize> = 0xd511..0xd514;

/// The target under the player's frame, with the game's own chance in per cent. The numbers stay behind from the turn
/// before: `aim_key` tells whether they have changed since.
pub fn aimed(ram: &[u8]) -> Option<(i32, i32)> {
    let [value, away, place] = [0, 1, 2].map(|i| ram.u8(AIM.start as i32 + i));
    let actor = ram.u8(ACTOR);
    let stands = place < ALL_PLACES && ram.u8(STATES + place * STATE) == 1;
    (stands && (1..=19).contains(&value) && actor < TEAM_PLACES && squares(ram, actor, place) == away).then_some((place, value * 5))
}

pub fn aim_key(ram: &[u8]) -> Vec<u8> {
    ram[AIM].to_vec()
}

// Skills and levels.

/// The fourteen skills in the game's order; the first four are the careers' own.
pub const SKILLS: [&str; 14] = [
    "Pilot rocket",
    "Treat wounds",
    "Tactics",
    "Bypass security",
    "Zero gravity",
    "Perception",
    "Demolition",
    "Stealth",
    "Climbing",
    "Fast talk",
    "First aid",
    "Repair rocket",
    "Library search",
    "Programming",
];
pub const SKILL_MOST: i32 = 12;

fn ability_of(rom: &[u8], skill: usize) -> usize {
    rom.u8(SKILL_ABILITY + skill as i32) as usize
}

/// The chance in per cent of an ordinary try: 8 a point up to twice the level, then 2, and the ability on top. No point,
/// no try.
pub fn skill_chance(rom: &[u8], skill: usize, points: i32, level: i32, abilities: &[i32]) -> i32 {
    if points <= 0 {
        return 0;
    }
    let full = 2 * level;
    let value = if points <= full { points * 8 } else { (points - full) * 2 + full * 8 };
    (value + abilities.get(ability_of(rom, skill)).unwrap_or(&0)).min(100)
}

/// Which ability helps a skill.
pub fn skill_ability(rom: &[u8], skill: usize) -> &'static str {
    ABILITIES.get(ability_of(rom, skill)).unwrap_or(&"")
}

pub struct Grown {
    pub name: String,
    pub career: i32,
    pub level: i32,
    pub experience: i64,
    /// What the next level asks; none at the last.
    pub next: Option<i64>,
    /// What the one after asks: a member keeps no more than one short of it when it trains.
    pub after: Option<i64>,
    /// The hits the next level brings, least and most.
    pub hits: [i32; 2],
    /// How many steps of five in a hundred the next level adds to every shot.
    pub attack: i32,
    /// The next level makes it one step easier to escape a blast.
    pub save: bool,
    /// The next level lets a warrior pick a weapon.
    pub pick: bool,
    pub abilities: Vec<i32>,
    pub skills: Vec<i32>,
}
const LAST_LEVEL: i32 = 8;
pub const WARRIOR: i32 = 3;

pub fn grown(ram: &[u8], rom: &[u8], place: i32) -> Grown {
    let at = record_of(ram, place);
    let (career, level) = (ram.u8(at + 24), ram.u8(at + 25));
    // Four careers of eight thresholds each; the last of each is out of reach.
    let need = |l: i32| (2..=LAST_LEVEL).contains(&l).then(|| i64::from(rom.u32(EXPERIENCE + (career - 1) * 32 + (l - 2) * 4)));
    let con = table(rom, CON_HITS, ram.u8(at + 18));
    let gain = if career == WARRIOR { con } else { con.min(2) };
    let die = rom.u8(HITS_DIE + career - 1);
    let attack_at = |l: i32| rom.u8(ATTACKS + career * 8 + l - 10);
    let bytes = |from: i32, count: i32| (0..count).map(|i| ram.u8(at + from + i)).collect();
    Grown {
        name: named(&text(ram, at, 16)),
        career,
        level,
        experience: i64::from(ram.u32(at + 30)),
        next: need(level + 1),
        after: need(level + 2),
        hits: [(1 + gain).max(1) + 4, (die + gain).max(1) + 4],
        attack: if level < LAST_LEVEL { attack_at(level + 1) - attack_at(level) } else { 0 },
        save: (level + 1) % 2 == 0,
        pick: career == WARRIOR && (level + 1) % 2 == 0,
        abilities: bytes(16, 5),
        skills: bytes(49, 14),
    }
}

/// What a race does to the five abilities.
pub fn race_changes(rom: &[u8], race: i32) -> [i32; 5] {
    std::array::from_fn(|i| sign(rom.u8(RACE_CHANGES + race * 5 + i as i32)))
}

/// The careers that the races 1 to 3 may take.
pub const RACE_CAREERS: [&[usize]; 4] = [&[], &[1, 2, 3, 4], &[1, 3], &[2]];

/// Of a career: the die for its hits, its attack at levels 2 and 8, and the experience that level 8 asks.
pub fn career_figures(rom: &[u8], career: i32) -> (i32, [i32; 2], u32) {
    let at = ATTACKS + career * 8;
    (rom.u8(HITS_DIE + career - 1), [rom.u8(at - 8), rom.u8(at - 2)], rom.u32(EXPERIENCE + (career - 1) * 32 + 24))
}

/// The page on which points are handed out keeps its list on the stack; the list itself tells that the page is on show.
const STACK: i32 = 0xfc00;

pub struct Handing {
    pub place: i32,
    /// The points still to give, and those of this session.
    pub left: i32,
    pub of: i32,
    /// The skill under the frame.
    pub at: Option<usize>,
    /// Each skill on the page with its points as they stand now, those given in this session among them.
    pub points: Vec<(usize, i32)>,
    pub given: BTreeMap<usize, i32>,
}

pub fn handing(ram: &[u8]) -> Option<Handing> {
    // The career's own skill, then the ten general ones in their order, each with its points.
    let is_list = |&a: &i32| ram.u8(a) <= 3 && (0..10).all(|i| ram.u8(a + 2 + i * 2) == i + 4);
    let a = (STACK..0xff80).step_by(2).find(is_list)?;
    let frame = a + 0x68;
    let of = ram.u16(frame - 6);
    let place = ram.u8(ACTOR);
    if (of != 4 && of != 8) || place >= TEAM_PLACES || ram.u16(frame - 8) != of / 2 {
        return None;
    }
    let order: Vec<usize> = std::iter::once(ram.u8(a) as usize).chain(4..14).collect();
    let mut given = BTreeMap::new();
    let mut left = of;
    for pick in (0..of).map(|i| ram.u8(frame - 0x52 + i)).take_while(|&pick| pick <= 10) {
        left -= 1;
        *given.entry(order[pick as usize]).or_insert(0) += 1;
    }
    Some(Handing {
        place,
        left,
        of,
        at: order.get(ram.u8(HIGHLIGHT) as usize).copied(),
        points: order.iter().enumerate().map(|(i, &s)| (s, ram.u8(a + 1 + i as i32 * 2))).collect(),
        given,
    })
}

// Ships.

pub struct Gun {
    pub name: String,
    /// How many still work, and of how many.
    pub works: i32,
    pub of: i32,
    pub range: i32,
    pub harm: i32,
    /// Steps of five in a hundred it is easier (or harder) to hit with.
    easier: i32,
    /// Ready to fire this round.
    pub ready: i32,
}

pub struct Ship {
    pub name: String,
    /// Now and whole.
    pub hull: [i32; 2],
    pub controls: [i32; 2],
    pub engines: [i32; 2],
    pub guns: Vec<Gun>,
    /// How many steps of five in a hundred its size makes it easier to hit.
    size: i32,
}

pub struct ShipFight {
    pub own: Ship,
    pub foe: Ship,
    pub range: i32,
    /// The chance in per cent that a plain shot of each of the foe's guns hits.
    pub theirs: Vec<i32>,
    /// The same of the team's guns, for each member of the crew.
    pub crew: Vec<Vec<i32>>,
}

/// What aiming at a part costs, in steps of five in a hundred.
const AIM_COSTS: i32 = 0x196b6;
pub const PARTS: [&str; 4] = ["hull", "controls", "weapons", "engines"];
pub fn aim_cost(rom: &[u8]) -> [i32; 4] {
    std::array::from_fn(|i| rom.u8(AIM_COSTS + i as i32))
}

const OWN_SHIP: i32 = 0x98f6;
const FOE_SORT: i32 = 0x9924;
const FOE_GUNNERS: i32 = 0x9925;

fn ship_at(ram: &[u8], rom: &[u8], at: i32, range: i32) -> Ship {
    let gun = |i: i32| {
        let g = at + 12 + i * 5;
        let id = ram.u8(g);
        if id > 8 {
            return None;
        }
        let arm = SHIP_ARMS + id * 5;
        let (works, reach) = (ram.u8(g + 2), rom.u8(arm));
        // A gun that has to be loaded fires no more than the shots left in it.
        let loaded = if rom.u8(arm + 1) != 0 { ram.u8(g + 3) } else { works };
        Some(Gun {
            name: item_name(rom, &[rom.u8(arm + 4)]),
            works,
            of: ram.u8(g + 1),
            range: reach,
            harm: rom.u8(arm + 2),
            easier: sign(rom.u8(arm + 3)),
            ready: if reach >= range { works.min(loaded) } else { 0 },
        })
    };
    let part = |o: i32| [ram.u16(at + 0x24 + o), ram.u16(at + o)];
    Ship {
        name: item_name(rom, &[ram.u8(at + 0x22)]),
        hull: part(0),
        controls: part(2),
        engines: part(6),
        guns: (0..4).filter_map(gun).collect(),
        size: ram.u8(at + 8),
    }
}

/// Where the other ship's record lies on the stack: it begins as the cartridge's own record of its sort.
fn foe_ship(ram: &[u8], rom: &[u8]) -> Option<i32> {
    let sort = ram.u8(FOE_SORT);
    let like = SHIPS + sort * 34;
    // The figures of a whole ship and the sort of each gun never change in a fight.
    let same = |&a: &i32| (0xc8..=0xe0).contains(&ram.u8(a + 0x22)) && (0..12).chain((12..32).step_by(5)).all(|i| ram.u8(a + i) == rom.u8(like + i));
    (STACK..0xffc0).step_by(2).find(same).filter(|_| sort <= 4)
}

/// The chance the game shows and uses for a d20 that must reach `needs`. Under 0 the game takes the number for a huge
/// one, so a shot that ought to be certain hits on a 20 alone.
fn percent(needs: i32) -> i32 {
    if (0..=19).contains(&needs) { ((21 - needs) * 5).min(95) } else { 5 }
}

/// `crew`: the places of the members who can shoot.
pub fn ship_fight(ram: &[u8], rom: &[u8], crew: &[i32]) -> Option<ShipFight> {
    if ram.u8(SCREEN) != screen::SHIPS {
        return None;
    }
    let at = foe_ship(ram, rom)?;
    let frame = at + 0xba;
    let range = ram.u8(frame - 0xd2);
    if range > 5 {
        return None;
    }
    let (own, foe) = (ship_at(ram, rom, OWN_SHIP, range), ship_at(ram, rom, at, range));
    // What the better pilot has gained this round, in steps of five in a hundred.
    let edge = ram.u8(frame - 0xd3);
    let gain = if edge <= 3 { edge } else { 0 };
    let theirs = foe.guns.iter().map(|g| percent(ram.u8(FOE_GUNNERS) + gain - (4 - range) - own.size - g.easier)).collect();
    let member = |&place: &i32| {
        let attack = ram.u8(record_of(ram, place) + 34);
        own.guns.iter().map(|g| percent(60 - attack - gain - (4 - range) - foe.size - g.easier)).collect()
    };
    Some(ShipFight { theirs, crew: crew.iter().map(member).collect(), range, own, foe })
}
