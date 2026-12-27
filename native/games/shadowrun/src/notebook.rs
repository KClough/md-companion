// SPDX-License-Identifier: GPL-3.0-only
//! The people whose number the player holds, with what each offers and where they were met, and the game's Tips & Clues.
//!
//! The game keeps only that a contact is held. Where one was met is noted as its bit is set. Contacts that come with a loaded
//! game or state, which is a jump of the frame number or two or more at once, are noted without a place.

use crate::names::{district, parts};
use shared::serde_json::{json, Value};
use shared::Bytes;

/// 32 bits: the first 13 are the contacts, the others belong to the story.
const CONTACTS: i32 = 0xfc2c;
const CONTACT_COUNT: usize = 13;
/// Addresses of their names, and of their cards: the name, the role and what they offer, in lines that $80 divides.
const CONTACT_NAMES: i32 = 0xc66ac;
const CONTACT_CARDS: i32 = 0xc66e0;
/// 96 bits, and the addresses of their texts.
const CLUES: i32 = 0xfc30;
const CLUE_COUNT: i32 = 96;
const CLUE_TEXTS: i32 = 0xc2716;
/// Readings come every few frames.
const JUMP_FRAMES: u64 = 120;

pub fn contact_bits(ram: &[u8]) -> u32 {
    ram.u32(CONTACTS) & ((1 << CONTACT_COUNT) - 1)
}

/// Whether the Pocket Secretary has text `n`, 0 to 95.
pub fn clue_held(ram: &[u8], n: i32) -> bool {
    ram.u32(CLUES + (n >> 5) * 4) >> (n & 31) & 1 != 0
}

#[derive(Clone, Debug, PartialEq)]
pub struct Contact {
    pub n: usize,
    pub name: String,
    pub role: String,
    pub offers: Vec<String>,
    /// Where they were met; empty when that is not known.
    pub r#where: String,
    /// When, in milliseconds since 1970; 0 when that is not known.
    pub at: f64,
}
say::fields!(Contact { n, name, role, offers, r#where, at });

fn card(rom: &[u8], n: usize) -> Option<Contact> {
    let at = |table| rom.address(table + n as i32 * 4);
    let [name] = &parts(rom, at(CONTACT_NAMES), 400)?[..] else { return None };
    let lines = parts(rom, at(CONTACT_CARDS), 400)?;
    let mut lines = lines.iter().skip(1).filter(|l| !l.trim().is_empty());
    let role = lines.next().map_or("", |l| l.trim()).to_string();
    let mut offers: Vec<String> = Vec::new();
    for line in lines {
        // A line that goes on begins with two spaces.
        match offers.last_mut().filter(|_| line.starts_with("  ")) {
            Some(last) => *last = format!("{last} {}", line.trim()),
            None => offers.push(line.trim().into()),
        }
    }
    (!name.is_empty()).then(|| Contact { n, name: name.trim().into(), role, offers, r#where: String::new(), at: 0.0 })
}

/// A clue's short lines joined into paragraphs, which an empty line divides.
fn clue(rom: &[u8], n: i32) -> Option<Vec<String>> {
    // The longest, a letter, has nearly 800 bytes.
    let lines = parts(rom, rom.address(CLUE_TEXTS + n * 4), 1000)?;
    let join = |lines: &[String]| {
        lines.iter().fold(String::new(), |text, line| {
            let broken = text.strip_suffix('-').is_some_and(|t| t.ends_with(|c: char| c.is_ascii_alphanumeric() || c == '_'));
            text + if broken { "" } else { " " } + line.trim()
        })
    };
    let paragraphs = lines.split(|l| l.trim().is_empty()).filter(|p| !p.is_empty());
    Some(paragraphs.map(|p| join(p).trim().to_string()).collect())
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct NotebookView {
    pub on: bool,
    /// In the order they joined.
    pub contacts: Vec<Contact>,
    pub clues: Vec<Vec<String>>,
}
say::fields!(NotebookView { on, contacts, clues });

struct Note {
    n: usize,
    at: f64,
    r#where: String,
}

#[derive(Default)]
pub struct Notebook {
    notes: Vec<Note>,
    /// None before the first reading and after a jump.
    bits: Option<u32>,
    /// The district last walked.
    district: String,
    frame: Option<u64>,
}

impl Notebook {
    /// Reads the record `record` makes; what is damaged is left out.
    pub fn read(record: &Value) -> Notebook {
        let mut notes: Vec<Note> = Vec::new();
        for c in record["contacts"].as_array().into_iter().flatten() {
            let Some(n) = c["n"].as_u64().map(|n| n as usize).filter(|&n| n < CONTACT_COUNT && notes.iter().all(|o| o.n != n)) else { continue };
            notes.push(Note { n, at: c["at"].as_f64().unwrap_or(0.0), r#where: c["where"].as_str().unwrap_or("").into() });
        }
        Notebook { notes, ..Notebook::default() }
    }

    pub fn record(&self) -> Value {
        let note = |c: &Note| json!({ "n": c.n, "at": c.at as i64, "where": c.r#where });
        json!({ "contacts": self.notes.iter().map(note).collect::<Vec<_>>() })
    }

    pub fn forget(&mut self) {
        *self = Notebook { district: std::mem::take(&mut self.district), ..Notebook::default() };
    }

    /// One reading while a game is under way, in area `area`, which the map calls `name`. True when the record changed.
    pub fn observe(&mut self, rom: &[u8], ram: &[u8], area: i32, name: &str, frame: u64, now: f64) -> bool {
        let last = self.frame.replace(frame);
        if last.is_some_and(|last| frame < last || frame - last > JUMP_FRAMES) {
            self.bits = None;
            self.district.clear();
        }
        let street = district(rom, area);
        if !street.is_empty() {
            self.district = street;
        }
        let bits = contact_bits(ram);
        let before = self.bits.replace(bits);
        let gained = bits & !before.unwrap_or(0);
        let met = before.is_some() && gained.count_ones() == 1;
        let place = match (name, self.district.as_str()) {
            _ if !met => String::new(),
            ("", district) => district.into(),
            (name, district) if district.is_empty() || name == district => name.into(),
            (name, district) => format!("{name}, {district}"),
        };
        let count = self.notes.len();
        for n in (0..CONTACT_COUNT).filter(|n| gained >> n & 1 != 0) {
            if self.notes.iter().all(|c| c.n != n) {
                self.notes.push(Note { n, at: if met { now } else { 0.0 }, r#where: place.clone() });
            }
        }
        self.notes.len() != count
    }

    pub fn view(&self, ram: &[u8], book: &Book) -> NotebookView {
        let bits = contact_bits(ram);
        let noted = self.notes.iter().map(|c| c.n);
        let others = (0..CONTACT_COUNT).filter(|n| self.notes.iter().all(|c| c.n != *n));
        let mut contacts = Vec::new();
        for n in noted.chain(others).filter(|n| bits >> n & 1 != 0) {
            let Some(card) = book.cards.get(n) else { continue };
            let note = self.notes.iter().find(|c| c.n == n);
            let (at, place) = note.map_or((0.0, ""), |c| (c.at, &c.r#where));
            contacts.push(Contact { at, r#where: place.into(), ..card.clone() });
        }
        let clues = (0..CLUE_COUNT).filter(|&n| clue_held(ram, n)).filter_map(|n| book.clues.get(n as usize).cloned()).collect();
        NotebookView { on: true, contacts, clues }
    }
}

/// The cards and clues in the cartridge; empty when it does not hold them.
#[derive(Default)]
pub struct Book {
    cards: Vec<Contact>,
    clues: Vec<Vec<String>>,
}

impl Book {
    pub fn read(rom: &[u8]) -> Book {
        Book {
            cards: (0..CONTACT_COUNT).map(|n| card(rom, n)).collect::<Option<_>>().unwrap_or_default(),
            clues: (0..CLUE_COUNT).map(|n| clue(rom, n)).collect::<Option<_>>().unwrap_or_default(),
        }
    }
}
