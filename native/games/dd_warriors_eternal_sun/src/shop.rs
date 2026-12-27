// SPDX-License-Identifier: GPL-3.0-only
//! What the Shop page says: from the keeper's first word what the shop sells and who gains from each thing, and with the
//! hand on a thing one large before-and-after table. It lays out what `compare` knows, and leaves out the words that the
//! page says elsewhere, so that the letters stay large.

use crate::compare::{list, Card, Front, Offer};
use shared::comparetable::{CompareCell, CompareRow, CompareTable};

#[derive(Clone, Debug, PartialEq)]
pub struct ShopTable {
    /// "buy", "sell" or "list".
    pub kind: &'static str,
    pub table: CompareTable,
}

impl say::Say for ShopTable {
    fn say(&self, at: &str, out: &mut String) {
        let mut fields = self.table.fields();
        fields.push(("kind".into(), &self.kind));
        say::named(fields, at, out);
    }
}

/// The columns, in this order, of the figures the card's rows show.
const HEADS: [&str; 3] = ["AC", "To hit", "Damage"];

/// The card's note, as short as a cell of the table takes it.
fn brief(note: &str) -> &str {
    match note {
        "Cannot use it" => "Cannot use",
        "Hits from a distance" => "From afar",
        "For the hand" => "By hand",
        // As the weapon in hand, whatever its name.
        _ if note.starts_with("Same as ") => "Same",
        _ => note,
    }
}

/// A counter's card as the page's table; none for a card that is no shop's.
pub fn shop_table(card: &Card) -> Option<ShopTable> {
    let (Some(price), Some(gold)) = (card.price, card.gold) else { return None };
    let heads: Vec<&str> = HEADS.into_iter().filter(|h| card.rows.iter().any(|r| r.figures.iter().any(|f| f.label == *h))).collect();
    let heads = if heads.is_empty() { vec![""] } else { heads };
    let selling = card.kind == "sell";
    let cost = i64::from(price);
    let short = !selling && cost > gold;
    let row = |r: &crate::compare::CardRow| {
        let cell = |h: &&str| {
            r.figures.iter().find(|f| f.label == *h).map_or(CompareCell::default(), |f| CompareCell {
                now: if f.now == "-" { String::new() } else { f.now.clone() },
                after: if f.after == "-" { "None".into() } else { f.after.clone() },
                dir: f.better.map_or(0, |better| if better { 1 } else { -1 }),
                plain: None,
            })
        };
        let mut cells: Vec<CompareCell> = heads.iter().map(cell).collect();
        // A row with no figures says why in the place of the figures; one with figures keeps to them.
        if let Some(last) = cells.last_mut().filter(|_| r.figures.is_empty() && !r.note.is_empty()) {
            *last = CompareCell { after: brief(&r.note).into(), ..CompareCell::default() };
        }
        CompareRow { label: r.name.clone(), cells, ..CompareRow::default() }
    };
    // The price and the gold stand in the heading, so the answer leaves its sentence on the cost out.
    let answer = card.lines.first().map_or("", |l| l);
    let verdict = if selling { answer } else { answer.split(" It costs ").next().unwrap_or("") };
    let tone = if verdict.starts_with("Best for") || verdict.contains(" gain alike") {
        1
    } else if verdict.starts_with("It harms") || verdict.starts_with("Nobody") {
        -1
    } else {
        0
    };
    let table = CompareTable {
        title: card.item.clone(),
        sub: if selling { "Selling".into() } else { card.place.clone() },
        price: match (selling, price) {
            (true, 0) => "Not bought here".into(),
            (true, _) => format!("Sells for {price}"),
            _ => format!("{price} gold"),
        },
        purse: if short {
            format!("{} gold short", cost - gold)
        } else {
            format!("Gold {gold} to {}", if selling { gold + cost } else { gold - cost })
        },
        short,
        layout: "many",
        rows: card.rows.iter().map(row).collect(),
        heads: heads.into_iter().map(String::from).collect(),
        verdict: verdict.into(),
        tone,
        // The shop's later stock is said on its first page.
        notes: card.lines.iter().skip(1).filter(|n| !n.starts_with("When ")).cloned().collect(),
    };
    Some(ShopTable { kind: card.kind, table })
}

/// How many things the page holds with the names of who gains under each, and how many on one line each.
const WITH_NAMES: usize = 4;
const ON_LINES: usize = 6;
/// About how many letters of Size 5 the page is wide.
const LETTERS: usize = 28;

/// The first `n` of them, those somebody gains from before the rest, in the shop's own order.
fn first(all: &[Offer], n: usize) -> Vec<&Offer> {
    let mut order: Vec<usize> = (0..all.len()).collect();
    order.sort_by_key(|&i| all[i].gains.is_empty());
    order.truncate(n);
    order.sort();
    order.into_iter().map(|i| &all[i]).collect()
}

/// Who gains, in a cell.
fn gainers(o: &Offer) -> String {
    match &o.gains[..] {
        [] if o.measured => "No gain".into(),
        [] => String::new(),
        [one] => one.clone(),
        [one, more @ ..] => format!("{one} +{}", more.len()),
    }
}

/// The shop's first page: what it sells, what each costs, who gains, and what the party can pay for. Of a long list only
/// some are shown, and how many more there are: the letters stay large, and the rest is a press away on the game's own
/// grid.
pub fn front_table(front: &Front) -> Option<ShopTable> {
    let all = &front.offers;
    if all.is_empty() {
        return None;
    }
    let mut offers = first(all, ON_LINES);
    let widest = |of: fn(&Offer) -> String| offers.iter().map(|o| of(o).chars().count()).max().unwrap_or(0);
    let wide = widest(|o| o.item.clone()) + widest(|o| o.price.to_string()) + widest(gainers) + 5;
    let lines = all.len() > WITH_NAMES && wide <= LETTERS;
    if !lines {
        offers = first(all, WITH_NAMES);
    }
    let payable = offers.iter().filter(|o| o.pays).count();
    let rest = all.len() - offers.len();
    let row = |o: &&Offer| {
        let price = CompareCell { after: o.price.to_string(), dir: if o.pays { 0 } else { -1 }, plain: Some(true), ..CompareCell::default() };
        if lines {
            let who = CompareCell { after: gainers(o), ..CompareCell::default() };
            return CompareRow { label: o.item.clone(), cells: vec![price, who], ..CompareRow::default() };
        }
        let what = match &o.gains[..] {
            [] => o.measured.then(|| "No gain".into()),
            gains => Some(format!("Better for {}", list(&gains.iter().map(|g| &**g).collect::<Vec<_>>()))),
        };
        CompareRow { label: o.item.clone(), what, cells: vec![price], on: None }
    };
    // The least useful line, so it is only said where the page has room to spare.
    let later = front.later.as_ref().filter(|_| !lines && offers.len() < WITH_NAMES);
    let table = CompareTable {
        title: front.place.clone(),
        sub: "Buy: point at one to compare".into(),
        price: format!("Gold {}", front.gold),
        purse: String::new(),
        short: false,
        layout: "many",
        heads: if lines { vec!["Gold".into(), "Better for".into()] } else { vec!["Gold".into()] },
        rows: offers.iter().map(row).collect(),
        // One short line, so that it never takes a second one from the rows.
        verdict: match payable {
            _ if rest > 0 => format!("And {rest} more on the grid."),
            0 => "Not enough gold for any.".into(),
            n if n == offers.len() => "Gold enough for any.".into(),
            _ => "Red: not enough gold.".into(),
        },
        tone: 0,
        notes: later.map(|l| format!("Level {} adds {}.", l.level, l.adds)).into_iter().collect(),
    };
    Some(ShopTable { kind: "list", table })
}
