// SPDX-License-Identifier: GPL-3.0-only
//! Aerobiz Supersonic's second screen: the airlines side by side, one airline's routes, the goal, a region's cities
//! and routes on the game's own map, the scenario's aircraft and one city.
//!
//! In the game's own look the pages have the letters of its message window on black, inside its bevel.

mod map;

use crate::panels::{cities_of, region_of, Airline, Reader, Route, Views, REGIONS};
use crate::regionmap;
use mdpages::gamestyle::{StyleFacts, StyleWatch};
use mdpages::map::MapView;
use mdpages::ui::{when, Gesture, Land, Look, Tap};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::View;
use std::sync::Arc;

/// Frames between two looks at the memory, and at the map.
const EVERY: u64 = 8;
const MAP_EVERY: u64 = 30;
/// Seconds a finger may stay down and still tap a city.
const TAP: f64 = 0.6;

/// Code c is the ASCII character: the small font lies from tile $3E4 and stays in video memory.
const LOOK: StyleFacts = StyleFacts {
    text: 7,
    back: 5,
    shadows: &[0],
    // The message window: its corners and sides, its black inside and the bevel under the words.
    frame: Some([0x2e1, 0x2e2, 0x2e3, 0x2e4, 0x77e, 0x2e4, 0x2e6, 0x2e7, 0x2ea]),
    ..StyleFacts::new(0x3e4, 0x7a, letter)
};

/// Where the font has a letter, digit or mark: & is a copyright sign, < = > and ` are commas, @ is a block, [ to _ are
/// empty.
fn letter(code: usize) -> Option<char> {
    let c = char::from_u32(code as u32)?;
    (code > 0x20 && code <= 0x7a && !matches!(c, '&' | '<' | '=' | '>' | '@' | '['..='`')).then_some(c)
}

const SHEET: &str = "
.aero { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #dfe4ec; }
.aero .note { flex: none; color: #9aa3b5; }
.aero .line { flex: none; }
.aero .table { flex: none; display: grid; grid-template-columns: auto auto auto auto auto; }
.aero .c { padding: calc(var(--mm) * 0.6) calc(var(--mm) * 1); text-align: right; white-space: nowrap; }
.aero .th { font-weight: 650; color: #f2d488; }
.aero .left { text-align: left; color: #9aa3b5; }
.aero .sep { border-top: 1px solid #262c3a; }
.aero .me { color: #8fc8ff; }
.aero .old { color: #9aa3b5; }
.aero .pick { flex: none; display: flex; flex-direction: row; flex-wrap: wrap; gap: calc(var(--mm) * 1.2); }
.aero button { min-height: calc(var(--mm) * 10); box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; padding: 0 calc(var(--mm) * 2); }
.aero button.on { border-color: #66aaff; background: #182a44; color: #ffffff; }
.aero .route { flex: none; display: flex; flex-direction: column; padding: calc(var(--mm) * 0.8) 0; border-top: 1px solid #262c3a; }
.aero b { font-weight: 650; }
.aero .figs { color: #9aa3b5; }
.aero .bar { flex: none; height: calc(var(--mm) * 6); width: 100%; }
.aero .regions { flex: none; display: grid; grid-template-columns: 1fr auto; column-gap: calc(var(--mm) * 3); }
.aero .first { color: #8fd49c; }
.aero .down { color: #e08a8a; }
.aero .map { flex: 1; min-height: calc(var(--mm) * 30); width: 100%; }
.aero .key { flex: none; display: flex; flex-direction: column; }
.aero .a0 { color: #8fc8ff; }
.aero .a1 { color: #f2d488; }
.aero .a2 { color: #c9a0ff; }
.aero .a3 { color: #ff9f5a; }
";

const LOOK_SHEET: &str = "
.look .aero { color: var(--gs-text); font-size: calc(var(--mm) * 5); line-height: 1.35; box-sizing: border-box; padding: calc(var(--mm) * 1.5); }
.look .aero .table, .look .aero .note, .look .aero .figs { font-size: calc(var(--mm) * 4); }
.look .aero .note, .look .aero .figs, .look .aero .left, .look .aero .old { color: var(--gs-text); opacity: 0.8; }
.look .aero .th { color: var(--gs-text); }
.look .aero .th.me { color: #8fc8ff; }
.look .aero .sep, .look .aero .route { border-color: #333333; }
.look .aero .head { font-size: calc(var(--mm) * 6.2); }
.look .aero button { background: var(--gs-back); color: var(--gs-text); font-size: calc(var(--mm) * 5); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .aero button.on { color: #8fc8ff; }
";

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// Whose routes.
    Airline(u8),
    Region(u8),
    City(u8),
    Map,
}

type P<'a> = mdpages::ui::Page<'a, Act<Ask>>;

pub struct Pages {
    reader: Reader,
    views: Option<Views>,
    look: StyleWatch,
    frame: u64,
    /// Frames until the map is looked at again.
    wait: u64,
    /// What the last look at the map showed, and the map shown: the region, its number and the picture.
    seen: Option<(usize, u64)>,
    picture: Option<(usize, u64, Arc<Land>)>,
    blank: Option<Arc<Land>>,
    map: MapView,
    airline: Option<usize>,
    region: Option<usize>,
    city: Option<i32>,
}

impl Pages {
    /// `ratio` is that of the screen.
    pub fn new(ratio: f32) -> Pages {
        Pages {
            reader: Reader::default(),
            views: None,
            look: StyleWatch::default(),
            frame: 0,
            wait: 0,
            seen: None,
            picture: None,
            blank: regionmap::blank().map(Arc::new),
            map: MapView::new(ratio),
            airline: None,
            region: None,
            city: None,
        }
    }

    pub fn views(&self) -> Option<&Views> {
        self.views.as_ref()
    }

    /// The region whose map is shown: the one chosen, else the one the game showed last, else the player's home's.
    fn region(&self, v: &Views) -> usize {
        let last = self.picture.as_ref().map(|p| p.0);
        self.region.or(last).unwrap_or_else(|| v.player().map_or(0, |a| region_of(a.home)))
    }

    /// Waits for two looks that agree, so that a fade or a half-drawn map is never kept.
    fn look_at_map(&mut self, c: &Console) {
        let Some(points) = self.views.as_ref().map(|v| &v.points).filter(|p| !p.is_empty()) else { return };
        let Some(region) = regionmap::on_show(c.vdp, points) else { return self.seen = None };
        let Some((number, land)) = regionmap::picture(c.vdp) else { return };
        if self.seen.replace((region, number)) == Some((region, number)) {
            if self.picture.as_ref().is_none_or(|p| (p.0, p.1) != (region, number)) {
                self.picture = Some((region, number, Arc::new(land)));
            }
        }
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[SHEET], letters: [5.0, 6.2], look: &[LOOK_SHEET] };
    const STRIP: &'static str = "dashboard";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.look.after_frame(&LOOK, c);
        let jumped = c.frame != self.frame + 1;
        self.frame = c.frame;
        if jumped {
            (self.wait, self.seen) = (0, None);
        }
        if jumped || c.frame % EVERY == EVERY - 1 {
            self.views = Some(self.reader.read(c.rom, c.ram, c.frame));
        }
        self.wait += 1;
        if self.wait >= MAP_EVERY {
            self.wait = 0;
            self.look_at_map(c);
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn entries(&self) -> Vec<Entry> {
        vec![
            Entry::new("airlines", "Airlines"),
            Entry::new("routes", "Routes"),
            Entry::new("goal", "Goal"),
            Entry::new("region", "Region"),
            Entry::new("aircraft", "Planes"),
            Entry::new("cities", "Cities"),
        ]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        p.el("div", &["aero"], |p| {
            let Some(v) = self.views.as_ref().filter(|v| v.on) else {
                if id == "dashboard" {
                    return;
                }
                return p.say("div", &["note"], "Start or continue a game to see the airlines.");
            };
            match id {
                "routes" => self.routes(p, v),
                "goal" => goal(p, v),
                "dashboard" => dashboard(p, v),
                "region" => map::region(p, self, v, self.region(v), room),
                "aircraft" => aircraft(p, v),
                "cities" => self.cities(p, v),
                _ => airlines(p, v),
            }
        });
    }

    fn ask(&mut self, ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Airline(n) => self.airline = Some(n.into()),
            Ask::Region(n) => self.region = Some(n.into()),
            Ask::City(n) => self.city = Some(n.into()),
            Ask::Map => {}
        }
        None
    }

    /// A tap on a city of the map opens its page.
    fn tapped(&mut self, ask: Ask, tap: Tap, kept: &mut Kept) -> Option<&'static str> {
        if ask != Ask::Map {
            return self.ask(ask, kept);
        }
        let [x, y] = self.map.place(tap.at).filter(|_| tap.held <= TAP)?;
        let v = self.views.as_ref()?;
        let far = |c: i32| {
            let at = v.points.get(c as usize)?;
            Some(((at[0] + 4) as f32 - x).hypot((at[1] + 4) as f32 - y))
        };
        let near = cities_of(self.region(v)).filter_map(|c| Some((far(c)?, c))).min_by(|a, b| a.0.total_cmp(&b.0))?;
        (near.0 < 12.0).then(|| {
            self.city = Some(near.1);
            "cities"
        })
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.map.moved(gesture, now);
    }

    fn moving(&self, now: f64) -> bool {
        self.map.moving(now)
    }
}

/// A whole number with a comma before each three figures.
fn number(n: i64) -> String {
    let figures = n.unsigned_abs().to_string();
    let mut out = String::from(if n < 0 { "-" } else { "" });
    for (i, c) in figures.chars().enumerate() {
        if i > 0 && (figures.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    out
}

/// Money in the game's units of $10,000, short: "$310K", "$1,029M".
fn money(units: i32) -> String {
    let thousands = i64::from(units) * 10;
    let (sign, size) = (if thousands < 0 { "-" } else { "" }, thousands.abs());
    match size {
        0 => "$0".to_string(),
        100_000.. => format!("{sign}${}M", number(size / 1000)),
        _ => format!("{sign}${}K", number(size)),
    }
}

fn plural(n: i32, one: &str) -> String {
    format!("{n} {one}{}", if n == 1 { "" } else { "s" })
}

/// "2 DC6s · 3 a week · $180 · sales $310K · load 61%".
fn figures(r: &Route) -> String {
    let planes = match &r.model {
        Some(model) => format!("{} {model}{}", r.planes, if r.planes == 1 { "" } else { "s" }),
        None => plural(r.planes, "plane"),
    };
    let load = r.load.map_or(String::new(), |load| format!(" · load {load}%"));
    format!("{planes} · {} a week · ${} · sales {}{load}", r.flights, r.fare, money(r.sales))
}

/// A row of buttons with one lit.
fn picker<'a>(p: &mut P<'a>, choices: impl IntoIterator<Item = (String, Ask, bool)>) {
    p.el("div", &["pick"], |p| {
        for (label, ask, on) in choices {
            p.button(&[when(on, "on")], Act::Do(ask), |p| p.text(&label));
        }
    });
}

fn airlines<'a>(p: &mut P<'a>, v: &Views) {
    type Row = (&'static str, fn(&Views, &Airline) -> String);
    const ROWS: [Row; 7] = [
        ("Home", |v, a| v.city(a.home)),
        ("Cash", |_, a| money(a.cash)),
        ("Cities", |_, a| a.cities.to_string()),
        ("Routes", |_, a| a.routes.len().to_string()),
        ("Planes", |_, a| a.planes.to_string()),
        ("Passengers", |_, a| number(a.passengers.into())),
        ("Route sales", |_, a| money(a.sales)),
    ];
    p.el("div", &["table"], |p| {
        p.say("div", &["c"], "");
        for a in &v.airlines {
            p.say("div", &["c", "th", when(a.human, "me")], &a.name);
        }
        for (i, (label, value)) in ROWS.into_iter().enumerate() {
            let sep = when(i > 0, "sep");
            p.say("div", &["c", "left", sep], label);
            for a in &v.airlines {
                p.say("div", &["c", sep], &value(v, a));
            }
        }
    });
    p.say("div", &["note"], "Passengers and route sales: the last quarter.");
}

impl Pages {
    fn routes<'a>(&self, p: &mut P<'a>, v: &Views) {
        let player = v.airlines.iter().position(|a| a.human).unwrap_or(0);
        let who = self.airline.unwrap_or(player);
        picker(p, v.airlines.iter().zip(0..).map(|(a, n)| (a.name.clone(), Ask::Airline(n), usize::from(n) == who)));
        let Some(a) = v.airlines.get(who) else { return };
        for r in &a.routes {
            p.el("div", &["route"], |p| {
                p.say("b", &["head"], &format!("{} – {}", v.city(r.from), v.city(r.to)));
                p.say("div", &["figs"], &figures(r));
            });
        }
        if a.routes.is_empty() {
            p.say("div", &["note"], &format!("{} has no routes yet.", a.name));
        }
    }

    fn cities<'a>(&self, p: &mut P<'a>, v: &Views) {
        let home = v.player().or(v.airlines.first()).map_or(0, |a| a.home);
        let city = self.city.unwrap_or(home);
        // Every city an airline is at, the player's home first and then by name.
        let mut list: Vec<i32> = v
            .airlines
            .iter()
            .flat_map(|a| std::iter::once(a.home).chain(a.routes.iter().flat_map(|r| [r.from, r.to])))
            .collect();
        list.sort_by_key(|&c| (c != home, v.city(c), c));
        list.dedup();
        if !list.contains(&city) {
            list.push(city);
        }
        picker(p, list.iter().map(|&c| (v.city(c), Ask::City(c as u8), c == city)));
        p.say("b", &["head"], &v.city(city));
        let homes: Vec<&str> = v.airlines.iter().filter(|a| a.home == city).map(|a| a.name.as_str()).collect();
        let line = if homes.is_empty() { "No airline's home.".to_string() } else { format!("Home of {}.", homes.join(", ")) };
        p.say("div", &["note"], &line);
        let here: Vec<(&Airline, Vec<&Route>)> = v
            .airlines
            .iter()
            .map(|a| (a, a.routes.iter().filter(|r| r.from == city || r.to == city).collect::<Vec<_>>()))
            .filter(|(a, routes)| !routes.is_empty() || a.home == city)
            .collect();
        let names: Vec<String> =
            here.iter().map(|(a, routes)| format!("{} ({})", a.name, plural(routes.len() as i32, "route"))).collect();
        let line = if names.is_empty() { "No airline flies here.".to_string() } else { format!("Airlines here: {}", names.join(", ")) };
        p.say("div", &["line"], &line);
        for (a, routes) in here {
            for r in routes {
                let other = if r.from == city { r.to } else { r.from };
                p.el("div", &["route"], |p| {
                    p.say("b", &["head", when(a.human, "first")], &format!("{}: to {}", a.name, v.city(other)));
                    p.say("div", &["figs"], &figures(r));
                });
            }
        }
    }
}

/// A bar filled by `part` of its width, with words on it.
fn bar<'a>(p: &mut P<'a>, words: String, part: f32) {
    p.drawing(&["bar"], move |pen| {
        pen.fill(0.0, 0.0, pen.width, pen.height, [0x26, 0x2c, 0x3a, 255]);
        pen.fill(0.0, 0.0, pen.width * part.clamp(0.0, 1.0), pen.height, [0x3f, 0x8a, 0x52, 255]);
        let size = pen.height * 0.7;
        pen.text(&words, pen.height / 4.0, pen.height / 2.0 + size * 0.36, size, [0xf2, 0xf4, 0xf8, 255]);
    });
}

/// How many of the last quarters in a row ended with less cash.
fn falls(v: &Views) -> usize {
    v.cash_steps.iter().rev().take_while(|&&step| step < 0).count()
}

/// The one line that matters most now, and whether it is a warning.
fn alert(v: &Views, me: &Airline) -> (String, bool) {
    let falls = falls(v);
    if falls >= 2 {
        return (format!("Cash fell {falls} quarters in a row. A year of losses ends the game."), true);
    }
    let way = |r: &Route| format!("{} – {}", v.city(r.from), v.city(r.to));
    let flown = || me.routes.iter().filter_map(|r| Some((r, r.load?)));
    if let Some((r, load)) = flown().find(|(r, load)| r.sales > 0 && *load < 40) {
        return (format!("{} flies {load}% full.", way(r)), true);
    }
    if let Some((r, _)) = flown().find(|(_, load)| *load >= 95) {
        return (format!("{} is full: room for more flights.", way(r)), false);
    }
    if me.routes.is_empty() {
        return ("No routes yet.".into(), false);
    }
    (if falls > 0 { "Cash fell last quarter." } else { "All routes flying." }.into(), falls > 0)
}

/// Beside the game's picture on a device with one screen; the bars are against the best rival.
fn dashboard<'a>(p: &mut P<'a>, v: &Views) {
    let (Some(g), Some(me)) = (&v.goal, v.player()) else { return };
    let share = |of: fn(&Airline) -> i32| of(me) as f32 / v.airlines.iter().map(of).max().unwrap_or(0).max(1) as f32;
    p.say("b", &[], &g.date);
    p.say("div", &["note"], &format!("{}, {} qtr left", plural(g.quarters_left / 4, "year"), g.quarters_left % 4));
    p.say("div", &[when(me.cash < 0, "down")], &money(me.cash));
    bar(p, format!("Goal {} of {}", g.firsts, g.needed), g.firsts as f32 / g.needed as f32);
    bar(p, format!("Cities {}", me.cities), share(|a| a.cities));
    bar(p, format!("Pass. {}", number(me.passengers.into())), share(|a| a.passengers));
    let (words, warns) = alert(v, me);
    p.say("div", &[if warns { "down" } else { "note" }], &words);
}

fn goal<'a>(p: &mut P<'a>, v: &Views) {
    let (Some(g), Some(me)) = (&v.goal, v.player()) else { return };
    p.say("div", &["line"], &format!("Be number one in {} regions by {}.", g.needed, g.end_year));
    bar(p, format!("First in {} of {} regions", g.firsts, g.needed), g.firsts as f32 / g.needed as f32);
    let (years, quarters) = (g.quarters_left / 4, g.quarters_left % 4);
    let mut left = plural(years, "year");
    if quarters > 0 {
        left += &format!(", {}", plural(quarters, "quarter"));
    }
    p.say("div", &["line"], &format!("{} · {left} left", g.date));
    p.el("div", &["regions"], |p| {
        for (name, &rank) in REGIONS.iter().zip(&g.ranks) {
            p.say("span", &[], name);
            p.say("span", &[if rank == 1 { "first" } else { "note" }], if rank == 1 { "First" } else { "–" });
        }
    });
    p.say("div", &["line"], &format!("Last quarter: sales {}, flight costs {}", money(me.sales), money(me.costs)));
    p.el("div", &["line"], |p| {
        if v.cash_steps.is_empty() {
            return p.say("span", &["note"], "Cash each quarter: shown from the next turn.");
        }
        p.say("span", &["note"], "Cash each quarter: ");
        for (i, &step) in v.cash_steps.iter().enumerate() {
            if i > 0 {
                p.say("span", &["note"], ", ");
            }
            let sign = if step >= 0 { "+" } else { "" };
            p.say("span", &[when(step < 0, "down")], &format!("{sign}{}", money(step)));
        }
    });
    let falls = falls(v);
    let line = format!("Quarters in a row with less cash: {falls}. A year of losses ends the game.");
    p.say("div", &[if falls > 0 { "down" } else { "note" }], &line);
}

fn aircraft<'a>(p: &mut P<'a>, v: &Views) {
    let year: i32 = v.goal.as_ref().and_then(|g| g.date.rsplit(' ').next()?.parse().ok()).unwrap_or(0);
    p.el("div", &["table"], |p| {
        for heading in ["Model", "Seats", "Range", "Price", "Built"] {
            p.say("div", &["c", "th", when(heading == "Model", "left")], heading);
        }
        for a in &v.aircraft {
            // Grey: not built this year, not yet or no longer.
            let old = when(!(a.first <= year && a.last.is_none_or(|last| year <= last)), "old");
            p.say("div", &["c", "sep", "left", old], &a.name);
            let built = a.last.map_or_else(|| format!("{}–", a.first), |last| format!("{}–{last}", a.first));
            for value in [a.seats.to_string(), format!("{} mi", number(a.range.into())), money(a.price), built] {
                p.say("div", &["c", "sep", old], &value);
            }
        }
    });
    p.say("div", &["note"], "The scenario's aircraft at list price. Grey: not built this year.");
}
