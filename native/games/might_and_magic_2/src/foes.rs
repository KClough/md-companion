// SPDX-License-Identifier: GPL-3.0-only
//! Might and Magic II: the foe and item tables read from the player's own ROM at run time, the foes of the current
//! fight read from work RAM, the foe card at three reveal levels, the bestiary, and the item compare. The names and
//! figures of foes and items are read from the ROM, not stored here.
//!
//! Measured on US/Europe revision 01, by button input only:
//! - Foe table: ROM $2A03A, 256 records of 26 bytes, in the public foe list's index order. A name of 14 characters
//!   with the high bit set, then 12 packed bytes (see `foe_at`). The game unpacks the record of the kind it is
//!   looking at to work RAM $FFFEE0.
//! - Item table: ROM $2BB66, 256 records of 6 bytes (see `item_at`); item names are a text block.
//! - Text blocks: a 12-byte header (count, number, packed size, unpacked size) and LZSS data (flag byte, low bit
//!   first; a 1 is a literal; a 0 is two bytes: a 12-bit position in a 4096-byte ring that starts at $FEE, and a
//!   length less 3). Each string is a length byte and its letters. Number $3EE holds the 256 item names, $38A what a
//!   foe's touch does, $38B what a foe does instead of hitting, $393 the names of the statistics an item can raise.
//! - The fight in work RAM: the number of foes still standing is the byte $FFFE4A, their kinds one
//!   byte each from $FFFDC2, their hit points one word each from $FFFF8E (both lists close up when
//!   a foe falls). The byte $FFFE40 is 2 while the fight is fought, 0 at the "Encounter!" choice
//!   (the kinds are known then, the hit points not yet) and 0 again afterwards.

use crate::panels::{whole, MemberView};
use serde_json::{json, Map, Value};
use shared::Bytes;
use std::collections::BTreeMap;

pub const FOE_TABLE: i32 = 0x2a03a;
pub const FOE_BYTES: i32 = 26;
pub const FOE_NAME: i32 = 14;
pub const ITEM_TABLE: i32 = 0x2bb66;
pub const ITEM_BYTES: i32 = 6;
pub const COUNT: i32 = 256;
pub const BLOCK_ITEM_NAMES: i32 = 0x3ee;
pub const BLOCK_TOUCH: i32 = 0x38a;
pub const BLOCK_SPECIAL: i32 = 0x38b;
pub const BLOCK_STATS: i32 = 0x393;
pub const FOES_LEFT: i32 = 0xfe4a;
pub const FOE_KINDS: i32 = 0xfdc2;
pub const FOE_HP: i32 = 0xff8e;
pub const FIGHT_STATE: i32 = 0xfe40;
pub const FOUGHT: i32 = 2;
/// The most foes read from one fight: ten were seen at once, and the lists have room for no more than twelve.
pub const MOST_FOES: i32 = 10;

/// Unpacks one LZSS run, or None when the data does not give exactly `unpacked` bytes.
pub fn unpack(packed: &[u8], unpacked: usize) -> Option<Vec<u8>> {
    let mut ring = [0u8; 4096];
    let mut r = 0xfee;
    let mut out = Vec::with_capacity(unpacked);
    let mut from = packed.iter().map(|&b| b as usize);
    let mut flags = 0;
    while out.len() < unpacked {
        flags >>= 1;
        if flags & 0x100 == 0 {
            flags = from.next()? | 0xff00;
        }
        let first = from.next()?;
        let literal = flags & 1 != 0;
        // The position in the ring, and how many bytes to copy from there.
        let (at, count) = if literal { (0, 1) } else { from.next().map(|b| (first | (b & 0xf0) << 4, (b & 15) + 3))? };
        for k in 0..count.min(unpacked - out.len()) {
            let c = if literal { first as u8 } else { ring[(at + k) & 0xfff] };
            out.push(c);
            ring[r] = c;
            r = (r + 1) & 0xfff;
        }
    }
    Some(out)
}

/// Converts one character of the game's text. The quote marks have their old Macintosh codes.
fn letter(c: u8) -> Option<char> {
    match c {
        0xd4 | 0xd5 => Some('\''),
        0xd2 | 0xd3 => Some('"'),
        32..=126 => Some(c as char),
        _ => None,
    }
}

/// The strings of the text block with this number and count, found by its header, or None.
pub fn text_block(rom: &[u8], id: i32, count: i32) -> Option<Vec<String>> {
    let head: [u8; 4] = std::array::from_fn(|i| ((count << 16 | id) >> (24 - 8 * i)) as u8);
    let read = |at: usize| {
        let long = |at: usize| rom.u32(at as i32) as usize;
        let (packed, unpacked) = (long(at + 4), long(at + 8));
        if packed < 1 || unpacked < count as usize || unpacked > 0x10000 {
            return None;
        }
        let data = unpack(rom.get(at + 12..at + 12 + packed)?, unpacked)?;
        let mut rest = &data[..];
        let mut out = vec![];
        while let Some((&length, after)) = rest.split_first().filter(|_| out.len() < count as usize) {
            let (text, next) = after.split_at(after.len().min(length as usize));
            out.push(text.iter().filter_map(|&c| letter(c)).collect::<String>().trim().to_string());
            rest = next;
        }
        (out.len() == count as usize).then_some(out)
    };
    let heads = rom.chunks_exact(2).enumerate().map(|(i, _)| i * 2);
    heads.filter(|&at| rom[at..].starts_with(&head)).find_map(read)
}

#[derive(Clone, Debug)]
pub struct Foe {
    pub index: i32,
    pub name: String,
    pub hp: i32,
    pub ac: i32,
    pub speed: i32,
    /// Experience for beating one, or 0 for the one size code whose value is not known (`SIZES`).
    pub xp: i32,
    pub attacks: i32,
    /// Each attack does 1 to this much.
    pub damage: i32,
    /// What it resists: Fire, Electricity, Cold, Acid, Sleep, and "Mind spells" (fear, silence, holding, killing at
    /// once).
    pub resists: Vec<&'static str>,
    /// Its resistance to magic, 0 to 100: a spell works when the caster's level and a roll of 1 to 90 reach it.
    pub magic: i32,
    /// Bare hands do nothing to it.
    pub bare_safe: bool,
    /// What its touch does (the game's own words from the ROM), or "".
    pub touch: String,
    /// What it may do instead of hitting (the game's own words), with the chance in a hundred; "" and 0 when nothing.
    pub special: String,
    pub special_chance: i32,
    pub undead: bool,
    /// Attacks from a distance.
    pub missile: bool,
    /// Closes in on the party.
    pub advances: bool,
    pub regenerates: bool,
    /// Calls more of its kind.
    pub friends: bool,
    /// 0 none, 1 a little gold, 2 a lot, 3 a hoard.
    pub gold: i32,
    pub gems: bool,
    /// The level of item it may leave, 0 to 3.
    pub item_level: i32,
}

/// Magic resistance by the top three bits of the last byte (ROM $BFADB).
pub static MAGIC: &[i32] = &[0, 10, 20, 35, 50, 75, 90, 100];
fn scaled(b: i32) -> i32 {
    ((b & 31) + 1) * if b & 0x20 != 0 { 10 } else { 1 }
}
/// Multipliers of the packed experience and price bytes: the top three bits pick one, the low five are the number.
/// The value for 3 is not known (0 here).
pub static SIZES: &[i32] = &[1, 10, 100, 0, 1000, 10000, 100000, 1000000];

/// One record of the foe table. The 12 packed bytes after the name; the six numbers were checked
/// against the public foe list for 55 kinds (none differ), the flags for about 20, and hit points
/// and experience against the game's own unpacked copy for one:
/// 0 hit points (six bits + 1, times 10 to the power of the top two); 1 experience (five bits + 1,
/// times the size in the top three); 2 treasure (bits 0-1 item level, bit 2 gems, bits 3-4 gold);
/// 3 what it does instead of hitting (five bits) and how often in sevenths (top three); 4 touch
/// (five bits), bit 6 missile, bit 7 undead; 5 bit 7 calls friends; 6 attacks less one (low four);
/// 8 armour class, 9 damage, 10 speed (five bits + 1, times ten when bit 5 is set), whose top two
/// bits are: 8 advances and regenerates, 9 fire and electricity, 10 cold and acid; 11 bit 0 fear,
/// silence, holding and killing, bit 1 sleep, bit 2 bare hands, top three bits the magic resistance.
/// The resistances are as the game's spell code ($1E422, $1C46E) asks for them.
pub fn foe_at(rom: &[u8], index: i32, touch: &[String], special: &[String]) -> Option<Foe> {
    let at = FOE_TABLE + index * FOE_BYTES;
    let record = rom.get(at as usize..(at + FOE_BYTES) as usize)?;
    let (name, _) = record.split_at(FOE_NAME as usize);
    if name.iter().any(|&c| c < 0xa0) {
        return None;
    }
    let b = |n: i32| record.u8(FOE_NAME + n);
    let word = |words: &[String], n: i32| words.get(n as usize).cloned().unwrap_or_default();
    let resists = [(9, 0x40, "Fire"), (9, 0x80, "Electricity"), (10, 0x40, "Cold"), (10, 0x80, "Acid"), (11, 2, "Sleep"), (11, 1, "Mind spells")];
    let sevenths = b(3) >> 5;
    Some(Foe {
        index,
        name: name.iter().map(|&c| (c & 0x7f) as char).collect::<String>().trim().into(),
        hp: ((b(0) & 63) + 1) * 10i32.pow(b(0) as u32 >> 6),
        ac: scaled(b(8)),
        speed: scaled(b(10)),
        xp: ((b(1) & 31) + 1) * SIZES[b(1) as usize >> 5],
        attacks: (b(6) & 15) + 1,
        damage: scaled(b(9)),
        resists: resists.iter().filter(|(n, bit, _)| b(*n) & bit != 0).map(|r| r.2).collect(),
        magic: MAGIC[b(11) as usize >> 5],
        bare_safe: b(11) & 4 != 0,
        touch: if b(4) & 31 != 0 { word(touch, (b(4) & 31) - 1) } else { String::new() },
        special: if sevenths != 0 { word(special, b(3) & 31) } else { String::new() },
        special_chance: (sevenths as f64 * 100.0 / 7.0).round() as i32,
        undead: b(4) & 0x80 != 0,
        missile: b(4) & 0x40 != 0,
        advances: b(8) & 0x40 != 0,
        regenerates: b(8) & 0x80 != 0,
        friends: b(5) & 0x80 != 0,
        gold: b(2) >> 3 & 3,
        gems: b(2) & 4 != 0,
        item_level: b(2) & 3,
    })
}

/// The item table is grouped by kind: the first and last number of each run.
pub static KIND_RUNS: &[(i32, i32, &'static str)] = &[
    (1, 65, "weapon"),
    (66, 91, "two-handed weapon"),
    (92, 110, "missile weapon"),
    (115, 126, "shield"),
    (127, 154, "armour"),
    (155, 159, "helm"),
];
/// "weapon", "two-handed weapon", "missile weapon", "shield", "armour", "helm" or "other".
pub fn item_kind(index: i32) -> &'static str {
    KIND_RUNS.iter().find(|(from, to, _)| (*from..=*to).contains(&index)).map_or("other", |r| r.2)
}

/// The slot an item takes when worn, "" for none. Items with the same slot are compared with each other.
pub fn place_of(kind: &'static str) -> &'static str {
    match kind {
        "weapon" | "two-handed weapon" => "hand",
        "missile weapon" => "missile",
        "other" => "",
        worn => worn,
    }
}

pub fn is_armour(kind: &str) -> bool {
    matches!(kind, "shield" | "armour" | "helm")
}

#[derive(Clone, Debug)]
pub struct Item {
    pub index: i32,
    pub name: String,
    pub kind: &'static str,
    /// One bit per class that may NOT use it: bit 7 the first class (Knight) down to bit 0 the eighth (Barbarian).
    pub barred: i32,
    /// A weapon's most damage (1 to this), or a piece of armour's armour class; 0 for other things.
    pub power: i32,
    /// What wearing it adds, as "Luck +15", or "".
    pub bonus: String,
    /// The same as numbers: the statistic (0 Might to 14 Thievery, 15 armour class) and how much (0 for none).
    pub stat: i32,
    pub amount: i32,
    /// False for what is only carried.
    pub wearable: bool,
    /// What using it does: 0 nothing; bit 7 casts spell number (byte & 127) - 1 of the 96; else a figure raised.
    pub r#use: i32,
    /// Its price in gold, or 0 when not decoded.
    pub value: i64,
}

/// One record of the item table: 0 the classes barred, 1 what wearing it raises (top four bits,
/// a statistic's number) and by how much (low four), $F0 for a thing never worn, 2 what using it does, 3 the
/// price (five bits times the size in the top three), 4 damage or armour class, 5 always 0.
pub fn item_at(rom: &[u8], index: i32, names: &[String], stats: &[String]) -> Option<Item> {
    let at = ITEM_TABLE + index * ITEM_BYTES;
    let b = rom.get(at as usize..(at + ITEM_BYTES) as usize)?;
    let (stat, amount) = (b.u8(1) >> 4, b.u8(1) & 15);
    let bonus = || format!("{} +{amount}", stats.get(stat as usize).map_or("?", |s| s));
    Some(Item {
        index,
        name: names.get(index as usize).cloned().unwrap_or_else(|| format!("Item {index}")),
        kind: item_kind(index),
        barred: b.u8(0),
        power: b.u8(4),
        bonus: if amount != 0 { bonus() } else { String::new() },
        stat,
        amount,
        wearable: b[1] != 0xf0,
        r#use: b.u8(2),
        value: (b.u8(3) & 31) as i64 * SIZES[b.u8(3) as usize >> 5] as i64,
    })
}

pub struct Tables {
    pub foes: Vec<Foe>,
    pub items: Vec<Item>,
}

impl Tables {
    pub fn item(&self, index: i32) -> Option<&Item> {
        self.items.get(index as usize)
    }
}

/// Both tables from a ROM, or None when it is not one they can be read from (another game, another revision).
pub fn read_tables(rom: &[u8]) -> Option<Tables> {
    let names = text_block(rom, BLOCK_ITEM_NAMES, COUNT)?;
    let words = |id, count| text_block(rom, id, count).unwrap_or_default();
    let (touch, special, stats) = (words(BLOCK_TOUCH, 30), words(BLOCK_SPECIAL, 32), words(BLOCK_STATS, 16));
    let foes = (0..COUNT).map(|i| foe_at(rom, i, &touch, &special)).collect::<Option<_>>()?;
    let items = (0..COUNT).map(|i| item_at(rom, i, &names, &stats)).collect::<Option<_>>()?;
    // The item table has no name to check it by, but its sixth byte is always 0.
    (0..COUNT).all(|i| rom.u8(ITEM_TABLE + i * ITEM_BYTES + 5) == 0).then_some(Tables { foes, items })
}

pub struct Battle {
    /// "none"; "meeting" at the Encounter choice (kinds known, hit points not yet); "fight".
    pub state: &'static str,
    /// The foes still standing, in the game's order: kind, and hit points once the fight is joined.
    pub foes: Vec<(i32, Option<i32>)>,
}

pub fn battle_of(ram: &[u8]) -> Battle {
    let fought = ram.u8(FIGHT_STATE) == FOUGHT;
    let foe = |i: i32| (ram.u8(FOE_KINDS + i), fought.then(|| ram.u16(FOE_HP + i * 2)));
    let foes: Vec<_> = (0..ram.u8(FOES_LEFT).min(MOST_FOES)).map(foe).collect();
    // After a lost fight the count stays but the kinds are wiped, so this is not a fight.
    if foes.is_empty() || !fought && foes.iter().all(|f| f.0 == 0) {
        return Battle { state: "none", foes: vec![] };
    }
    Battle { state: if fought { "fight" } else { "meeting" }, foes }
}

pub fn in_battle(ram: &[u8]) -> bool {
    battle_of(ram).state != "none"
}

pub struct FoeLevels {
    pub value: &'static str,
    pub label: &'static str,
}
pub static FOE_LEVELS: &[FoeLevels] = &[
    FoeLevels { value: "off", label: "Off" },
    FoeLevels { value: "seen", label: "Seen" },
    FoeLevels { value: "full", label: "Full" },
];
/// The setting "Foe details": off (as the original game), what the party has met, or the whole table.
pub fn foe_level(text: Option<&str>) -> &'static str {
    match text {
        Some("seen") => "seen",
        Some("full") => "full",
        _ => "off",
    }
}

/// The companion's record of one kind of foe.
#[derive(Clone, Debug, Default)]
pub struct Met {
    /// Fights it was in.
    pub fights: i32,
    /// The most met at once.
    pub most: i32,
    /// The areas it was met in, by the game's own numbers.
    pub areas: Vec<i32>,
}

/// The foes met so far, fed with work-RAM snapshots and saved with the game.
#[derive(Default)]
pub struct Bestiary {
    pub met: BTreeMap<i32, Met>,
    pub changed: bool,
    /// The kinds already counted for the current fight, and how many foes it had at the last snapshot.
    now: Vec<i32>,
    left: usize,
    /// False until the first snapshot after the start or a jump.
    follows: bool,
}

impl Bestiary {
    pub fn load(&mut self, saved: &Value) {
        for (key, value) in saved.as_object().into_iter().flatten() {
            let kind = key.parse().ok().filter(|k| (0..COUNT).contains(k));
            let Some((kind, fights)) = kind.zip(whole(&value["fights"])) else { continue };
            let areas = value["areas"].as_array().into_iter().flatten().filter_map(whole).collect();
            self.met.insert(kind, Met { fights, most: whole(&value["most"]).unwrap_or(1), areas });
        }
    }

    pub fn save(&self) -> Map<String, Value> {
        let met = |m: &Met| json!({ "fights": m.fights, "most": m.most, "areas": m.areas });
        self.met.iter().map(|(kind, m)| (kind.to_string(), met(m))).collect()
    }

    /// Another moment was loaded.
    pub fn jumped(&mut self) {
        self.follows = false;
    }

    /// Reads one snapshot. A new fight, or a new wave (more foes than at the last snapshot), adds a fight to each
    /// kind in it.
    pub fn observe(&mut self, ram: &[u8], area: i32) {
        let foes = battle_of(ram).foes;
        if !std::mem::replace(&mut self.follows, true) {
            // A fight under way now was counted when it began.
            self.now = self.met.keys().copied().collect();
            self.left = foes.len();
        }
        if foes.is_empty() || foes.len() > self.left {
            self.now.clear();
        }
        self.left = foes.len();
        for &(kind, _) in &foes {
            let count = foes.iter().filter(|f| f.0 == kind).count() as i32;
            let m = self.met.entry(kind).or_default();
            if !self.now.contains(&kind) {
                self.now.push(kind);
                m.fights += 1;
                self.changed = true;
            }
            if count > m.most {
                m.most = count;
                self.changed = true;
            }
            if !m.areas.contains(&area) {
                m.areas.push(area);
                self.changed = true;
            }
        }
    }

    /// True when the party has met this kind in an earlier fight.
    pub fn known_before(&self, kind: i32) -> bool {
        self.met.get(&kind).is_some_and(|m| m.fights > 1 || !self.now.contains(&kind))
    }
}

/// The lines of a foe's card: what it is and what it can do, in our own words around the ROM's figures.
pub fn foe_lines(f: &Foe) -> Vec<String> {
    /// The texts whose condition is true.
    fn those(words: &[(bool, &str)]) -> Vec<String> {
        words.iter().filter(|w| w.0).map(|w| w.1.to_string()).collect()
    }
    let mut lines = vec![
        format!("Hit points {}, armour class {}, speed {}.", f.hp, f.ac, f.speed),
        format!("{} attack{} of 1 to {}.", f.attacks, if f.attacks > 1 { "s" } else { "" }, f.damage),
    ];
    let does = those(&[
        (!f.touch.is_empty(), &format!("touch: {}", f.touch)),
        (!f.special.is_empty(), &format!("{}% of turns: {}", f.special_chance, f.special)),
    ]);
    if !does.is_empty() {
        lines.push(format!("Can do: {}.", does.join("; ")));
    }
    let ways = those(&[
        (f.undead, "undead"),
        (f.missile, "attacks from a distance"),
        (f.advances, "closes in"),
        (f.regenerates, "heals itself"),
        (f.friends, "calls friends"),
    ]);
    if !ways.is_empty() {
        lines.push(format!("Ways: {}.", ways.join(", ")));
    }
    let mut resists: Vec<_> = f.resists.iter().map(|r| r.to_string()).collect();
    resists.extend((f.magic != 0).then(|| format!("magic ({} of 100)", f.magic)));
    if !resists.is_empty() {
        lines.push(format!("Resists: {}.", resists.join(", ")));
    }
    let leaves = those(&[
        (f.gold != 0, ["", "a little gold", "a lot of gold", "a hoard of gold"][f.gold as usize]),
        (f.gems, "gems"),
        (f.item_level != 0, &format!("an item (level {})", f.item_level)),
    ]);
    let worth = if f.xp != 0 { f.xp.to_string() } else { "?".into() };
    let leaves = if leaves.is_empty() { String::new() } else { format!("; may leave {}", leaves.join(", ")) };
    lines.push(format!("Worth {worth} experience{leaves}."));
    lines
}

/// One member's blow, shot or spell against a foe: "2 blows, 5-10 each" and "69%".
#[derive(Clone, Debug, PartialEq)]
pub struct Odds {
    pub name: String,
    pub what: String,
    pub chance: String,
    /// 1 works well, -1 the foe resists it, 0 neither.
    pub tone: i32,
}
say::fields!(Odds { name, what, chance, tone });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct FoeCard {
    pub kind: i32,
    pub name: String,
    /// How many stand in this fight (0 in the bestiary).
    pub count: i32,
    /// Each one's hit points now; only on Full, and only once the fight has started.
    pub hp: Vec<i32>,
    /// The foe's details, as far as the chosen level shows them.
    pub lines: Vec<String>,
    /// What each member's blows and shots (gear.rs) and spells (spells.rs) do to it now; None when its details are
    /// hidden.
    pub odds: Option<Vec<Odds>>,
}
say::fields!(FoeCard { kind, name, count, hp, lines, odds });

#[derive(Clone, Debug, PartialEq)]
pub struct BattleView {
    /// False when the setting is off or the tables could not be read; `why` says so.
    pub on: bool,
    pub why: &'static str,
    /// As `Battle::state`.
    pub state: &'static str,
    pub cards: Vec<FoeCard>,
}
say::fields!(BattleView { on, why, state, cards });

/// The Battle tab. Off: nothing, as the original game. Seen: each kind's name and number (the game shows those
/// itself) and, for a kind the party has fought before, what it can do. Full: that for every kind, and each foe's hit
/// points now (which this version of the game never shows). `more` gives the lines on the party's spells and the odds
/// for a foe whose details are shown.
pub fn battle_view(
    ram: Option<&[u8]>,
    tables: Option<&Tables>,
    bestiary: &Bestiary,
    level: &str,
    more: impl Fn(&Foe) -> (Vec<String>, Vec<Odds>),
) -> BattleView {
    let off = |why| BattleView { on: false, why, state: "none", cards: vec![] };
    if level == "off" {
        return off("Foe details are off, as in the original game (the Foe details setting).");
    }
    let Some(tables) = tables else { return off("The foe table could not be read from this ROM.") };
    let battle = ram.map_or(Battle { state: "none", foes: vec![] }, battle_of);
    let mut cards: Vec<FoeCard> = vec![];
    for (kind, hp) in battle.foes {
        let at = cards.iter().position(|c| c.kind == kind).unwrap_or_else(|| {
            let foe = &tables.foes[kind as usize];
            let mut card = FoeCard { kind, name: foe.name.clone(), ..Default::default() };
            if level == "full" || bestiary.known_before(kind) {
                let (suit, odds) = more(foe);
                card.lines = [foe_lines(foe), suit].concat();
                card.odds = Some(odds);
            } else {
                card.lines = vec!["First meeting: nothing is known of it yet.".into()];
            }
            cards.push(card);
            cards.len() - 1
        });
        cards[at].count += 1;
        cards[at].hp.extend(hp.filter(|_| level == "full"));
    }
    BattleView { on: true, why: if battle.state == "none" { "No fight." } else { "" }, state: battle.state, cards }
}

#[derive(Clone, Debug, PartialEq)]
pub struct MetCard {
    pub kind: i32,
    pub name: String,
    pub count: i32,
    pub hp: Vec<i32>,
    pub lines: Vec<String>,
    pub fights: i32,
    pub most: i32,
    pub areas: Vec<i32>,
}
say::fields!(MetCard { kind, name, count, hp, lines, fights, most, areas });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct BestiaryView {
    pub on: bool,
    pub why: &'static str,
    pub cards: Vec<MetCard>,
    /// How many kinds the party has met, and how many there are.
    pub met_count: usize,
    pub total: usize,
}
say::fields!(BestiaryView { on, why, cards, met_count, total });

/// The bestiary: on Seen the kinds met, each with its card; on Full every kind in the table.
pub fn bestiary_view(tables: Option<&Tables>, bestiary: &Bestiary, level: &str) -> BestiaryView {
    let off = |why| BestiaryView { why, ..Default::default() };
    if level == "off" {
        return off("Foe details are off, as in the original game.");
    }
    let Some(tables) = tables else { return off("The foe table could not be read from this ROM.") };
    let card = |foe: &Foe| {
        let met = bestiary.met.get(&foe.index);
        let Met { fights, most, areas } = met.or((level == "full").then_some(&Met::default()))?.clone();
        Some(MetCard { kind: foe.index, name: foe.name.clone(), count: 0, hp: vec![], lines: foe_lines(foe), fights, most, areas })
    };
    let cards: Vec<_> = tables.foes.iter().filter_map(card).collect();
    let why = if cards.is_empty() { "No foe met yet." } else { "" };
    BestiaryView { on: true, why, cards, met_count: bestiary.met.len(), total: tables.foes.len() }
}

/// How an item compares for a member.
#[derive(Clone, Debug, PartialEq)]
pub struct Compared {
    pub name: String,
    /// False when the member's class may not use the item.
    pub can: bool,
    /// Above 0: better than what is worn in that slot; below 0: worse; 0: the same or not comparable.
    pub change: i32,
    pub text: String,
}
say::fields!(Compared { name, can, change, text });

/// Whether an item is better for a member than what they wear in the same slot (hand, missile weapon, shield, armour,
/// helm), by the ROM's damage or armour class.
pub fn compare_item(tables: &Tables, index: i32, m: &MemberView) -> Compared {
    let said = |can, change, text: String| Compared { name: m.name.clone(), can, change, text };
    let Some(item) = tables.item(index).filter(|_| index != 0) else { return said(false, 0, String::new()) };
    if (0..8).contains(&m.job_number) && item.barred & 0x80 >> m.job_number != 0 {
        return said(false, 0, "cannot use it".into());
    }
    if item.kind == "other" {
        let bonus = if item.bonus.is_empty() { String::new() } else { format!(" ({})", item.bonus) };
        return said(true, 0, format!("can use it{bonus}"));
    }
    if m.worn.contains(&index) {
        return said(true, 0, "wears it".into());
    }
    let what = if is_armour(item.kind) { "armour class" } else { "damage" };
    let worn = m.worn.iter().filter_map(|&w| tables.item(w)).filter(|w| place_of(w.kind) == place_of(item.kind));
    // On a tie the first one is kept.
    let Some(best) = worn.reduce(|a, b| if b.power > a.power { b } else { a }) else {
        return said(true, item.power, format!("+{} {what}: nothing worn there", item.power));
    };
    let change = item.power - best.power;
    let text = match change {
        1.. => format!("better: +{change} {what} against the {}", best.name),
        0 => format!("the same {what} as the {}", best.name),
        _ => format!("worse: {change} {what} against the {}", best.name),
    };
    said(true, change, text)
}

#[derive(Clone, Debug, PartialEq)]
pub struct NamedItem {
    pub index: i32,
    pub name: String,
}
say::fields!(NamedItem { index, name });

#[derive(Clone, Debug, PartialEq)]
pub struct GearMember {
    pub name: String,
    pub worn: Vec<NamedItem>,
    pub pack: Vec<NamedItem>,
}
say::fields!(GearMember { name, worn, pack });

#[derive(Clone, Debug, PartialEq)]
pub struct Picked {
    pub index: i32,
    pub name: String,
    pub kind: &'static str,
    pub summary: String,
    pub lines: Vec<Compared>,
}
say::fields!(Picked { index, name, kind, summary, lines });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct GearView {
    pub on: bool,
    pub why: &'static str,
    pub members: Vec<GearMember>,
    /// The picked item and how it compares for each member, or None when none is picked.
    pub picked: Option<Picked>,
}
say::fields!(GearView { on, why, members, picked });

/// An item and how it compares for each member of the party.
pub fn pick(tables: &Tables, party: &[MemberView], index: i32) -> Option<Picked> {
    let item = tables.item(index).filter(|_| index > 0)?;
    let what = match item.kind {
        "other" => "Not a weapon or armour".into(),
        kind if is_armour(kind) => format!("A {kind}, armour class {}", item.power),
        kind => format!("A {kind}, damage 1 to {}", item.power),
    };
    let bonus = if item.bonus.is_empty() { String::new() } else { format!(", {}", item.bonus) };
    let price = if item.value != 0 { format!(", price {}", item.value) } else { String::new() };
    Some(Picked {
        index,
        name: item.name.clone(),
        kind: item.kind,
        summary: format!("{what}{bonus}{price}."),
        lines: party.iter().map(|m| compare_item(tables, index, m)).collect(),
    })
}

/// The party's equipment and the compare for a picked item.
pub fn gear_view(tables: Option<&Tables>, party: &[MemberView], on: bool, picked: i32) -> GearView {
    let off = |why| GearView { why, ..Default::default() };
    if !on {
        return off("Item compare is off, as in the original game (the Item compare setting).");
    }
    let Some(tables) = tables else { return off("The item table could not be read from this ROM.") };
    let named = |list: &[i32]| list.iter().map(|&index| NamedItem { index, name: tables.items[index as usize].name.clone() }).collect();
    let member = |m: &MemberView| GearMember { name: m.name.clone(), worn: named(&m.worn), pack: named(&m.pack) };
    GearView { on: true, why: "", members: party.iter().map(member).collect(), picked: pick(tables, party, picked) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_fight_gone_back_to_is_counted_once() {
        let fight = |foes: u8| {
            let mut ram = vec![0; 0x10000];
            (ram[FIGHT_STATE as usize], ram[FOES_LEFT as usize]) = (FOUGHT as u8, foes);
            ram[FOE_KINDS as usize..][..3].fill(7);
            ram
        };
        let mut b = Bestiary::default();
        let see = |b: &mut Bestiary, foes| {
            b.observe(&fight(foes), 0);
            (b.met.get(&7).map_or(0, |m| m.fights), b.known_before(7))
        };
        assert_eq!(see(&mut b, 0), (0, false));
        assert_eq!((see(&mut b, 3), see(&mut b, 2)), ((1, false), (1, false)));
        b.jumped();
        assert_eq!(see(&mut b, 3), (1, false));
        // The program was closed in the fight.
        let saved = Value::Object(b.save());
        let mut again = Bestiary::default();
        again.load(&saved);
        assert_eq!(see(&mut again, 3), (1, false));
        // The next fight.
        assert_eq!((see(&mut again, 0), see(&mut again, 1)), ((1, true), (2, true)));
    }
}
