// SPDX-License-Identifier: GPL-3.0-only
//! What a choice in the game's menus would change: a table of figures now and after, with the answer in a line.

use crate::kit::*;
use mdpages::beside::{Helper, Note, Rect};
use shared::comparetable::{CompareCell, CompareRow, CompareTable};

/// A figure that changes, in a word, for a small box beside the game's list. By 0: the words alone.
#[derive(Clone, Debug, PartialEq)]
pub struct Brief {
    pub text: String,
    pub by: i32,
}
say::fields!(Brief { text, by });

/// In pixels of the console's picture.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Box {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}
say::fields!(Box { x, y, width, height });

/// The line under the game's cursor, and its whole list.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ListPlace {
    pub row: Box,
    pub list: Box,
}
say::fields!(ListPlace { row, list });

impl ListPlace {
    fn new(row: usize, count: usize, x: i32, width: i32) -> ListPlace {
        let (row, count) = (row as i32, count as i32);
        ListPlace {
            row: Box { x: x + 8, y: 28 + 16 * row, width: width - 16, height: 16 },
            list: Box { x, y: 16, width, height: 16 * count + 24 },
        }
    }

    pub fn stock(row: usize, count: usize) -> ListPlace {
        ListPlace::new(row, count, 80, 208)
    }

    /// Of any list of what the hero holds.
    pub fn bag(row: usize, count: usize) -> ListPlace {
        ListPlace::new(row, count, 120, 176)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Buy,
    Sell,
    Equip,
    Use,
    Cast,
    Ready,
    Drop,
    Found,
    Level,
    Rest,
    Church,
    /// At a counter with nothing under the cursor.
    Idle,
}

impl say::Say for Kind {
    fn say(&self, at: &str, out: &mut String) {
        format!("{self:?}").to_lowercase().say(at, out);
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Offer {
    pub kind: Kind,
    pub table: CompareTable,
    pub brief: Vec<Brief>,
    pub place: Option<ListPlace>,
}

impl say::Say for Offer {
    fn say(&self, at: &str, out: &mut String) {
        let mut fields = self.table.fields();
        fields.extend([("kind".into(), &self.kind as &dyn say::Say), ("brief".into(), &self.brief), ("place".into(), &self.place)]);
        say::named(fields, at, out);
    }
}

/// The part of an offer that says what it does.
#[derive(Clone, Default)]
pub struct Answer {
    pub verdict: String,
    /// Good news above 0, bad below.
    pub tone: i32,
    pub notes: Vec<String>,
    pub rows: Vec<CompareRow>,
    pub heads: Vec<String>,
    pub brief: Vec<Brief>,
}

impl Answer {
    pub fn new(verdict: impl Into<String>, tone: i32) -> Answer {
        Answer { verdict: verdict.into(), tone, ..Answer::default() }
    }

    pub fn note(mut self, note: impl Into<String>) -> Answer {
        self.notes.push(note.into());
        self
    }

    pub fn notes(self, notes: Vec<String>) -> Answer {
        Answer { notes, ..self }
    }

    pub fn rows(self, rows: Vec<CompareRow>, heads: [&str; 2]) -> Answer {
        Answer { rows, heads: heads.map(String::from).to_vec(), ..self }
    }

    /// Another verdict, with nothing for the small box but that.
    pub fn instead(self, verdict: impl Into<String>, tone: i32) -> Answer {
        Answer { verdict: verdict.into(), tone, brief: Vec::new(), ..self }
    }

    pub fn offer(self, kind: Kind, title: &str, sub: impl Into<String>) -> Offer {
        Offer {
            kind,
            table: CompareTable {
                title: title.into(),
                sub: sub.into(),
                layout: "one",
                heads: self.heads,
                rows: self.rows,
                verdict: self.verdict,
                tone: self.tone,
                notes: self.notes,
                ..CompareTable::default()
            },
            brief: self.brief,
            place: None,
        }
    }
}

impl Offer {
    /// What it costs, and what is left.
    pub fn costs(mut self, ram: &[u8], amount: i64) -> Offer {
        let left = kims(ram) - amount;
        self.table.price = format!("{} kims", n(amount));
        self.table.purse = if left < 0 { format!("{} short", n(-left)) } else { format!("{} left", n(left)) };
        self.table.short = left < 0;
        self
    }

    /// What a shop pays for it. The purse holds six figures.
    pub fn pays(mut self, ram: &[u8], amount: i64) -> Offer {
        self.table.price = format!("+{} kims", n(amount));
        self.table.purse = format!("{} then", n((kims(ram) + amount).min(999_999)));
        self
    }

    /// Shows the purse alone.
    pub fn purse(mut self, ram: &[u8]) -> Offer {
        self.table.price = format!("{} kims", n(kims(ram)));
        self
    }

    pub fn at(self, place: ListPlace) -> Offer {
        Offer { place: Some(place), ..self }
    }

    /// For the small box beside the list: the figures that change, or else the answer.
    pub fn helper(&self) -> Option<Helper> {
        let rect = |b: Box| Rect::new(b.x, b.y, b.width, b.height);
        let ListPlace { row, list } = self.place?;
        let figure = |b: &Brief| {
            let by = Note { text: format!("{:+}", b.by), dir: b.by.signum(), arrow: true };
            (b.text.clone(), if b.by != 0 { vec![by] } else { Vec::new() })
        };
        let mut lines = if self.brief.iter().any(|b| b.by != 0) {
            self.brief.iter().map(figure).collect()
        } else {
            vec![(self.table.verdict.clone(), Vec::new())]
        };
        if self.table.short {
            lines.push((self.table.purse.clone(), Vec::new()));
        }
        // The purse and the menus at the left, the talk, and Yes or No.
        let windows = [Rect::new(0, 16, 128, 152), Rect::new(32, 152, 256, 72), Rect::new(224, 104, 60, 56)];
        Some(Helper { row: rect(row), clear: [rect(list)].into_iter().chain(windows).collect(), lines })
    }
}

pub const NOW: [&str; 2] = ["Now", "After"];

pub fn figure(now: i32, after: i32) -> CompareCell {
    cell(n(now), n(after), (after - now).signum())
}

pub fn cell(now: impl Into<String>, after: impl Into<String>, dir: i32) -> CompareCell {
    CompareCell { now: now.into(), after: after.into(), dir, plain: None }
}

/// `what`: smaller words under the label, or none.
pub fn row(label: impl Into<String>, what: &str, cells: Vec<CompareCell>) -> CompareRow {
    CompareRow { label: label.into(), what: Some(what.to_string()).filter(|w| !w.is_empty()), cells, on: None }
}

pub fn more(by: i32) -> &'static str {
    if by > 0 { "more" } else { "less" }
}
