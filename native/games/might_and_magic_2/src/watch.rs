// SPDX-License-Identifier: GPL-3.0-only
//! Watches the party on every frame the game runs, for the record of walked squares (walks.rs), because the pages
//! read work RAM only every few frames. It never writes to the machine.
//!
//! Every run of play gets a random name of its own, which saved states and Rewind carry. A run is a stretch without a
//! break: a new one begins with a loaded state, a rewind, power-on, the main menu, and a game begun or loaded there.
//! So a state's name and its frame number say for certain which walk it came from and how far that had come.

use crate::layout::layout_checked;
use crate::panels::{area_of, calendar_of, is_demo, party_view, PARTY, RECORD_BYTES, SIZE, X, Y};
use crate::places::is_town;
use crate::visits::{clock_of, facts_of, save_key, Facts, MENU_AREA};
use crate::walk::box_open;
use shared::follow::Frame;
use shared::{hash_bytes, Bytes};

/// The bytes at the start of a member's record that hold the name and the place in the party.
pub const WHO: i32 = 16;
pub const MEMBERS: i32 = 8;
pub const LETTERS: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/// Whether a name was made by `new_name`: a state from before this record has another name, or none.
pub fn is_run_name(tag: &str) -> bool {
    tag.strip_prefix("mm2").is_some_and(|rest| rest.len() == 15 && rest.chars().all(|c| LETTERS.contains(c)))
}

fn new_name(random: &mut dyn FnMut(&mut [u8])) -> String {
    let mut bytes = [0; 15];
    random(&mut bytes);
    let letters = LETTERS.as_bytes();
    std::iter::once("mm2".to_string()).chain(bytes.iter().map(|&n| (letters[n as usize & 63] as char).to_string())).collect()
}

/// The clock, and the party's square as area * 256 + y * 16 + x.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Spot {
    pub clock: i64,
    pub place: i64,
}

impl Spot {
    fn of(ram: &[u8]) -> Self {
        let place = area_of(ram) * 256 + (ram.u8(Y) & 15) * SIZE + (ram.u8(X) & 15);
        Self { clock: clock_of(ram), place: place as i64 }
    }
}

/// How a run begins.
#[derive(Clone, Debug, PartialEq)]
pub enum How {
    On,
    /// From a saved state or a rewind: the run name kept with it, its frame, and who stood where.
    Back { from: String, to: i64, spot: Spot, stand: Option<Facts> },
    Menu,
    Cartridge,
}

/// What the watch reports.
#[derive(Clone, Debug, PartialEq)]
pub enum Did {
    Run { how: How, tag: String },
    /// Something changed. `key`: what a save would hold here; `open`: a message box is open in a town.
    Look { stand: Option<Facts>, key: String, open: bool },
}

#[derive(Clone, Debug, PartialEq)]
pub struct Seen {
    pub at: i64,
    pub spot: Spot,
    pub did: Did,
}

/// The main menu, or the title's demonstration.
fn in_menu(ram: &[u8]) -> bool {
    area_of(ram) == MENU_AREA || is_demo(ram)
}

/// The square and who stands there, when a map with the party in it is on screen.
fn stand(at: Frame) -> Option<Facts> {
    let there = !in_menu(at.ram) && layout_checked(at.ram, at.rom) && calendar_of(at.ram).is_some();
    let party = if there { party_view(at.ram) } else { vec![] };
    (!party.is_empty()).then(|| facts_of(at.ram, &party))
}

pub struct Watch {
    /// The last frame seen, and what was seen then: the clock and the square, the people; and whether it was a map
    /// with the party in it.
    last: Option<u64>,
    spot: Spot,
    who: String,
    ok: bool,
    menu: bool,
    /// The next place reported is the first of its run, so the save key is reported with it.
    first: bool,
    key: String,
    /// Set by `jumped`: how the next run begins.
    back: Option<How>,
}

impl Default for Watch {
    fn default() -> Self {
        let spot = Spot { clock: -1, place: -1 };
        Self { last: None, spot, who: String::new(), ok: false, menu: false, first: true, key: String::new(), back: None }
    }
}

impl Watch {
    fn begin(&mut self, how: How, at: Frame, random: &mut dyn FnMut(&mut [u8]), out: &mut Vec<Seen>) {
        let tag = new_name(random);
        out.push(Seen { at: at.number as i64, spot: self.spot, did: Did::Run { how, tag } });
        self.ok = false;
        self.first = true;
        self.key.clear();
    }

    /// To be called after every frame.
    pub fn after_frame(&mut self, at: Frame, random: &mut dyn FnMut(&mut [u8])) -> Vec<Seen> {
        let ram = at.ram;
        let mut out = vec![];
        let was = (self.spot, std::mem::take(&mut self.who));
        self.spot = Spot::of(ram);
        let names = (0..MEMBERS).map(|i| (PARTY + i * RECORD_BYTES) as usize).flat_map(|r| &ram[r..r + WHO as usize]);
        self.who = hash_bytes(names.copied());
        // Skipped frames end the run.
        let seen = self.last.is_some_and(|last| at.number == last + 1);
        self.last = Some(at.number);
        let back = self.back.take();
        let new = back.is_some() || !seen;
        if new {
            self.begin(back.unwrap_or(How::On), at, random, &mut out);
        }
        let changed = new || (self.spot, &self.who) != (was.0, &was.1);
        let mut standing = None;
        if changed || !self.ok {
            let was_menu = self.menu;
            self.menu = in_menu(ram);
            if self.menu {
                if !was_menu || new {
                    self.begin(How::Menu, at, random, &mut out);
                }
                return out;
            }
            standing = stand(at);
            if standing.is_none() {
                self.ok = false;
                // After the main menu, until the chosen game is on screen, this still counts as the menu.
                self.menu = was_menu && !new;
                if changed && !self.menu {
                    let did = Did::Look { stand: None, key: String::new(), open: false };
                    out.push(Seen { at: at.number as i64, spot: self.spot, did });
                }
                return out;
            }
            // The clock went back without a jump: the game itself loaded its save.
            if !new && (was_menu || self.spot.clock < was.0.clock) {
                self.begin(How::Cartridge, at, random, &mut out);
            }
            self.ok = true;
        }
        let open = box_open(ram) && is_town(area_of(ram));
        let key = if open || self.first { save_key(ram) } else { String::new() };
        if !changed && !self.first && key == self.key {
            return out;
        }
        self.key.clone_from(&key);
        self.first = false;
        let stand = standing.or_else(|| stand(at));
        out.push(Seen { at: at.number as i64, spot: self.spot, did: Did::Look { stand, key, open } });
        out
    }

    /// A saved state or a rewind has put another moment into the machine. `name` is the run name kept with it.
    pub fn jumped(&mut self, at: Frame, name: &str) {
        self.back = Some(How::Back { from: name.into(), to: at.number as i64, spot: Spot::of(at.ram), stand: stand(at) });
    }
}
