// SPDX-License-Identifier: GPL-3.0-only
//! Might and Magic II: the journal of every message the game shows, kept with the area and the square it appeared on,
//! and the "Last time" card for a player coming back after an hour or more.
//!
//! Measured on US/Europe revision 01, by button input only:
//! - The message on screen is a length byte at $FFF19E and its letters from $FFF19F, lines broken
//!   by $0A, the quote marks those of the old Macintosh set ($D2/$D3, $D4/$D5). The whole message is
//!   there at once (the box scrolls it with "C to Continue"). The length stays when the box is
//!   closed, until the next message replaces it; at 0 there is no message. Seen: the greeting at
//!   C2 7,4 (215 letters), the signpost at C2 7,7 (only the sign's own words: the screen adds "A
//!   sign here reads:" itself, and shows "]" as an arrow to the left), the pit's question at C2
//!   4,4. Fight messages are not kept there.
//! - What a sector or town can say is unpacked to $FF5AC2 (and $FFBA70) as a whole block; that is
//!   not what the player has seen, so it is never read.

use crate::panels::{area_of, calendar_of, on_map, whole, MemberView, X, Y};
use crate::places::place_name;
use crate::world::AGE_WARN;
use serde_json::{json, Value};
use shared::Bytes;
use std::collections::BTreeSet;

pub const MESSAGE: i32 = 0xf19e;
/// The names the records are saved under.
pub const JOURNAL_FILE: &str = "journal.json";
pub const LAST_TIME_FILE: &str = "lasttime.json";
/// The most lines the journal keeps; the oldest go first.
pub const JOURNAL_MOST: i32 = 5000;
/// How long the player must have been away (an hour) for the "Last time" card to show.
pub const AWAY_MS: i32 = 3600000;
/// The party's place is saved at most this often while playing, and once more when the game is left.
pub const LAST_TIME_EVERY_MS: i32 = 60000;

/// Converts one character of the game's text: the old Macintosh quote marks, and the arrows a signpost draws.
fn letter(c: u8) -> Option<char> {
    match c {
        0x0a => Some(' '),
        0xd2 | 0xd3 => Some('"'),
        0xd4 | 0xd5 => Some('\''),
        0x5d => Some('←'), // drawn as an arrow to the left (the signpost at C2 7,7)
        0x5c => Some('→'), // the same signs' other arrow (probable: not seen drawn)
        32..=126 => Some(c as char),
        _ => None,
    }
}

/// The message the game has on screen (or last had: the box may be closed), as one line; "" for none.
pub fn message_of(ram: &[u8]) -> String {
    let letters = (1..=ram.u8(MESSAGE)).filter_map(|i| letter(ram.u8(MESSAGE + i) as u8));
    letters.collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ")
}

#[derive(Clone, Debug, PartialEq)]
pub struct JournalEntry {
    pub text: String,
    pub area: i32,
    pub x: i32,
    pub y: i32,
    /// The game's day and year when it was shown (0 when the calendar could not be read).
    pub day: i32,
    pub year: i32,
    /// When, by the player's clock (milliseconds since 1970).
    pub at: i64,
}

fn time(v: &Value) -> Option<i64> {
    v.as_f64().map(|n| n as i64)
}

/// The journal: every message the game showed, once each time it appeared, with where and when.
#[derive(Default)]
pub struct Journal {
    pub entries: Vec<JournalEntry>,
    /// The hundreds of every year the party has been in (9 for the 900s): time travel shows here.
    pub centuries: BTreeSet<i32>,
    pub changed: bool,
    last: String,
}

impl Journal {
    pub fn load(&mut self, saved: &Value) {
        let entry = |e: &Value| {
            let number = |name: &str| whole(&e[name]);
            Some(JournalEntry {
                text: e["text"].as_str()?.chars().take(300).collect(),
                area: number("area")?,
                x: number("x")?,
                y: number("y")?,
                day: number("day").unwrap_or(0),
                year: number("year").unwrap_or(0),
                at: time(&e["at"]).unwrap_or(0),
            })
        };
        self.entries = saved["entries"].as_array().into_iter().flatten().filter_map(entry).collect();
        self.shorten();
        let centuries = saved["centuries"].as_array().into_iter().flatten().filter_map(whole);
        self.centuries.extend(centuries.filter(|c| (0..100).contains(c)));
    }

    pub fn save(&self) -> Value {
        let entry = |e: &JournalEntry| json!({ "text": e.text, "area": e.area, "x": e.x, "y": e.y, "day": e.day, "year": e.year, "at": e.at });
        json!({ "entries": self.entries.iter().map(entry).collect::<Vec<_>>(), "centuries": self.centuries })
    }

    fn shorten(&mut self) {
        self.entries.drain(..self.entries.len().saturating_sub(JOURNAL_MOST as usize));
    }

    /// Reads one snapshot of work RAM with a party on a map. A message is kept when it differs from the one seen
    /// last. The same message on the same square as the latest line is not kept twice, because after a restart the
    /// last message is still in the game's buffer.
    pub fn observe(&mut self, ram: &[u8], now: u64) {
        let date = calendar_of(ram);
        if let Some((_, year)) = date {
            self.changed |= self.centuries.insert(year / 100);
        }
        let text = message_of(ram);
        if text == self.last {
            return;
        }
        self.last.clone_from(&text);
        let (day, year) = date.unwrap_or((0, 0));
        let new = JournalEntry { text, area: area_of(ram), x: ram.u8(X), y: ram.u8(Y), day, year, at: now as i64 };
        let place = |e: &JournalEntry| (e.area, e.x, e.y);
        if new.text.is_empty() || self.entries.last().is_some_and(|e| e.text == new.text && place(e) == place(&new)) {
            return;
        }
        self.entries.push(new);
        self.shorten();
        self.changed = true;
    }

    /// True when a line was kept on this square.
    pub fn shown_at(&self, area: i32, x: i32, y: i32) -> bool {
        self.entries.iter().any(|e| (e.area, e.x, e.y) == (area, x, y))
    }
}

pub struct JournalFilters {
    pub value: &'static str,
    pub label: &'static str,
}
pub static JOURNAL_FILTERS: &[JournalFilters] = &[
    JournalFilters { value: "all", label: "All" },
    JournalFilters { value: "area", label: "This area" },
];
pub fn journal_filter(text: Option<&str>) -> &'static str {
    if text == Some("area") { "area" } else { "all" }
}

#[derive(Clone, Debug, PartialEq)]
pub struct JournalLine {
    pub text: String,
    /// "Sector C2, 7,4"
    pub r#where: String,
    /// "Day 1, 900", or "".
    pub when: String,
}
say::fields!(JournalLine { text, r#where, when });

#[derive(Clone, Debug, PartialEq)]
pub struct JournalView {
    pub filter: &'static str,
    pub search: String,
    /// Lines kept in all.
    pub total: usize,
    /// Lines that match, before the cut to `JOURNAL_SHOWN`.
    pub matched: usize,
    /// How many of those are newer than the first in `lines`.
    pub from: usize,
    /// Newest first.
    pub lines: Vec<JournalLine>,
}
say::fields!(JournalView { filter, search, total, matched, lines });

/// The most lines a view carries.
pub const JOURNAL_SHOWN: usize = 150;

fn line_of(e: &JournalEntry) -> JournalLine {
    JournalLine {
        text: e.text.clone(),
        r#where: format!("{}, {},{}", place_name(e.area), e.x, e.y),
        when: if e.year != 0 { format!("Day {}, {}", e.day, e.year) } else { String::new() },
    }
}

/// The journal, newest first: all of it or this area's, and only lines with the searched words (text or place), without
/// the first `from` of them. If there are not so many, the last ones are shown.
pub fn journal_view(journal: &Journal, filter: &'static str, search: &str, area: Option<i32>, from: usize) -> JournalView {
    let wanted = search.to_lowercase();
    let words: Vec<_> = wanted.split_whitespace().collect();
    let matches = |e: &&JournalEntry| {
        let hay = || format!("{} {}", e.text, place_name(e.area)).to_lowercase();
        (filter != "area" || Some(e.area) == area) && (words.is_empty() || words.iter().all(|w| hay().contains(w)))
    };
    let found: Vec<_> = journal.entries.iter().rev().filter(matches).collect();
    let from = from.min(found.len().saturating_sub(1) / JOURNAL_SHOWN * JOURNAL_SHOWN);
    let lines = found[from..].iter().take(JOURNAL_SHOWN).map(|e| line_of(e)).collect();
    JournalView { filter, search: search.into(), total: journal.entries.len(), matched: found.len(), from, lines }
}

/// A member when the player last played.
#[derive(Clone, Debug, PartialEq)]
pub struct LastMember {
    pub name: String,
    pub hp: i32,
    pub hp_max: i32,
    pub condition: String,
    pub age: i32,
}

/// Where the party was when the player last played: kept about once a minute.
#[derive(Clone, Debug, PartialEq)]
pub struct LastTime {
    pub at: i64,
    pub area: i32,
    pub x: i32,
    pub y: i32,
    pub day: i32,
    pub year: i32,
    pub party: Vec<LastMember>,
}

impl LastTime {
    /// The record from a snapshot with a party on a map, or None.
    pub fn of(ram: &[u8], party: &[MemberView], now: u64) -> Option<Self> {
        let (day, year) = calendar_of(ram).unwrap_or((0, 0));
        let member = |m: &MemberView| LastMember {
            name: m.name.clone(),
            hp: m.hp,
            hp_max: m.hp_max,
            condition: m.condition.clone(),
            age: m.age,
        };
        (!party.is_empty() && on_map(ram)).then(|| LastTime {
            at: now as i64,
            area: area_of(ram),
            x: ram.u8(X),
            y: ram.u8(Y),
            day,
            year,
            party: party.iter().map(member).collect(),
        })
    }

    /// A kept record read back, or None when it is not the right shape.
    pub fn from(saved: &Value) -> Option<Self> {
        let number = |v: &Value, name: &str| whole(&v[name]).unwrap_or(0);
        let member = |m: &Value| {
            Some(LastMember {
                name: m["name"].as_str()?.into(),
                hp: number(m, "hp"),
                hp_max: number(m, "hpMax"),
                condition: m["condition"].as_str().unwrap_or("Good").into(),
                age: number(m, "age"),
            })
        };
        Some(LastTime {
            at: time(&saved["at"])?,
            area: whole(&saved["area"])?,
            x: whole(&saved["x"])?,
            y: whole(&saved["y"])?,
            day: number(saved, "day"),
            year: number(saved, "year"),
            party: saved["party"].as_array()?.iter().filter_map(member).collect(),
        })
    }

    pub fn save(&self) -> Value {
        let member = |m: &LastMember| json!({ "name": m.name, "hp": m.hp, "hpMax": m.hp_max, "condition": m.condition, "age": m.age });
        json!({
            "at": self.at, "area": self.area, "x": self.x, "y": self.y, "day": self.day, "year": self.year,
            "party": self.party.iter().map(member).collect::<Vec<_>>(),
        })
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct RecapView {
    pub on: bool,
    /// Which absence it is about (the time it began), so a page can remember it was closed.
    pub id: i64,
    /// "3 hours", "2 days"
    pub away: String,
    pub r#where: String,
    pub when: String,
    /// One line per member hurt or not in good condition.
    pub hurt: Vec<String>,
    /// One line per member at the old-age warning or past it.
    pub old: Vec<String>,
    /// The last few journal lines, oldest first.
    pub lines: Vec<JournalLine>,
}
say::fields!(RecapView { on, id, away, r#where, when, hurt, old, lines });

/// The time away in words, such as "3 hours".
pub fn away_text(ms: i64) -> String {
    let hours = ms as f64 / 3_600_000.0;
    if hours < 1.5 {
        return "about an hour".into();
    }
    if hours < 36.0 {
        return format!("{} hours", hours.round());
    }
    let days = (hours / 24.0).round();
    let weeks = (days / 7.0).round();
    if days < 14.0 {
        format!("{days} days")
    } else if weeks < 9.0 {
        format!("{weeks} weeks")
    } else {
        format!("{} months", (days / 30.0).round())
    }
}

/// The "Last time" card, when the player has been away an hour or more; empty otherwise.
pub fn recap_view(last: Option<&LastTime>, journal: &Journal, now: u64) -> RecapView {
    let Some(last) = last.filter(|l| now as i64 - l.at >= AWAY_MS as i64) else { return RecapView::default() };
    let hurt = |m: &LastMember| {
        let ails = if m.condition == "Good" { String::new() } else { format!("{}, ", m.condition) };
        let hurt = m.condition != "Good" || m.hp < m.hp_max;
        hurt.then(|| format!("{}: {ails}{} of {} hit points", m.name, m.hp, m.hp_max))
    };
    RecapView {
        on: true,
        id: last.at,
        away: away_text(now as i64 - last.at),
        r#where: format!("{}, square {}, {}", place_name(last.area), last.x, last.y),
        when: if last.year != 0 { format!("Day {}, year {}", last.day, last.year) } else { String::new() },
        hurt: last.party.iter().filter_map(hurt).collect(),
        old: last.party.iter().filter(|m| m.age >= AGE_WARN).map(|m| format!("{} is {}", m.name, m.age)).collect(),
        lines: journal.entries[journal.entries.len().saturating_sub(4)..].iter().map(line_of).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_line_of_the_journal_can_be_shown() {
        let entries: Vec<Value> = (0..400).map(|n| json!({ "text": format!("line {n}"), "area": 0, "x": 1, "y": 1 })).collect();
        let mut journal = Journal::default();
        journal.load(&json!({ "entries": entries }));
        let (mut from, mut read) = (0, vec![]);
        loop {
            let v = journal_view(&journal, "all", "", None, from);
            read.extend(v.lines.iter().map(|l| l.text.clone()));
            from = v.from + v.lines.len();
            if from == v.matched {
                break;
            }
        }
        assert_eq!(read, (0..400).rev().map(|n| format!("line {n}")).collect::<Vec<_>>());
        // Fewer lines match than were passed over.
        assert_eq!(journal_view(&journal, "all", "399", None, 300).lines.len(), 1);
    }
}
