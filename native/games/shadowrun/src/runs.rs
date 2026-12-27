// SPDX-License-Identifier: GPL-3.0-only
//! Shadowruns: the one on offer or under way, the taxi, and a log of the runs taken with nuyen and karma over time.
//!
//! The run's record at $FFFBEC holds a type ($FFFF for none), the district and place to collect from, those to deliver to,
//! and the pay. The game writes it while the fixer names the pay, clears it when the player refuses or is paid, and does not
//! mark it when they accept: a run counts as taken once the player has left the area with it, or carries the package.

use crate::names::{district, district_or_number, place, place_or_number, DISTRICTS, WAYS_IN};
use shared::serde_json::{json, Value};
use shared::Bytes;

const RUN: i32 = 0xfbec;
/// 1 from the moment the package or the client is collected until the run ends.
const CARRYING: i32 = 0xfc1c;

pub fn is_carrying(ram: &[u8]) -> bool {
    ram.u8(CARRYING) == 1
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Run {
    pub kind: i32,
    /// District and place.
    pub from: (i32, i32),
    pub to: (i32, i32),
    pub pay: i32,
}

impl Run {
    pub fn read(ram: &[u8]) -> Option<Run> {
        let kind = ram.u16(RUN);
        let two = |at| (ram.u8(RUN + at), ram.u8(RUN + at + 1));
        (kind != 0xffff).then(|| Run { kind, from: two(2), to: two(5), pay: ram.u16(RUN + 8) })
    }

    pub fn next(&self, carrying: bool) -> (i32, i32) {
        if carrying { self.to } else { self.from }
    }

    /// Tells it from others in the log's record.
    fn key(&self) -> String {
        [self.kind, self.from.0, self.from.1, self.to.0, self.to.1, self.pay].map(|n| n.to_string()).join(".")
    }

    fn kind_name(&self) -> String {
        let name = ["Ghoul hunt", "Escort", "Delivery"].get(self.kind as usize);
        name.map_or_else(|| format!("Run of type {}", self.kind), |name| name.to_string())
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Place {
    pub district: i32,
    pub place: i32,
    pub name: String,
    pub district_name: String,
}
say::fields!(Place { district, place, name, district_name });

#[derive(Clone, Debug, PartialEq)]
pub struct RunView {
    pub on: bool,
    pub r#type: String,
    /// "offered", "taken" or "carrying".
    pub stage: &'static str,
    pub from: Place,
    pub to: Place,
    pub pay: i32,
    /// "from" or "to".
    pub next: &'static str,
    /// The next place is in the district on show.
    pub next_here: bool,
    /// On a district's street, where a taxi can be had.
    pub street: bool,
    pub area: i32,
}
say::fields!(RunView { on, r#type, stage, from, to, pay, next, next_here, street, area });

impl RunView {
    pub fn read(rom: &[u8], ram: &[u8], run: Option<Run>, taken: bool, area: i32) -> RunView {
        let Some(run) = run else {
            let nowhere = Place { district: -1, place: -1, name: String::new(), district_name: String::new() };
            return RunView {
                on: false,
                r#type: String::new(),
                stage: "offered",
                from: nowhere.clone(),
                to: nowhere,
                pay: 0,
                next: "from",
                next_here: false,
                street: false,
                area: -1,
            };
        };
        let place = |(district, n)| Place {
            district,
            place: n,
            name: place_or_number(rom, district, n),
            district_name: district_or_number(rom, district),
        };
        let carrying = is_carrying(ram);
        RunView {
            on: true,
            r#type: run.kind_name(),
            stage: if carrying { "carrying" } else if taken { "taken" } else { "offered" },
            from: place(run.from),
            to: place(run.to),
            pay: run.pay,
            next: if carrying { "to" } else { "from" },
            next_here: run.next(carrying).0 == area,
            street: (0..DISTRICTS).contains(&area),
            area,
        }
    }

    pub fn next_place(&self) -> &Place {
        if self.next == "to" { &self.to } else { &self.from }
    }
}

/// What the city map of the taxi shows, in its order: the district, the fare paid there from the first one, and a note.
static STOPS: [(i32, Option<i32>, &str); 7] = [
    (2, None, "The start. The Jump House's fixer gives small runs; the motel holds your brother's things (250)."),
    (5, Some(20), "The first ride from Redmond: shops for weapons, cyberware and magic."),
    (0, Some(20), "Roscoe the fixer; the hospital the fallen are brought to from Puyallup."),
    (3, Some(20), "Clubs and corporate offices."),
    (1, Some(40), "Dangerous: people shoot near the terminal."),
    (6, None, "The AmerIndian lands: the cabbie wants a visa first."),
    (4, Some(75), "The cabbie asks before he goes there; say yes."),
];
const SALISH: i32 = 6;

#[derive(Clone, Debug, PartialEq)]
pub struct Stop {
    pub area: i32,
    pub name: String,
    /// "here", "yes" for a ride now, "visa" where one is needed, or "later" while no taxi comes.
    pub ride: &'static str,
    pub fare: Option<i32>,
    pub visited: bool,
    pub note: &'static str,
    pub places: Vec<String>,
}
say::fields!(Stop { area, name, ride, fare, visited, note, places });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Taxi {
    /// -1 inside a building.
    pub here: i32,
    /// No taxi comes until the rent is paid.
    pub waiting: bool,
    pub stops: Vec<Stop>,
}
say::fields!(Taxi { here, waiting, stops });

impl Taxi {
    /// `rent`: the brother's rent is paid. `visa`: the player holds one.
    pub fn read(rom: &[u8], area: i32, visited: &dyn Fn(i32) -> bool, rent: bool, visa: bool) -> Taxi {
        let here = if (0..DISTRICTS).contains(&area) { area } else { -1 };
        let stop = |&(area, fare, note): &(i32, Option<i32>, &'static str)| {
            let mut places: Vec<String> = Vec::new();
            for name in (0..WAYS_IN).map(|n| place(rom, area, n)) {
                if !name.is_empty() && !places.contains(&name) {
                    places.push(name);
                }
            }
            let name = district(rom, area);
            Stop {
                area,
                name: if name.is_empty() { format!("District {area}") } else { name },
                ride: match () {
                    _ if area == here => "here",
                    _ if area == SALISH && !visa => "visa",
                    _ if !rent => "later",
                    _ => "yes",
                },
                fare,
                visited: visited(area),
                note,
                places,
            }
        };
        Taxi { here, waiting: !rent, stops: STOPS.iter().map(stop).collect() }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Logged {
    /// When it was taken, in milliseconds since 1970.
    pub at: f64,
    pub r#type: String,
    /// The place where it was offered.
    pub r#where: String,
    pub from: String,
    pub to: String,
    pub pay: i64,
    /// "open" while under way, "paid" or "unpaid".
    pub outcome: &'static str,
    pub key: String,
}
say::fields!(Logged { at, r#type, r#where, from, to, pay, outcome, key });

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Money {
    pub at: f64,
    pub nuyen: i64,
    pub karma: i64,
}
say::fields!(Money { at, nuyen, karma });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct LogView {
    pub runs: Vec<Logged>,
    pub money: Vec<Money>,
    pub taken: usize,
    pub paid: usize,
    /// Nuyen from the paid runs.
    pub earned: i64,
    /// The place whose runs paid most on average, and that average.
    pub best: String,
    pub best_pay: i64,
}
say::fields!(LogView { runs, money, taken, paid, earned, best, best_pay });

const KEEP_RUNS: usize = 300;
const KEEP_MONEY: usize = 1000;
const SHOW_RUNS: usize = 40;
const SHOW_MONEY: usize = 120;
/// Readings after a run has ended in which its pay may still arrive.
const GRACE: i32 = 40;

struct Pending {
    run: Run,
    area: i32,
    taken: bool,
    nuyen: i64,
    r#where: String,
}

/// The run that ended without pay so far: its key, the nuyen then, and the readings left.
struct Ended {
    entry: usize,
    nuyen: i64,
    left: i32,
}

/// The runs and the money, for all playthroughs together.
#[derive(Default)]
pub struct RunLog {
    runs: Vec<Logged>,
    money: Vec<Money>,
    pending: Option<Pending>,
    ended: Option<Ended>,
    begun: bool,
}

fn keep_last<T>(list: &mut Vec<T>, most: usize) -> usize {
    let gone = list.len().saturating_sub(most);
    list.drain(..gone);
    gone
}

impl RunLog {
    /// Reads the record `record` makes; what is damaged is left out.
    pub fn read(record: &Value) -> RunLog {
        let text = |v: &Value| v.as_str().unwrap_or("").to_string();
        let list = |name: &str| record[name].as_array().into_iter().flatten();
        let run = |r: &Value| {
            Some(Logged {
                key: r["key"].as_str()?.into(),
                at: r["at"].as_f64().unwrap_or(0.0),
                r#type: text(&r["type"]),
                r#where: text(&r["where"]),
                from: text(&r["from"]),
                to: text(&r["to"]),
                pay: r["pay"].as_i64().unwrap_or(0),
                outcome: ["open", "paid"].into_iter().find(|o| r["outcome"] == *o).unwrap_or("unpaid"),
            })
        };
        let sample = |m: &Value| {
            Some(Money { at: m["at"].as_f64().unwrap_or(0.0), nuyen: m["nuyen"].as_i64()?, karma: m["karma"].as_i64().unwrap_or(0) })
        };
        let mut log = RunLog { runs: list("runs").filter_map(run).collect(), money: list("money").filter_map(sample).collect(), ..RunLog::default() };
        keep_last(&mut log.runs, KEEP_RUNS);
        keep_last(&mut log.money, KEEP_MONEY);
        log
    }

    pub fn record(&self) -> Value {
        let run = |r: &Logged| {
            json!({ "at": r.at as i64, "type": r.r#type, "where": r.r#where, "from": r.from, "to": r.to, "pay": r.pay, "outcome": r.outcome, "key": r.key })
        };
        let sample = |m: &Money| json!({ "at": m.at as i64, "nuyen": m.nuyen, "karma": m.karma });
        json!({ "runs": self.runs.iter().map(run).collect::<Vec<_>>(), "money": self.money.iter().map(sample).collect::<Vec<_>>() })
    }

    pub fn forget(&mut self) {
        (self.runs, self.money, self.pending, self.ended) = (Vec::new(), Vec::new(), None, None);
    }

    /// Whether the run in the game's record is known to be taken.
    pub fn is_taken(&self) -> bool {
        self.pending.as_ref().is_some_and(|p| p.taken)
    }

    fn open_run(&self, key: &str) -> Option<usize> {
        self.runs.iter().rposition(|r| r.outcome == "open" && r.key == key)
    }

    /// One reading while a game is under way, in area `area`, which the map calls `name`. True when the record changed.
    pub fn observe(&mut self, rom: &[u8], ram: &[u8], area: i32, name: &str, (nuyen, karma): (i64, i64), now: f64) -> bool {
        let mut new = false;
        let run = Run::read(ram);
        let key = run.map_or(String::new(), |run| run.key());
        if !std::mem::replace(&mut self.begun, true) {
            // Open when the program was last left, and no longer in the game's record: an earlier save, or it ended meanwhile.
            if let Some(last) = self.runs.last_mut().filter(|r| r.outcome == "open" && r.key != key) {
                last.outcome = "unpaid";
                new = true;
            }
        }
        if self.money.last().is_none_or(|m| (m.nuyen, m.karma) != (nuyen, karma)) {
            self.money.push(Money { at: now, nuyen, karma });
            keep_last(&mut self.money, KEEP_MONEY);
            new = true;
        }
        if let Some(ended) = &mut self.ended {
            ended.left -= 1;
            // At least the run's pay: not loot or a sale.
            if nuyen - ended.nuyen >= self.runs[ended.entry].pay {
                self.runs[ended.entry].outcome = "paid";
                self.ended = None;
                new = true;
            } else if ended.left <= 0 {
                self.ended = None;
            }
        }
        if let Some(gone) = self.pending.take_if(|p| p.run.key() != key).filter(|p| p.taken) {
            if let Some(entry) = self.open_run(&gone.run.key()) {
                let paid = nuyen - gone.nuyen >= gone.run.pay.into();
                self.runs[entry].outcome = if paid { "paid" } else { "unpaid" };
                if !paid {
                    self.ended = Some(Ended { entry, nuyen, left: GRACE });
                }
                new = true;
            }
        }
        let Some(run) = run else { return new };
        // One still open in the log from an earlier play is the same run.
        let open = self.runs.last().is_some_and(|r| r.key == key && r.outcome == "open");
        let pending = self.pending.get_or_insert_with(|| Pending { run, area, taken: open, nuyen, r#where: name.into() });
        pending.nuyen = nuyen;
        if !pending.taken && (area != pending.area || is_carrying(ram)) {
            pending.taken = true;
            let place = |(district, n)| format!("{} ({})", place_or_number(rom, district, n), district_or_number(rom, district));
            self.runs.push(Logged {
                at: now,
                r#type: run.kind_name(),
                r#where: if pending.r#where.is_empty() { name.into() } else { pending.r#where.clone() },
                from: place(run.from),
                to: place(run.to),
                pay: run.pay.into(),
                outcome: "open",
                key,
            });
            let gone = keep_last(&mut self.runs, KEEP_RUNS);
            self.ended = self.ended.take().filter(|e| e.entry >= gone).map(|e| Ended { entry: e.entry - gone, ..e });
            new = true;
        }
        new
    }

    pub fn view(&self) -> LogView {
        let paid: Vec<&Logged> = self.runs.iter().filter(|r| r.outcome == "paid").collect();
        let mut by: Vec<(&str, i64, i64)> = Vec::new();
        for run in &paid {
            let place = if run.r#where.is_empty() { "a fixer" } else { &run.r#where };
            match by.iter_mut().find(|b| b.0 == place) {
                Some(b) => (b.1, b.2) = (b.1 + run.pay, b.2 + 1),
                None => by.push((place, run.pay, 1)),
            }
        }
        // The first of several with the same average.
        let (mut best, mut average) = ("", 0.0);
        for (place, sum, count) in by {
            if sum as f64 / count as f64 > average {
                (best, average) = (place, sum as f64 / count as f64);
            }
        }
        LogView {
            runs: self.runs.iter().rev().take(SHOW_RUNS).cloned().collect(),
            money: thin(&self.money, SHOW_MONEY),
            taken: self.runs.len(),
            paid: paid.len(),
            earned: paid.iter().map(|r| r.pay).sum(),
            best: best.into(),
            best_pay: average.round() as i64,
        }
    }
}

/// At most `most` of them, evenly spread, with the last.
fn thin(list: &[Money], most: usize) -> Vec<Money> {
    let Some(last) = list.last().filter(|_| list.len() > most) else { return list.to_vec() };
    let step = list.len() as f64 / most as f64;
    (0..most - 1).map(|n| list[(n as f64 * step) as usize]).chain([*last]).collect()
}
