// SPDX-License-Identifier: GPL-3.0-only
//! What a member's figures would be with another thing worn, and the thing a shop's list points at.

use super::ram::{self, record};
use super::rom::{self, capital, item_at, letter, small, Item};
use super::sheets::member_name;
use crate::pages::tables::{find, EFFECTS, KINDS, STATS};
use mdpages::beside::{Helper, Note, Rect};
use mdpages::{say, Bytes};

#[derive(Clone, Debug, PartialEq)]
pub struct Change {
    pub stat: &'static str,
    pub now: i32,
    pub after: i32,
    pub difference: i32,
}
say::fields!(Change { stat, now, after, difference });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Compared {
    pub name: String,
    pub can_use: bool,
    pub equipped: bool,
    pub slot: &'static str,
    /// What is taken off for it.
    pub replaces: Vec<String>,
    pub changes: Vec<Change>,
    /// Nobody gains more by it.
    pub best: bool,
}
say::fields!(Compared { name, can_use, equipped, slot, replaces, changes, best });

/// A name in the game's own capitals; empty for one that is no name.
fn plain_name(rom: &[u8], id: i32) -> String {
    let name = rom[rom::ITEM_NAMES..].split(|&b| b == 0xfe).nth(id as usize - 1).filter(|n| n.len() <= 10).unwrap_or(&[]);
    name.iter().map(|&b| letter(b)).collect::<String>().trim().to_string()
}

/// Strength, mental, agility, dexterity, attack, defence and magic defence with these things worn.
pub fn figures(rom: &[u8], ram: &[u8], member: i32, worn: &[u8]) -> [i32; 7] {
    let base = record(member);
    let mut out = [0x18, 0x1b, 0x1e, 0x21, 0x18, 0x1e, 0x1b].map(|at| ram.u8(base + at));
    for &id in worn.iter().filter(|&&id| id > 0) {
        let bonus = item_at(rom, id.into()).bonuses;
        for i in 0..4 {
            out[i] = (out[i] + bonus[i]) & 255;
        }
        for (to, from, own) in [(4, 0, 4), (5, 2, 5), (6, 1, 6)] {
            out[to] += bonus[from] + bonus[own];
        }
    }
    out
}

/// What wearing a thing changes for a member. `next` is what is worn then, when the player has chosen the hand;
/// with no thing at all, 0, it is what is left after one is taken off.
pub fn compare(rom: &[u8], ram: &[u8], member: i32, id: i32, next: Option<[u8; 4]>) -> Compared {
    let base = record(member);
    let worn: [u8; 4] = std::array::from_fn(|i| ram.u8(base + ram::WORN + i) as u8);
    let item = (id > 0).then(|| item_at(rom, id));
    let mut row = Compared {
        name: member_name(ram, member),
        can_use: item.as_ref().is_none_or(|i| i.wearers >> member & 1 != 0),
        equipped: id > 0 && worn.contains(&(id as u8)),
        ..Compared::default()
    };
    if !row.can_use {
        return row;
    }
    let kind = item.as_ref().map_or(0, |i| i.kind);
    let place = match kind {
        7 => 3,
        6 => 2,
        5 => 1,
        _ => 0,
    };
    let two = |id: u8| id > 0 && item_at(rom, id.into()).two_hands();
    let after = next.unwrap_or_else(|| {
        let mut after = worn;
        after[place] = id as u8;
        if matches!(kind, 3 | 4) {
            after[1] = 0;
        } else if kind == 5 && two(worn[0]) {
            after[0] = 0;
        }
        after
    });
    let moved: Vec<usize> = (0..4).filter(|&i| after[i] != worn[i]).collect();
    let put = if id > 0 { moved.iter().copied().find(|&i| i32::from(after[i]) == id).unwrap_or(place) } else { moved.first().copied().unwrap_or(0) };
    row.slot = if put < 2 && matches!(kind, 3 | 4) { "Both hands" } else { ["Right", "Left", "Head", "Body"][put] };
    let taken = std::iter::once(put).chain(moved.into_iter().filter(|&i| i != put)).filter(|&i| worn[i] > 0);
    row.replaces = taken.map(|i| plain_name(rom, worn[i].into())).collect();
    if row.replaces.is_empty() {
        row.replaces.push("Empty".into());
    }
    let (before, then) = (figures(rom, ram, member, &worn), figures(rom, ram, member, &after));
    for i in (0..7).filter(|&i| before[i] != then[i]) {
        row.changes.push(Change { stat: STATS[i], now: before[i], after: then[i], difference: then[i] - before[i] });
    }
    row
}

/// Marks who gains most in attack and defence.
pub fn mark_best(members: &mut [Compared]) {
    let gain = |m: &Compared| m.changes.iter().filter(|c| matches!(c.stat, "ATK" | "DEF" | "MDF")).map(|c| c.difference).sum::<i32>();
    let best = members.iter().map(gain).max().unwrap_or(0);
    for m in members {
        m.best = best > 0 && gain(m) == best;
    }
}

/// What gear does beside its figures.
pub fn traits(item: &Item) -> String {
    let mut parts: Vec<String> = Vec::new();
    parts.extend(item.hits_all().then(|| "Hits all enemies".into()));
    if item.kind <= 4 && item.element > 1 && !rom::element(item.element).is_empty() {
        parts.push(format!("{} element", capital(rom::element(item.element))));
    }
    parts.extend(item.two_hands().then(|| "Takes both hands".into()));
    if item.works.effect != 0 {
        parts.push(format!("Used in battle: {}", small(&item.works.words(false))));
    }
    parts.join(". ")
}

/// The thing a shop's list points at.
#[derive(Clone, Debug, PartialEq)]
pub struct Shop {
    pub id: i32,
    pub name: String,
    pub kind: &'static str,
    pub price: i32,
    pub meseta: u32,
    pub affordable: bool,
    /// How many are in the bag, and how many are worn.
    pub carried: usize,
    pub worn: usize,
    pub selling: bool,
    pub effect: &'static str,
    pub traits: Option<String>,
    pub members: Vec<Compared>,
    /// For the small box beside the list, while the player buys something that one of them can equip.
    pub helper: Option<Helper>,
}
say::fields!(Shop { id, name, kind, price, meseta, affordable, carried, worn, selling, effect, traits, members });

/// The cursor of a shop's list: whether the player is selling, and the row. None while no list is open.
fn cursor(ram: &[u8]) -> Option<(bool, usize)> {
    let open = ram::mode(ram) == ram::MODE_MAP && ram::routine(ram) == ram::SHOP;
    if !open || ram.u32(0xec94) != 0x69448 || ram.u8(0xec9b) & 1 == 0 {
        return None;
    }
    let (window, row) = (ram.u16(0xec90), ram.u8(0xeca0));
    let found = match ram.u8(0xec9f) {
        0 => window >= 7 && row < 13 - window && row < ram.u16(0xe3f4),
        1 => {
            let (page, last) = (ram.u16(0xe3e2), ram.u16(0xe3e6));
            let rows = if page == last { ram.u16(0xe3e4) + 1 } else { 8 };
            page <= last && last < 5 && rows <= 8 && row < rows && window == 21 + 8 * page - rows
        }
        _ => false,
    };
    found.then_some((ram.u8(0xec9f) == 1, row as usize))
}

/// The purse, who can equip it, and the talk.
const WINDOWS: [Rect; 3] = [Rect::new(16, 16, 104, 24), Rect::new(32, 56, 72, 96), Rect::new(24, 160, 272, 48)];

fn helper(rom: &[u8], ram: &[u8], row: i32, members: &[Compared]) -> Option<Helper> {
    let note = |c: &Change| Note { text: format!("{} {}", c.stat, c.difference.abs()), dir: c.difference.signum(), arrow: true };
    let word = |text: &str| vec![Note { text: text.into(), dir: 0, arrow: false }];
    let line = |m: &Compared| {
        let notes = if m.changes.is_empty() { word(if m.equipped { "worn" } else { "same" }) } else { m.changes.iter().map(note).collect() };
        (m.name.clone(), notes)
    };
    let lines: Vec<_> = members.iter().filter(|m| m.can_use).map(line).collect();
    // A window in the game's table: its size inside the frame, then its corner, in tiles.
    let [width, height, x, y] = std::array::from_fn(|n| rom.u8(0x69448 + 8 * ram.u16(0xec90) as usize + n));
    let list = Rect::new(8 * x, 8 * y, 8 * (width + 2), 8 * (height + 2));
    let clear = std::iter::once(list).chain(WINDOWS).collect();
    (!lines.is_empty()).then(|| Helper { row: Rect::new(8 * (x + 1), 8 * (y + 1 + 2 * row), 8 * width, 8), clear, lines })
}

pub fn shop(rom: &[u8], ram: &[u8]) -> Option<Shop> {
    let (selling, row) = cursor(ram)?;
    if rom.u16(0x18c) != 0x3030 || !rom::tables_fit(rom) {
        return None;
    }
    let (list, length) = (ram.address(0xe3f0), ram.u16(0xe3f4) as usize);
    if !selling && (list < 0x681a4 || list + length > 0x682a2 || length > 6 || rom.u8(list + length) != 255) {
        return None;
    }
    let id = if selling { ram.u8(ram::BAG + 8 * ram.u8(0xe3e3) as usize + row) } else { rom.u8(list + row) };
    if !(1..=rom::ITEM_COUNT).contains(&id) {
        return None;
    }
    let item = item_at(rom, id);
    let price = if selling { item.price / 2 } else { item.price };
    let name = plain_name(rom, id);
    if name.is_empty() || !selling && price != ram.u16(0xe3f8) {
        return None;
    }
    let party = ram::party(ram);
    // Item $8A is a copy of a sword that is only carried, not worn.
    let gear = item.is_gear() && id != 0x8a;
    let mut members: Vec<Compared> = Vec::new();
    for &member in party.iter().filter(|_| gear) {
        let row = compare(rom, ram, member, id, None);
        members.push(if selling { Compared { replaces: Vec::new(), changes: Vec::new(), slot: "", ..row } } else { row });
    }
    mark_best(&mut members);
    let helper = helper(rom, ram, row as i32, &members).filter(|_| !selling);
    let is_it = |b: &&u8| i32::from(**b) == id;
    let meseta = ram.u32(ram::MESETA);
    Some(Shop {
        id,
        name,
        kind: if gear { KINDS[item.kind as usize] } else { "Item" },
        price,
        meseta,
        affordable: price as u32 <= meseta,
        carried: ram::bag(ram).iter().filter(is_it).count(),
        worn: party.iter().map(|&m| ram[record(m) + ram::WORN..][..4].iter().filter(is_it).count()).sum(),
        selling,
        effect: if selling {
            if item.kind == 9 || price == 0 { "Cannot sell" } else { "Lose one from the bag" }
        } else if gear {
            ""
        } else {
            find(EFFECTS, id).unwrap_or("")
        },
        traits: Some(traits(&item)).filter(|t| gear && !t.is_empty()),
        members,
        helper,
    })
}
