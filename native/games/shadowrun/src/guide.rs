// SPDX-License-Identifier: GPL-3.0-only
//! Which of the game's screens is open, and what the pages show with it: the crew, a shadowrunner for hire, the counter of
//! a shop. The street, the shops, the terminals and the talks use the same scratch fields, so these are read only while the
//! return addresses on the stack show the code that filled them.

use crate::goals::{ITEMS, PASSCODES, PLAYER_FLAGS, STORY};
use crate::names::trimmed;
use crate::offer::{offer, Offer};
use crate::party::{crew, members, name_of, record, Profile, ATTRIBUTES, FOR_HIRE, FOR_HIRE_COUNT};
use crate::objects::RECORD_BYTES;
use crate::shops::{shop_row, SHOP_COUNT};
use shared::Bytes;

/// Addresses of the twelve passcodes' texts.
const PASSCODE_TEXTS: i32 = 0xc19c2;
/// The address of the record of the character the player has chosen.
pub const CHOSEN: i32 = 0xfc04;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Screen {
    Field,
    Fixer,
    Recruit,
    Shop,
    Terminal,
    Cyberspace,
    Programs,
    Matrix,
}

impl say::Say for Screen {
    fn say(&self, at: &str, out: &mut String) {
        ["field", "fixer", "recruit", "shop", "terminal", "cyberspace", "programs", "matrix"][*self as usize].say(at, out);
    }
}

/// Where the shop's loop is, or None outside it: its return address. The shop has two callers, the way in and the talk in a
/// clinic, which leaves it three calls deeper ($CA1E).
fn shop_step(ram: &[u8]) -> Option<u32> {
    let step = |at: i32| Some(ram.u32(at)).filter(|at| (0x56be8..0x56d98).contains(at));
    step(0xffe8).or_else(|| step(0xffdc).filter(|_| ram.u32(0xffe0) == 0xca24))
}

impl Screen {
    pub fn now(ram: &[u8]) -> Screen {
        let at = |at: i32| ram.u32(at);
        if at(0xfff4) == 0x9ac && ram.u8(0xf0b6) < SHOP_COUNT && shop_step(ram).is_some() {
            return Screen::Shop;
        }
        match () {
            _ if at(0xfff4) != 0xb44 => Screen::Field,
            _ if at(0xfff0) == 0x211e6 && at(0xffec) == 0x1f27c => Screen::Recruit,
            _ if at(0xffec) == 0x20ba2 && at(0xffe8) == 0x1f27c => Screen::Fixer,
            _ if at(0xfff0) == 0xdb6c => Screen::Terminal,
            _ if at(0xfff0) != 0xdbc2 => Screen::Field,
            _ if at(0xffe8) == 0xdff4 && at(0xffe0) == 0xe494 => Screen::Programs,
            _ if at(0xffe8) == 0xdff4 && at(0xffe0) == 0xe4a4 => Screen::Matrix,
            _ => Screen::Cyberspace,
        }
    }

    pub fn in_matrix(self) -> bool {
        matches!(self, Screen::Cyberspace | Screen::Programs | Screen::Matrix)
    }
}

/// The shop draws the item it has moved to: the row is new and the price still the last one's. Its loop waits for a button
/// at $56C5A and is in a purchase at $56D0C.
fn is_drawing(ram: &[u8]) -> bool {
    !matches!(shop_step(ram), Some(0x56c5a | 0x56d0c))
}

/// Someone for hire.
#[derive(Clone, Debug, PartialEq)]
pub struct Candidate {
    pub member: Profile,
    pub attributes: Vec<i32>,
    /// For one run and for life, once the game has named them.
    pub fees: Option<[i64; 2]>,
}
say::fields!(Candidate { member, attributes, fees });

/// The shop's cursor, as a place in `Shop::sections`; -1 for none.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Counter {
    pub shop: i32,
    pub section: i32,
    pub row: i32,
    pub quote: Option<i64>,
}
say::fields!(Counter { shop, section, row, quote });

impl Counter {
    pub fn read(ram: &[u8]) -> Option<Counter> {
        if Screen::now(ram) != Screen::Shop {
            return None;
        }
        let (shop, kind) = (ram.u8(0xf0b6), ram.u8(0xf0b7));
        // Inside a list, or on the menu above, where $FFF0D0 is the list pointed at.
        let in_list = ram.u8(0xf0d1) == 1;
        let place = if in_list { shop_row(shop, kind, ram.u8(0xf0b8), ram.u8(0xf0d0)) } else { shop_row(shop, kind, ram.u8(0xf0d0), -1) };
        let (section, row) = place.unwrap_or((-1, -1));
        Some(Counter { shop, section, row, quote: (in_list && section >= 0).then(|| ram.u32(0xf0be).into()) })
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Guide {
    pub crew: Vec<Profile>,
    /// The one of the crew the player has chosen.
    pub selected: usize,
    pub candidate: Option<Candidate>,
    pub screen: Screen,
    pub counter: Option<Counter>,
    pub drawing: bool,
    pub offer: Option<Offer>,
    /// Owns a cyberdeck.
    pub deck: bool,
    pub cleared_rent: bool,
    pub visa: bool,
    pub codes: Vec<String>,
}
say::fields!(Guide { crew, selected, candidate, screen, counter, drawing, offer, deck, cleared_rent, visa, codes });

fn candidate(rom: &[u8], ram: &[u8], screen: Screen, alone: bool) -> Option<Candidate> {
    let hiring = screen == Screen::Recruit;
    let n = if hiring { ram.u8(0xf0ae) } else { 0 };
    let base = FOR_HIRE + n * RECORD_BYTES;
    if n >= FOR_HIRE_COUNT || name_of(rom, base).is_empty() || !hiring && !alone {
        return None;
    }
    // The game fills these for the page of its terms.
    let fees = [0xef16, 0xef36].map(|at| i64::from(ram.u32(at)));
    Some(Candidate {
        member: Profile::read(rom, rom, base, ""),
        attributes: (0..6).map(|n| rom.u8(base + ATTRIBUTES + n)).collect(),
        fees: (hiring && fees.iter().all(|fee| (1..=0xffff).contains(fee))).then_some(fees),
    })
}

impl Guide {
    pub fn read(rom: &[u8], ram: &[u8]) -> Guide {
        let crew = crew(rom, ram);
        let screen = Screen::now(ram);
        let drawing = screen == Screen::Shop && is_drawing(ram);
        let code = |n: i32| trimmed(rom, rom.address(PASSCODE_TEXTS + 4 * n), 64).map(|parts| parts.join(" ").trim().to_string());
        let codes = (0..12).filter(|n| ram.u16(PASSCODES) >> n & 1 != 0).filter_map(code);
        Guide {
            selected: members(ram).position(|n| ram.address(CHOSEN) == 0xff0000 + record(n)).unwrap_or(0),
            candidate: candidate(rom, ram, screen, crew.len() == 1),
            crew,
            screen,
            counter: Counter::read(ram),
            drawing,
            offer: if screen == Screen::Shop && !drawing { offer(rom, ram) } else { None },
            deck: ram.u8(PLAYER_FLAGS) & 1 != 0,
            cleared_rent: ram.u32(STORY) & 1 != 0,
            visa: ram.u32(ITEMS) & 2 != 0,
            codes: codes.filter(|code| !code.is_empty()).collect(),
        }
    }
}
