// SPDX-License-Identifier: GPL-3.0-only
//! The Choose page: every ride, shop, stall and member of staff compared. The game's own menu pointer leads; a tab or a
//! line the player taps holds until that moves again.

use super::{Ask, P};
use crate::guide::{fair_ticket, Guide, ShopOffer};
use crate::tables::{AMOUNTS, EXTRAS};
use mdpages::ui::{thousands, when};
use mdpages::Act;

pub const SHEET: &str = "
.tp .tabs { flex: none; display: flex; gap: calc(var(--mm) * 1.5); }
.tp .tabs button { flex: 1; min-height: calc(var(--mm) * 12); }
.tp .tabs button.on { background: #f6ce67; color: #101820; }
.tp .list { flex: 0 1 auto; min-height: calc(var(--mm) * 24); overflow: auto; border-bottom: 2px solid #808890; }
.tp .line { display: grid; column-gap: calc(var(--mm) * 1.2); align-items: center; text-align: end; min-height: calc(var(--mm) * 7); border-bottom: 1px solid #555f68; }
.tp .line .first { text-align: start; white-space: nowrap; overflow: hidden; }
.tp .line.heads { flex: none; border-bottom: 2px solid #808890; }
.tp .line.on { background: #f6ce67; color: #101820; }
.tp .line.on .good, .tp .line.on .bad { color: #101820; }
.tp .line.rides { grid-template-columns: 3fr 1.5fr 0.9fr 1.3fr 1.3fr 1.5fr; }
.tp .line.staff { grid-template-columns: 3fr 1.5fr 1.8fr 1.3fr; }
.tp .line.shops { grid-template-columns: 3fr 1.5fr 1.3fr 1.3fr 1.4fr; }
.tp .line.stalls { grid-template-columns: 3fr 1.5fr 1.3fr 1.3fr 1.4fr; }
.tp .line.prices { grid-template-columns: 2.6fr 1fr 1.2fr 1.8fr 1fr; }
.tp .line.games { grid-template-columns: 2.6fr 1fr 1.2fr 1.8fr; }
.tp .more { flex: none; display: flex; flex-direction: column; gap: var(--mm); }
";

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum List {
    #[default]
    Rides,
    Shops,
    Stalls,
    Staff,
}

const LISTS: [(List, &str); 4] = [(List::Rides, "Rides"), (List::Shops, "Shops"), (List::Stalls, "Stalls"), (List::Staff, "Staff")];
/// The order the game lists its staff in.
const STAFF_ORDER: [usize; 4] = [2, 0, 1, 3];

/// The list and the line chosen.
#[derive(Default)]
pub struct Choice {
    pub list: List,
    pub pick: Option<i32>,
    /// What the game's menu had under the hand when it was looked at last.
    seen: Option<(&'static str, i32, bool)>,
}

impl Choice {
    pub fn follow(&mut self, guide: Option<&Guide>) {
        let Some(g) = guide else { return };
        let seen = g.menu.as_ref().map(|m| (m.list, m.on, m.set));
        if let Some((list, on, _)) = seen.filter(|_| seen != self.seen) {
            self.list = match list {
                "rides" => List::Rides,
                "staff" => List::Staff,
                _ if g.shop_offers.iter().any(|s| s.kind == on && s.pull.is_some()) => List::Stalls,
                _ => List::Shops,
            };
            self.pick = Some(on);
        }
        self.seen = seen;
    }
}

/// A cell of a line: its words and their class.
type Cell = (String, &'static str);

fn plain(words: impl Into<String>) -> Cell {
    (words.into(), "")
}

fn cells(p: &mut P, cells: &[Cell]) {
    for (n, (words, tone)) in cells.iter().enumerate() {
        p.say("span", &[when(n == 0, "first"), tone], words);
    }
}

fn line(p: &mut P, columns: &str, chosen: bool, all: &[Cell]) {
    p.el("div", &["line", columns, when(chosen, "on")], |p| cells(p, all));
}

fn heads(p: &mut P, columns: &str, names: &[&str]) {
    let all: Vec<Cell> = names.iter().map(|&n| plain(n)).collect();
    p.el("div", &["line", "heads", columns], |p| cells(p, &all));
}

fn say(p: &mut P, words: &str) {
    p.say("div", &[], words);
}

fn left(p: &mut P, g: &Guide, cost: i64) {
    let rest = g.cash - cost;
    if rest < 0 {
        p.say("div", &["bad"], &format!("Costs {}. You are {} short.", thousands(cost), thousands(-rest)));
    } else {
        say(p, &format!("Costs {}, leaves {}.", thousands(cost), thousands(rest)));
    }
}

fn plural(n: i64, one: &str) -> String {
    format!("{} {one}{}", thousands(n), if n == 1 { "" } else { "s" })
}

fn buyers(g: &Guide, s: &ShopOffer, price: i32) -> i64 {
    g.visitors.iter().filter(|v| s.sells_to(v, price, g.bear)).count() as i64
}

/// The price at which the visitors here now would bring in most, trying each in turn.
fn best_price(g: &Guide, s: &ShopOffer) -> i32 {
    let (mut best, mut most) = (s.price, 0);
    for price in 1..=999 {
        let each = i64::from(s.earns_at(price, g.people));
        if each > 0 && each * buyers(g, s, price) > most {
            (best, most) = (price, each * buyers(g, s, price));
        }
    }
    best
}

fn prices(p: &mut P, g: &Guide, s: &ShopOffer) {
    let kind = s.pull.is_none();
    let easy = s.stock * 5 / 4;
    let mut rows = vec![("Now", s.price)];
    if kind && easy != s.price {
        rows.push(("No grumbling", easy));
    }
    if g.visitors.len() > 3 {
        let best = best_price(g, s);
        if best != s.price {
            rows.push(("Most money", best));
        }
    }
    let columns = if kind { "prices" } else { "games" };
    let mut names = vec!["Price", "", "Earns", if kind { "Would buy" } else { "Would play" }];
    names.extend(kind.then_some("Mood"));
    heads(p, columns, &names);
    for (name, price) in rows {
        let each = s.earns_at(price, g.people);
        let who = if g.visitors.is_empty() {
            "-".into()
        } else {
            format!("{} of {}", buyers(g, s, price), g.visitors.len())
        };
        let mut all = vec![plain(name), plain(thousands(price)), (thousands(each), if each > 0 { "good" } else { "bad" }), plain(who)];
        if kind {
            let mood = s.mood_at(price);
            let words = if mood > 0 { format!("+{mood}") } else { mood.to_string() };
            all.push((words, when(mood < 0, "bad")));
        }
        line(p, columns, false, &all);
    }
}

fn shop_words(p: &mut P, g: &Guide, s: &ShopOffer) {
    let setting = g.menu.as_ref().is_some_and(|m| m.set);
    if !setting {
        left(p, g, s.cost);
    }
    if s.pull.is_some() {
        let prize = thousands(i64::from(s.stock) * i64::from(g.people));
        if s.earns > 0 {
            say(p, &format!("Set at {}% to win. From {}% on it loses money: a prize costs you {prize}.", s.chance, s.even));
        } else {
            let words = format!(
                "At {}% to win it loses money: a prize costs you {prize}. Set the chance under {}%.",
                s.chance, s.even
            );
            p.say("div", &["bad"], &words);
        }
    } else {
        let fills: Vec<String> = [("food", s.food), ("drink", s.drink)]
            .iter()
            .filter(|(_, n)| *n > 0)
            .map(|(what, n)| format!("{what} {n}"))
            .collect();
        let lacks = if s.drink < 0 {
            " Makes them thirsty."
        } else if s.food < 0 {
            " Makes them hungry."
        } else {
            ""
        };
        if fills.is_empty() {
            say(p, "A present: each visitor buys one of a kind, hungry or not.");
        } else {
            say(p, &format!("Fills them: {}.{lacks}", fills.join(", ")));
        }
    }
    if !setting && s.earns > 0 {
        let customers = (s.cost + i64::from(s.earns) - 1) / i64::from(s.earns);
        say(p, &format!("Paid back after {}. No monthly cost.", plural(customers, "customer")));
    }
    prices(p, g, s);
    if let Some(extra) = &s.extra {
        if let Some((_, words)) = EXTRAS.iter().find(|e| e.0 == extra.name) {
            let amount = AMOUNTS.get(extra.amount as usize).unwrap_or(&"?");
            say(p, &format!("{words} Now: {amount}."));
        }
    }
}

fn staff_words(p: &mut P, g: &Guide, kind: usize) {
    let one = &g.staff[kind];
    let total = g.money.wages;
    left(p, g, one.hire.into());
    match kind {
        0 => say(p, &format!("Each visitor they meet gains {} mood and is less tired. Those already above {} are passed by.", (one.wage >> 1) + 16, g.mood.happy)),
        1 => {
            say(p, "Goes to a ride by themselves once its wear is above 95 and mends it to as good as new. The ride stands still meanwhile.");
            say(p, "One can only be at one ride: with many, hire more.");
        }
        2 => say(p, "Sweeps litter off the paths and cleans the toilets. Both cost visitors mood every time they pass."),
        _ => say(p, "Turns out thugs, who take a quarter of a visitor's money and whatever they carry. None come before January 1999."),
    }
    say(p, &format!("Wages of all staff: {} a month, then {}.", thousands(total), thousands(total + i64::from(one.wage))));
}

pub fn choose(p: &mut P, g: &Guide, choice: &Choice) {
    let list = choice.list;
    let kinds: Vec<i32> = match list {
        List::Rides => g.ride_offers.iter().map(|o| o.kind).collect(),
        List::Staff => STAFF_ORDER.iter().map(|&k| g.staff[k].kind).collect(),
        _ => g.shop_offers.iter().filter(|s| s.pull.is_some() == (list == List::Stalls)).map(|s| s.kind).collect(),
    };
    let pick = choice.pick.filter(|k| kinds.contains(k)).or_else(|| kinds.first().copied());
    p.el("div", &["tp", "column"], |p| {
        p.el("div", &["tabs"], |p| {
            for (id, name) in LISTS {
                p.button(&[when(id == list, "on")], Act::Do(Ask::List(id)), |p| p.text(name));
            }
        });
        let Some(pick) = pick else { return say(p, "Nothing of this kind to buy yet. Research brings more.") };
        let row = |p: &mut P, columns: &str, kind: i32, all: &[Cell]| {
            p.press("div", &["line", columns, when(kind == pick, "on")], Act::Do(Ask::Pick(kind)), |p| cells(p, all));
        };
        let dear = |cost: i64| (thousands(cost), when(cost > g.cash, "bad"));
        match list {
            List::Rides => {
                heads(p, "rides", &["Ride", "Cost", "Fun", "Holds", "Turns", "Ticket"]);
                p.el("div", &["list"], |p| {
                    for o in &g.ride_offers {
                        let [fun, holds, turns] = [o.fun, o.holds, o.turns].map(|n| plain(n.to_string()));
                        row(p, "rides", o.kind, &[plain(o.name), dear(o.cost), fun, holds, turns, plain(thousands(o.fair))]);
                    }
                });
                let Some(o) = g.ride_offers.iter().find(|r| r.kind == pick) else { return };
                p.el("div", &["more"], |p| {
                    left(p, g, o.cost);
                    let now = fair_ticket(&g.gate, 0);
                    p.say("div", &["good"], &format!("A fair ticket goes from {} to {}.", thousands(now), thousands(o.fair)));
                    say(p, &format!("Takes {} at a time. Blows up in {} if no mechanic mends it. No monthly cost.", o.holds, plural(o.turns.into(), "turn")));
                    if o.owned > 0 {
                        let words = format!("You have {}. One more of the same adds only {} fun, not {}.", o.owned, o.fun / (o.owned + 1), o.fun);
                        p.say("div", &["bad"], &words);
                    }
                });
            }
            List::Staff => {
                heads(p, "staff", &["Staff", "Hire", "A month", "Yours"]);
                p.el("div", &["list"], |p| {
                    for o in STAFF_ORDER.map(|k| &g.staff[k]) {
                        row(p, "staff", o.kind, &[plain(o.name), dear(o.hire.into()), plain(thousands(o.wage)), plain(o.have.to_string())]);
                    }
                });
                p.el("div", &["more"], |p| staff_words(p, g, pick as usize));
            }
            List::Shops | List::Stalls => {
                let stalls = list == List::Stalls;
                let columns = if stalls { "stalls" } else { "shops" };
                let first = if stalls { "Stall" } else { "Shop" };
                heads(p, columns, &[first, "Cost", if stalls { "Wins" } else { "Buys" }, "Price", "Earns"]);
                p.el("div", &["list"], |p| {
                    for s in g.shop_offers.iter().filter(|s| s.pull.is_some() == stalls) {
                        let second = if stalls { format!("{}%", s.chance) } else { thousands(s.stock) };
                        let earns = (thousands(s.earns), if s.earns > 0 { "good" } else { "bad" });
                        row(p, columns, s.kind, &[plain(s.name), dear(s.cost), plain(second), plain(thousands(s.price)), earns]);
                    }
                });
                if let Some(s) = g.shop_offers.iter().find(|s| s.kind == pick) {
                    p.el("div", &["more"], |p| shop_words(p, g, s));
                }
            }
        }
    });
}
