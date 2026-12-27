// SPDX-License-Identifier: GPL-3.0-only
//! The books of magic: what each spell does, in figures and words. A spell has a price in MP and a figure that grows a little
//! with INT ($1A250); how it strikes is in its own code ($18A6A to $19F8C).

use crate::atlas::ELEMENTS;
use crate::kit::*;
use crate::offer::{figure, more, row, cell, Answer};
use shared::comparetable::{CompareCell, CompareRow};
use shared::Bytes;

const DAMAGE: i32 = 0x226ac;
/// Books from here on are not for fights.
pub const BATTLE_BOOKS: i32 = 14;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Way {
    Bolt,
    Bolts,
    Touch,
    All,
    Quake,
    Still,
}
use Way::*;

const WAYS: [Way; BATTLE_BOOKS as usize] =
    [Bolt, Bolts, Bolt, Touch, All, Bolt, Touch, Bolts, Touch, Touch, Touch, Still, Still, Quake];
/// Their figure grows by a 256th of INT, not a 16th.
const SLOW_GROWTH: [i32; 6] = [3, 6, 8, 9, 10, 13];
/// Their shots turn towards an enemy ($1A152).
const SEEKING: [i32; 2] = [1, 8];
/// Only the first of its shots carries its element.
const ARGENTOS: i32 = 8;
const QUAKE_FRAMES: i32 = 72;

pub const ARIES: i32 = 14;
pub const EXTRIOS: i32 = 15;
pub const INAUDIOS: i32 = 16;
pub const LUMINOS: i32 = 17;
const SANGUA: i32 = 18;
const SANGUIA: i32 = 19;
const SANGUIO: i32 = 20;
pub const TOXIOS: i32 = 21;
const SANGUIOS: i32 = 22;

/// Seconds for which every enemy is held.
fn still_seconds(id: i32) -> i32 {
    (if id == 11 { 200 } else { 500 }) / 60
}

impl Way {
    pub fn of(id: i32) -> Option<Way> {
        WAYS.get(id as usize).copied()
    }

    pub fn words(self) -> &'static str {
        match self {
            Bolt => "one bolt",
            Bolts => "each of 8",
            Touch => "each touch",
            All | Quake => "to every foe",
            Still => "",
        }
    }
}

pub fn damage(ram: &[u8], rom: &[u8], id: i32) -> i32 {
    let growth = ram.u16(INT) >> if SLOW_GROWTH.contains(&id) { 8 } else { 4 };
    let each = rom.u16(DAMAGE + id * 2) + growth;
    if Way::of(id) == Some(Quake) { each * QUAKE_FRAMES } else { each }
}

/// The bit of an enemy's record that turns this book's harm to an eighth. The quake asks nobody.
pub fn element(rom: &[u8], id: i32) -> Option<i32> {
    (!matches!(Way::of(id)?, Quake | Still)).then(|| rom.u8(ELEMENTS + id))
}

/// Whether it does a foe only an eighth.
pub fn is_resisted(rom: &[u8], id: i32, resists: i32) -> bool {
    id != ARGENTOS && element(rom, id).is_some_and(|bit| resists >> bit & 1 == 1)
}

/// HP that a healing book gives; `Some(None)` for all of them.
pub fn healed(ram: &[u8], id: i32) -> Option<Option<i32>> {
    match id {
        SANGUA => Some(Some(50 + (ram.u16(INT) >> 3))),
        SANGUIA => Some(Some(180 + (ram.u16(INT) >> 3))),
        SANGUIO | SANGUIOS => Some(None),
        _ => None,
    }
}

pub fn sub(id: i32) -> &'static str {
    match id {
        ..BATTLE_BOOKS => "Battle magic",
        SANGUA..=SANGUIOS => "Healing magic",
        _ => "Magic for the way",
    }
}

/// What the spell does, in a line.
pub fn words(ram: &[u8], rom: &[u8], t: &Tables, book: &Book) -> String {
    let Book { id, mp, .. } = *book;
    let Some(way) = Way::of(id) else {
        return match (id, healed(ram, id)) {
            (_, Some(None)) => format!("Gives back all your HP for {mp} MP"),
            (_, Some(Some(heal))) => format!("Gives back {} HP for {mp} MP", n(heal)),
            (ARIES, _) => "Takes you from the road to a town you have been to".into(),
            (EXTRIOS, _) => "Takes you out of a cave".into(),
            (INAUDIOS, _) => "No chance fights on the road for 30 steps".into(),
            (LUMINOS, _) => "Lights a dark cave until you leave it".into(),
            _ => "Cures poison".into(),
        };
    };
    let damage = damage(ram, rom, id);
    let worth = || match t.worn(ram, SWORD).map_or(0, |_| damage / ram.u16(STR).max(1)) {
        times @ 2.. => format!("does as much as {} hits of your sword", n(times)),
        _ => format!("does {} damage", n(damage)),
    };
    match way {
        Still => format!("Holds every enemy still for {} seconds", still_seconds(id)),
        Touch => format!("{} damage over and over while it touches an enemy", n(damage)),
        Quake => format!("{} damage in all to every enemy", n(damage)),
        All => format!("It {}, to every enemy", worth()),
        Bolt => format!("Its bolt {}", worth()),
        Bolts => format!("Each of 8 bolts {}", worth()),
    }
}

/// The same in a few words, for a list of books.
pub fn short_words(ram: &[u8], rom: &[u8], id: i32) -> String {
    let Some(way) = Way::of(id) else {
        return match (id, healed(ram, id)) {
            (_, Some(None)) => "all HP".into(),
            (_, Some(Some(heal))) => format!("{} HP back", n(heal)),
            (ARIES, _) => "to a town".into(),
            (EXTRIOS, _) => "out of a cave".into(),
            (INAUDIOS, _) => "no fights, 30 steps".into(),
            (LUMINOS, _) => "lights a cave".into(),
            _ => "cures poison".into(),
        };
    };
    let damage = n(damage(ram, rom, id));
    match way {
        Still => format!("stops foes {} seconds", still_seconds(id)),
        Bolt => format!("bolt of {damage}"),
        Bolts => format!("8 bolts of {damage}"),
        Touch => format!("{damage} a touch"),
        All | Quake => format!("{damage} to all"),
    }
}

/// Counted over the 84 kinds of enemy met on the way: none, 72, 19 and 24 resist each element.
fn resist_words(rom: &[u8], id: i32) -> Option<&'static str> {
    match element(rom, id)? {
        _ if id == ARGENTOS => Some("Some enemies resist a small part of it"),
        0 => Some("No enemy resists it"),
        1 => Some("Most enemies resist it and take an eighth"),
        2 | 3 => Some("Some enemies resist it and take an eighth"),
        _ => None,
    }
}

/// The battle book readied, where it is another one.
fn readied<'a>(ram: &[u8], t: &'a Tables, book: &Book) -> Option<&'a Book> {
    let word = ram.u16(READIED);
    t.book(word).filter(|old| word & NONE == 0 && old.id != book.id && book.id < BATTLE_BOOKS)
}

/// Its figures beside those of the one readied; damage only where the two strike alike.
fn rows(ram: &[u8], rom: &[u8], book: &Book, old: Option<&Book>) -> Vec<CompareRow> {
    let plain = |after: i32, now: Option<i32>| cell(now.map_or(String::new(), n), n(after), 0);
    let better = |after: i32, now: Option<i32>| -> CompareCell { now.map_or_else(|| plain(after, None), |now| figure(now, after)) };
    let casts = |b: &Book| ram.u16(MAX_MP) / b.mp.max(1);
    let mut rows = Vec::new();
    if let Some(way) = Way::of(book.id).filter(|&way| way != Still) {
        let alike = old.filter(|old| Way::of(old.id) == Some(way));
        rows.push(row("Damage", way.words(), vec![better(damage(ram, rom, book.id), alike.map(|old| damage(ram, rom, old.id)))]));
    }
    rows.push(row("MP", "a cast", vec![plain(book.mp, old.map(|old| old.mp))]));
    rows.push(row("Casts", "at full MP", vec![better(casts(book), old.map(casts))]));
    rows
}

pub fn answer(ram: &[u8], rom: &[u8], t: &Tables, book: &Book) -> Answer {
    let words = words(ram, rom, t, book);
    let way = Way::of(book.id);
    let mut notes: Vec<String> = Vec::new();
    if SEEKING.contains(&book.id) {
        notes.push("It seeks out an enemy by itself".into());
    }
    notes.extend(resist_words(rom, book.id).map(String::from));
    if way.is_some() {
        notes.push("Ready it with Magic, then press A in a fight".into());
    }
    if !t.cursed(ram).is_empty() {
        notes.push("No spell works while you wear a cursed piece".into());
    }
    let old = readied(ram, t, book);
    let most = ram.u16(MAX_MP);
    let mut answer = match old.filter(|old| way != Some(Still) && Way::of(old.id) == way) {
        _ if book.mp > most => Answer::new(format!("You cannot cast it yet: {} MP, and you have {most} at most", book.mp), -1).note(words),
        Some(old) => {
            let by = damage(ram, rom, book.id) - damage(ram, rom, old.id);
            let each = if way == Some(Touch) { "a touch" } else { "a bolt" };
            Answer::new(format!("{} {} damage {each} than {}", n(by.abs()), more(by), old.name), by.signum()).note(words)
        }
        None => Answer::new(words, 1),
    };
    answer.notes.append(&mut notes);
    answer.rows = rows(ram, rom, book, old);
    answer.heads = old.map_or(Vec::new(), |old| vec![old.name.clone(), book.name.clone()]);
    answer
}
