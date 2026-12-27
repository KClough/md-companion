// SPDX-License-Identifier: GPL-3.0-only
//! The pages Status, Foes, Moves and Fighters of Streets of Rage and Streets of Rage 3. Each game gives its sheet of
//! figures and reads its own memory.

use crate::pages::button_names;
use crate::watched::Watched;
use crate::View;
use mdpages::ui::{when, Own, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use std::collections::BTreeMap;

#[derive(Default, Debug)]
pub struct Status {
    pub lives: i32,
    pub health: i32,
    pub score: u32,
    /// Points missing to the next life.
    pub next: Option<String>,
    pub special: Option<String>,
}
say::fields!(Status { lives, health, score, next, special });

pub struct Foe {
    /// Its place in the game's list, and the game's number for its kind.
    pub slot: i32,
    pub kind: i32,
    pub name: String,
    pub left: i32,
    /// The full strength. A game that does not store it gives 0; then it is the most seen.
    pub full: i32,
    pub guardian: bool,
    pub side: &'static str,
}
say::fields!(Foe { slot, kind, name, left, full, guardian, side });

/// A one-player street.
pub struct Street {
    pub fighter: usize,
    /// The console's button for each word in braces of a move.
    pub pad: BTreeMap<&'static str, &'static str>,
    pub foes: Vec<Foe>,
}
say::fields!(Street { fighter, pad, foes });

pub struct Seen {
    pub status: Option<Status>,
    pub street: Option<Street>,
}
say::fields!(Seen { status, street });

/// A name as the counters write it, "BIG-BEN " as "Big-Ben". None when it is no name.
pub fn name(words: String) -> Option<String> {
    let words = words.trim();
    let sound = |c: char| c.is_ascii_uppercase() || c.is_ascii_digit() || " .-".contains(c);
    if words.is_empty() || !words.chars().all(sound) {
        return None;
    }
    let mut inside = false;
    let lower = |c: char| {
        let c = if inside { c.to_ascii_lowercase() } else { c };
        inside = c.is_ascii_alphabetic();
        c
    };
    Some(words.chars().map(lower).collect())
}

/// What a game provides.
pub struct Reads {
    pub status: fn(ram: &[u8]) -> Option<Status>,
    /// None outside a one-player street, and for a release whose figures were not checked.
    pub street: fn(rom: &[u8], ram: &[u8]) -> Option<Street>,
}

pub struct Reader {
    reads: Reads,
    /// The kind of foe seen in each place of the game's list, and the most strength it had.
    seen: BTreeMap<i32, (i32, i32)>,
}

impl Reader {
    pub fn new(reads: Reads) -> Reader {
        Reader { reads, seen: BTreeMap::new() }
    }
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let mut street = (self.reads.street)(rom, ram);
        let before = std::mem::take(&mut self.seen);
        for foe in street.iter_mut().flat_map(|s| &mut s.foes) {
            if foe.full == 0 {
                let most = before.get(&foe.slot).filter(|(kind, _)| *kind == foe.kind).map_or(0, |(_, full)| *full);
                foe.full = most.max(foe.left);
            }
            self.seen.insert(foe.slot, (foe.kind, foe.full));
        }
        Seen { status: (self.reads.status)(ram), street }
    }
}

pub struct Move {
    pub name: &'static str,
    /// How it is made, with words in braces for the buttons.
    pub press: &'static str,
    /// By fighter.
    pub harm: &'static [&'static str],
}

pub struct Sheet {
    pub fighters: &'static [&'static str],
    pub moves: &'static [Move],
    /// Rows of the Moves page with no harm figure: name, how, what it does.
    pub also: &'static [[&'static str; 3]],
    /// Other figures of the Fighters page.
    pub figures: &'static [(&'static str, &'static [i32])],
    pub note: &'static str,
}

const WAIT: &str = "This page fills when a one-player street starts.";

/// The style of the pages, for `status` alone too.
pub const STYLE: &str = "
.street { font-size: calc(4.5 * var(--mm)); line-height: 1.6; }
.street .row { display: flex; justify-content: space-between; gap: 1em; }
.street b { font-weight: bold; }
.sor { height: 100%; overflow-y: auto; font-size: calc(4.2 * var(--mm)); line-height: 1.35; }
.sor p { margin: calc(var(--mm) * 2) 0; }
.sor .table { display: grid; align-items: stretch; }
.sor .moves { grid-template-columns: auto auto auto; }
.sor .three { grid-template-columns: auto repeat(3, auto); }
.sor .four { grid-template-columns: auto repeat(4, auto); }
.sor .table span { padding: 0 0.3em; border-bottom: 1px solid #4d6480; }
.sor .table .head { font-weight: bold; }
.sor .table .mine { color: #ffd21e; }
.sor .foe { display: flex; align-items: center; gap: 0.6em; margin: 0.2em 0; }
.sor .foe b { font-weight: bold; }
.sor .foe .bar { flex: 1; height: 0.8em; background: #05080c; border: 1px solid #4d6480; }
.sor .foe .bar i { display: block; height: 100%; background: #ff5a4a; }
.sor .big { font-size: 1.8em; color: #ffd21e; }
";

type P<'a> = Page<'a, Act<()>>;

/// The Status page of all three games.
pub fn status<A: Clone>(p: &mut Page<'_, Act<A>>, status: Option<&Status>) {
    p.el("div", &["street"], |p| {
        let Some(s) = status else {
            return p.say("div", &[], "Start a one-player game to see your status.");
        };
        p.say("b", &[], "Player 1");
        let rows = [
            ("Lives", Some(s.lives.to_string())),
            ("Health", Some(s.health.to_string())),
            ("Score", Some(s.score.to_string())),
            ("Next life in", s.next.clone()),
            ("Special", s.special.clone()),
        ];
        for (label, value) in rows {
            let Some(value) = value else { continue };
            p.el("div", &["row"], |p| {
                p.say("span", &[], label);
                p.say("b", &[], &value);
            });
        }
    });
}

pub struct StreetPages {
    pub watched: Watched<Reader>,
    sheet: &'static Sheet,
    /// The player's own names for A, B, C and Start.
    buttons: [String; 4],
}

impl StreetPages {
    pub fn new(reads: Reads, sheet: &'static Sheet) -> StreetPages {
        StreetPages { watched: Watched::new(Reader::new(reads)), sheet, buttons: ["A", "B", "C", "Start"].map(String::from) }
    }

    fn foes(&self, p: &mut P, street: &Street) {
        if street.foes.is_empty() {
            return p.say("p", &[], "Nobody on the screen.");
        }
        for foe in &street.foes {
            p.el("div", &["foe", when(foe.guardian, "big")], |p| {
                p.say("b", &[], &format!("{}, {}", foe.name, foe.side));
                p.el("div", &["bar"], |p| {
                    let part = 100.0 * foe.left as f32 / foe.full.max(1) as f32;
                    p.sized("i", &[], Own::percent(part), |_| {});
                });
                p.say("span", &[], &format!("{} of {}", foe.left, foe.full));
            });
        }
    }

    fn moves(&self, p: &mut P, street: &Street) {
        let name = |b: &str| ["A", "B", "C", "Start"].iter().position(|own| *own == b).map_or(b.to_string(), |n| self.buttons[n].clone());
        let how = |press: &str| street.pad.iter().fold(press.to_string(), |s, (word, b)| s.replace(&format!("{{{word}}}"), &name(b)));
        p.el("div", &["table moves"], |p| {
            for head in [self.sheet.fighters[street.fighter], "Press", "Harm"] {
                p.say("span", &["head"], head);
            }
            for m in self.sheet.moves {
                for words in [m.name, &how(m.press), m.harm[street.fighter]] {
                    p.say("span", &[], words);
                }
            }
            for [name, press, does] in self.sheet.also {
                for words in [name, &how(press)[..], does] {
                    p.say("span", &[], words);
                }
            }
        });
    }

    fn fighters(&self, p: &mut P, mine: Option<usize>) {
        let sheet = self.sheet;
        let row = |p: &mut P, head: &str, name: &str, cells: &[String]| {
            p.say("span", &[head], name);
            for (n, words) in cells.iter().enumerate() {
                p.say("span", &[head, when(mine == Some(n), "mine")], words);
            }
        };
        p.el("div", &["table", if sheet.fighters.len() == 3 { "three" } else { "four" }], |p| {
            let words = |all: &[&str]| all.iter().map(|s| s.to_string()).collect::<Vec<_>>();
            row(p, "head", "", &words(sheet.fighters));
            for (name, figures) in sheet.figures {
                row(p, "", name, &figures.iter().map(i32::to_string).collect::<Vec<_>>());
            }
            for m in sheet.moves {
                row(p, "", m.name, &words(m.harm));
            }
        });
        p.say("p", &[], sheet.note);
    }
}

impl crate::pages::Follows for StreetPages {}

impl Game for StreetPages {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[STYLE], letters: [4.5, 4.5], look: &[] };
    const FIRST: &'static str = "foes";

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        if self.watched.after_frame(c) {
            self.buttons = button_names(kept);
        }
    }

    fn entries(&self) -> Vec<Entry> {
        [("status", "Status"), ("foes", "Foes"), ("moves", "Moves"), ("fighters", "Fighters")].map(|(id, title)| Entry::new(id, title)).into()
    }

    fn page<'a>(&'a self, id: &str, _room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        let street = seen.street.as_ref();
        match (id, street) {
            ("status", _) => status(p, seen.status.as_ref()),
            ("fighters", _) => p.el("div", &["sor"], |p| self.fighters(p, street.map(|s| s.fighter))),
            (_, None) => p.el("div", &["sor"], |p| p.say("p", &[], WAIT)),
            ("moves", Some(street)) => p.el("div", &["sor"], |p| self.moves(p, street)),
            (_, Some(street)) => p.el("div", &["sor"], |p| self.foes(p, street)),
        }
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }
}
