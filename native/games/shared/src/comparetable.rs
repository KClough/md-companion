// SPDX-License-Identifier: GPL-3.0-only
//! A before-and-after table, for example for gear in a shop: a row for each value or for each member, what gets better or
//! worse, and a verdict. The game says what to compare; `mdpages::compare` lays it out and draws it.

use mdpages::compare::{Cell, Row, Table};

/// One value, before and after.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct CompareCell {
    /// Empty when there is nothing to compare with.
    pub now: String,
    pub after: String,
    /// 1 better, -1 worse, 0 the same.
    pub dir: i32,
    /// The colour of a gain or a loss without its arrow, as for a price the player cannot pay.
    pub plain: Option<bool>,
}
say::fields!(CompareCell { now, after, dir, plain });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct CompareRow {
    pub label: String,
    /// A smaller line under the label.
    pub what: Option<String>,
    pub cells: Vec<CompareCell>,
    /// The line the game's cursor is on.
    pub on: Option<bool>,
}
say::fields!(CompareRow { label, what, cells, on });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct CompareTable {
    pub title: String,
    pub sub: String,
    pub price: String,
    pub purse: String,
    /// The shop will refuse: the price is more than the money held, or no bag has room.
    pub short: bool,
    /// "one": a row for each value, now and after. "many": a row for each member, a column for each value.
    pub layout: &'static str,
    pub heads: Vec<String>,
    pub rows: Vec<CompareRow>,
    /// The answer, and whether it is good news (1), bad (-1) or neither.
    pub verdict: String,
    pub tone: i32,
    pub notes: Vec<String>,
}

impl CompareTable {
    /// As the pages draw it.
    pub fn table(&self) -> Table {
        let cell = |c: &CompareCell| Cell { now: c.now.clone(), after: c.after.clone(), dir: c.dir, plain: c.plain == Some(true) };
        let row = |r: &CompareRow| Row {
            label: r.label.clone(),
            what: r.what.clone().unwrap_or_default(),
            cells: r.cells.iter().map(cell).collect(),
            on: r.on == Some(true),
        };
        Table {
            title: self.title.clone(),
            sub: self.sub.clone(),
            price: self.price.clone(),
            purse: self.purse.clone(),
            short: self.short,
            many: self.layout == "many",
            heads: self.heads.clone(),
            rows: self.rows.iter().map(row).collect(),
            verdict: self.verdict.clone(),
            tone: self.tone,
            notes: self.notes.clone(),
        }
    }

    /// The fields by name, for a game that adds more of its own beside them.
    pub fn fields(&self) -> Vec<(String, &dyn say::Say)> {
        let Self { title, sub, price, purse, short, layout, heads, rows, verdict, tone, notes } = self;
        let fields: [(&str, &dyn say::Say); 11] = [
            ("title", title), ("sub", sub), ("price", price), ("purse", purse), ("short", short), ("layout", layout),
            ("heads", heads), ("rows", rows), ("verdict", verdict), ("tone", tone), ("notes", notes),
        ];
        fields.into_iter().map(|(name, field)| (name.into(), field)).collect()
    }
}

impl say::Say for CompareTable {
    fn say(&self, at: &str, out: &mut String) {
        say::named(self.fields(), at, out);
    }
}
