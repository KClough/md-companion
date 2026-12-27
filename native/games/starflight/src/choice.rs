// SPDX-License-Identifier: GPL-3.0-only
//! What could be chosen in the starport, as a table of before and after: a part or a weapon in Ship Configuration (to buy, to
//! sell, to repair, the vehicle's kit), a load at the Trade Depot, a new officer, a lesson or a post in Personnel.

use crate::fight::SYSTEMS;
use crate::numbers::{capital, cubic, list, mu, round};
use crate::planner::{frames_per_tenth, reach_one_way, FuelRule};
use crate::port::{Part, Port, PortNow, Weapon, MOST_PODS, POD_PRICE};
use crate::state::{FUEL, POD_ROOM};

#[derive(Clone, Debug, PartialEq)]
pub struct Row {
    pub name: String,
    pub now: String,
    pub after: String,
    /// 1 better, -1 worse, 0 the same or neither.
    pub better: i32,
    /// Whether the game's highlight is on it, in a table that has every row of the game's list.
    pub on: Option<bool>,
    /// What larger letters leave out: 1 only the largest, 2 the middle size too.
    pub drop: Option<i32>,
}
say::fields!(Row { name, now, after, better, on, drop });

/// One thing that could be chosen, against what is there now.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Comparison {
    pub title: String,
    /// The word on its button, where there are several to look at.
    pub tag: String,
    /// What it costs or brings, and what that leaves: "35,300 left", or "3,900 short".
    pub price: String,
    pub purse: String,
    pub short: bool,
    /// Over the two columns.
    pub heads: [String; 2],
    /// What every row is a figure of, over their names.
    pub about: Option<&'static str>,
    pub rows: Vec<Row>,
    /// The sentence that answers "is it better, and what does it cost?", and a line under it.
    pub say: String,
    pub more: String,
    /// What the player can save for (`goal::Goal::id`): only a part to buy that is not aboard.
    pub goal: Option<String>,
}
say::fields!(Comparison { title, tag, price, purse, short, heads, about, rows, say, more, goal });

/// Frames a second, on a US console.
const SECOND: f64 = 60.0;
/// $155E6.
const LESSON: i32 = 300;
pub const POSTS: [&str; 5] = ["Science", "Navigator", "Engineer", "Comms", "Doctor"];
const SKILLS: [&str; 5] = ["Science", "Navigation", "Engineering", "Comms", "Medicine"];
const NONE: &str = "None";

/// Shield or armour points of a class: at most 80 each, less by the wear of its system ($18760 by the hull, $18782 by the
/// shields).
fn points(efficiency: i32, class: i32) -> i32 {
    class * 10 * efficiency / 100 * 8
}

/// A row of two numbers; `up` is 1 where more is better, -1 where less is, else 0.
fn row_as(name: &str, now: i32, after: i32, show: impl Fn(i32) -> String, up: i32) -> Row {
    Row { name: name.into(), now: show(now), after: show(after), better: (after - now).signum() * up, on: None, drop: None }
}

fn row(name: &str, now: i32, after: i32) -> Row {
    row_as(name, now, after, mu, 1)
}

fn percent(n: i32) -> String {
    format!("{n}%")
}

impl Row {
    fn drop(self, drop: i32) -> Row {
        Row { drop: Some(drop), ..self }
    }
}

/// What a change of the balance leaves.
fn purse(have: i32, change: i32) -> (String, bool) {
    let left = have + change;
    if left < 0 { (format!("{} short", mu(-left)), true) } else { (format!("{} left", mu(left)), false) }
}

fn no_sale() -> (String, bool) {
    (String::new(), false)
}

fn class_word(n: i32) -> String {
    if n > 0 { format!("Class {n}") } else { NONE.into() }
}

fn heads(now: impl Into<String>, after: impl Into<String>) -> [String; 2] {
    [now.into(), after.into()]
}

/// The tesseract, while it is aboard, halves what the engines take ($A71A).
const TESSERACT: usize = 10;

/// How far this fuel goes one way with engines of a class, in map squares.
pub fn range(class: i32, fuel: i32, items: &[i32]) -> i32 {
    if class == 0 {
        return 0;
    }
    let twice = if items.get(TESSERACT) == Some(&1) { 2.0 } else { 1.0 };
    round(reach_one_way(fuel as f64 / 10.0 * twice, &FuelRule::new(Some(class), None)))
}

/// The classes last fitted, for a slot emptied by selling: the part a new one is really compared with.
#[derive(Clone, Debug, Default)]
pub struct Had {
    pub classes: [i32; 3],
    /// The points they still had, of shields and armour.
    pub shield_points: Option<i32>,
    pub armor_points: Option<i32>,
}

pub fn class(f: &Port, now: &PortNow, part: Part, to: i32, had: &Had) -> Comparison {
    let (classes, fitted) = (f.classes(part), now.class(part));
    let price = |class: i32| classes[class as usize - 1];
    let was = if fitted > 0 { fitted } else { had.classes[part as usize] };
    let back = if fitted > 0 { price(fitted).sell } else { 0 };
    let cost = price(to).buy - back;
    let same = was == to;
    let mut rows = Vec::new();
    let (mut say, more);
    // Nothing to say about the same class again, unless a new one would have more points.
    let mut plain = same;
    if part == Part::Engines {
        let tank = if now.fuel >= 10 { now.fuel } else { 100 };
        let [a, b] = [was, to].map(|class| range(class, tank, &now.items));
        rows.push(row("Range, squares", a, b));
        rows.push(Row { name: "Speed".into(), now: "Same".into(), after: "Same".into(), better: 0, on: None, drop: Some(2) });
        say = if was == 0 {
            format!("{b} map squares on {} fuel", cubic(tank))
        } else {
            let frames = |class: i32| frames_per_tenth(class).unwrap_or(1) as f64;
            format!("{} on the same fuel", capital(&against(frames(was), frames(to), "range")))
        };
        more = format!("Range is one way, on {} fuel.{}", cubic(tank), if fitted > 0 { "" } else { " Mass changes nothing in flight." });
    } else {
        let shields = part == Part::Shields;
        let system = |n: usize| now.systems.get(n).copied().unwrap_or(100);
        let wear = if !shields { system(0) } else if f.shields_mend { 100 } else { system(4) };
        let (points_now, points_had) = if shields { (now.shield_points, had.shield_points) } else { (now.armor_points, had.armor_points) };
        let a = if fitted > 0 { points_now } else { points_had.unwrap_or(points(wear, was)) };
        let (b, whole) = (points(wear, to), points(100, to));
        rows.push(row(if shields { "Shield points" } else { "Armor points" }, a, b));
        if b < whole {
            // Armour is worked out once, when it is bought; the repair of the shields works theirs out again ($1887E).
            let repair = |system: usize| mu((100 - wear) * f.repair[system]);
            if shields {
                say = format!("{b} points now, {whole} once the shields are repaired");
                more = format!("Their system is at {wear}%: its repair costs {} MU.", repair(4));
            } else {
                say = format!("Repair the hull first: {whole} points then, {b} if you buy now");
                more = format!("The hull is at {wear}%: its repair costs {} MU.", repair(0));
            }
            plain = false;
        } else {
            plain = same && b <= a;
            say = if same {
                format!("The class you {}, but new: {} points more", if fitted > 0 { "have" } else { "sold" }, mu(b - a))
            } else if b == a {
                "As many points as yours has now".into()
            } else {
                let than = if shields { "the armor does" } else { "the ship's systems do" };
                format!("Takes {} {} damage before {than}", mu((b - a).abs()), if b < a { "less" } else { "more" })
            };
            more = if shields { "All classes grow back at the same pace." } else { "The extra weight changes nothing in flight." }.into();
        }
    }
    if plain {
        say = if fitted > 0 { "This is the class you have" } else { "The same as the one you sold" }.into();
    }
    rows.push(row("Sells back for", if was > 0 { price(was).sell } else { 0 }, price(to).sell).drop(2));
    let (left, short) = purse(now.mu, -cost);
    Comparison {
        title: format!("{}: class {to}", part.name()),
        tag: to.to_string(),
        price: match cost {
            _ if fitted == 0 => format!("{} MU", mu(cost)),
            ..0 => format!("Brings {} MU after selling yours", mu(-cost)),
            _ => format!("{} MU after selling yours", mu(cost)),
        },
        purse: left,
        short,
        heads: heads(if fitted > 0 || was == 0 { class_word(was) } else { format!("Sold: class {was}") }, class_word(to)),
        rows,
        say,
        more: if fitted > 0 { format!("Sell class {fitted} first: {} MU back. {more}", mu(back)) } else { more },
        goal: (to > fitted).then(|| format!("{}:{to}", part.id())),
        about: None,
    }
}

pub fn pod(now: &PortNow) -> Comparison {
    let full = now.pods >= MOST_PODS;
    let pods = if full { now.pods } else { now.pods + 1 };
    let (left, short) = if full { no_sale() } else { purse(now.mu, -POD_PRICE) };
    Comparison {
        title: "Cargo pod".into(),
        tag: "Pod".into(),
        price: if full { "No more to buy".into() } else { format!("{POD_PRICE} MU") },
        purse: left,
        short,
        heads: heads("Now", if full { "Full" } else { "One more" }),
        rows: vec![
            row("Pods", now.pods, pods).drop(2),
            row("Hold takes", now.pods * POD_ROOM, pods * POD_ROOM).drop(1),
            row_as("Room left", now.room(), now.room() + (pods - now.pods) * POD_ROOM * 10, cubic, 1),
        ],
        say: if full { format!("No ship takes more than {MOST_PODS} pods") } else { format!("Room for {POD_ROOM} more") },
        more: format!("A pod sells back for the full {POD_PRICE}. It slows nothing."),
        goal: (!full).then(|| format!("pods:{pods}")),
        about: None,
    }
}

impl Weapon {
    /// Shots a second with Fire held: full ones, for the weapon that charges.
    fn rate(&self) -> f64 {
        SECOND / if self.charge > 0 { self.charge } else { self.reload } as f64
    }

    /// Damage a second with Fire held and every shot hitting, as fights showed for each of the eight.
    pub fn per_second(&self) -> f64 {
        self.high as f64 * self.rate()
    }

    pub fn from_afar(&self) -> f64 {
        self.per_second() * self.far
    }

    /// Tenths of fuel a second: one shot's worth at every gap, charging or not.
    fn burns(&self) -> f64 {
        self.fuel as f64 * SECOND / self.reload as f64
    }

    fn per_fuel(&self) -> f64 {
        self.per_second() * 10.0 / self.burns()
    }

    /// Fuel a second from a distance: fewer shots leave where the last ones are still on their way.
    fn spent(&self) -> f64 {
        self.burns() * if self.far > 0.0 { self.far } else { 1.0 }
    }
}

/// The best aboard: from a distance first, for a player cannot choose to be close.
fn best(f: &Port, owned: i32) -> Option<&Weapon> {
    let aboard = f.weapons.iter().enumerate().filter(|(i, _)| owned >> i & 1 != 0).map(|(_, w)| w);
    aboard.min_by(|a, b| {
        let further = b.from_afar().total_cmp(&a.from_afar());
        further.then(b.per_second().total_cmp(&a.per_second())).then(a.burns().total_cmp(&b.burns()))
    })
}

const PARTS_OF: [&str; 11] = [
    "",
    "",
    "half",
    "a third of",
    "a quarter of",
    "a fifth of",
    "a sixth of",
    "a seventh of",
    "an eighth of",
    "a ninth of",
    "a tenth of",
];

/// How much of something, against what there is: "half the fuel", "20% less fuel", "3 times the fuel".
pub fn against(have: f64, get: f64, what: &str) -> String {
    let r = get / have;
    if (r - 1.0).abs() < 0.03 {
        return format!("the same {what}");
    }
    if r > 0.55 && r < 1.9 {
        return format!("{}% {} {what}", round((r - 1.0).abs() * 100.0), if r > 1.0 { "more" } else { "less" });
    }
    if r >= 1.9 {
        let n = if r >= 10.0 { round(r) as f64 } else { round(r * 10.0) as f64 / 10.0 };
        return if n == 2.0 { format!("twice the {what}") } else { format!("{n} times the {what}") };
    }
    let n = round(1.0 / r);
    match PARTS_OF.get(n as usize) {
        Some(part) if n <= 10 => format!("{}{part} the {what}", if (1.0 / r - n as f64).abs() > 0.05 { "about " } else { "" }),
        _ => format!("less than a tenth of the {what}"),
    }
}

fn weapon_rows(a: Option<&Weapon>, b: Option<&Weapon>) -> Vec<Row> {
    let line = |name: &str, of: fn(&Weapon) -> f64| {
        let [now, after] = [a, b].map(|w| w.map(|w| round(of(w))));
        let show = |n: Option<i32>| n.map_or("-".to_string(), mu);
        let better = (after.unwrap_or(0) - now.unwrap_or(0)).signum();
        Row { name: name.into(), now: show(now), after: show(after), better, on: None, drop: None }
    };
    let fuel = line("For 1 fuel", Weapon::per_fuel);
    let both = a.is_some() && b.is_some();
    vec![
        line("A second close up", Weapon::per_second).drop(2),
        line("From a distance", Weapon::from_afar),
        if both { fuel } else { Row { better: 0, ..fuel } },
    ]
}

/// What a weapon does close up, where that is more than from a distance.
fn close_up(w: &Weapon) -> String {
    if w.far < 1.0 { format!("; {} times that close up", round(10.0 / w.far) as f64 / 10.0) } else { String::new() }
}

/// The fuel beside the damage, in words: one figure in the sentence is enough.
fn fuel_word(have: f64, get: f64) -> String {
    let r = get / have;
    if (r - 1.0).abs() < 0.03 {
        return "the same fuel".into();
    }
    let much = if r >= 3.0 || r <= 1.0 / 3.0 { "much " } else { "" };
    format!("{much}{} fuel", if r > 1.0 { "more" } else { "less" })
}

pub fn weapon(f: &Port, now: &PortNow, i: usize) -> Comparison {
    let x = &f.weapons[i];
    let old = best(f, now.weapons);
    let shots = round(x.rate() * 10.0) as f64 / 10.0;
    let each = mu(round(x.burns() / x.rate() * now.fuel_price as f64 / 10.0));
    let damage = |of: f64| mu(round(of));
    let say = match old {
        _ if x.far == 0.0 => format!("No damage from a distance; {} a second close up", damage(x.per_second())),
        None => format!("Your first weapon: {} damage a second{}", damage(x.from_afar()), close_up(x)),
        Some(old) if old.far == 0.0 => format!("{} damage a second from a distance, yours none{}", damage(x.from_afar()), close_up(x)),
        Some(old) => {
            let stronger = x.from_afar() > old.from_afar();
            // "But" where one side is paid for with the other: more damage for more fuel, or less for less.
            let but = if stronger == (x.spent() > old.spent()) { ", but" } else { " and" };
            let mut say = capital(&against(old.from_afar(), x.from_afar(), "damage a second"));
            say += &format!("{but} {}", fuel_word(old.spent(), x.spent()));
            if !stronger && x.high > old.high && x.rate() < old.rate() {
                say += ", slow to fire";
            }
            // Not worth saying where it is the weaker one close up too.
            if x.per_second() > old.per_second() {
                say += &close_up(x);
            }
            say
        }
    };
    let charges = x.charge > 0;
    let more = [
        format!("{shots} {} a second, {each} MU of fuel each.", if charges { "full shots" } else { "shots" }),
        if charges { " Hold Fire to charge, let go to shoot.".into() } else { String::new() },
        if old.is_some() && !charges { " You keep the others too.".into() } else { String::new() },
    ];
    let (left, short) = purse(now.mu, -x.buy);
    Comparison {
        title: x.name.clone(),
        tag: x.name.clone(),
        price: format!("{} MU", mu(x.buy)),
        purse: left,
        short,
        heads: heads(old.map_or(NONE, |w| &w.name), "This one"),
        about: Some("Damage"),
        rows: weapon_rows(old, Some(x)),
        say,
        more: more.concat(),
        goal: (now.weapons >> i & 1 == 0).then(|| format!("weapons:{i}")),
    }
}

fn sale(title: String, now: &PortNow, brings: i32, cost: i32) -> Comparison {
    let (left, short) = purse(now.mu, brings);
    Comparison {
        tag: title.clone(),
        title,
        price: format!("Brings {} MU", mu(brings)),
        purse: left,
        short,
        more: if cost > brings { format!("The same again costs {}: {} lost.", mu(cost), mu(cost - brings)) } else { "Buying it back costs the same.".into() },
        ..Comparison::default()
    }
}

pub fn pod_sale(now: &PortNow) -> Comparison {
    let one = POD_ROOM * 10;
    let can = now.pods > 1 && now.room() >= one;
    let brings = if can { POD_PRICE } else { 0 };
    let made = Comparison {
        heads: heads("Now", "One less"),
        rows: vec![
            row("Pods", now.pods, if can { now.pods - 1 } else { now.pods }).drop(1),
            row_as("Room left", now.room(), if can { now.room() - one } else { now.room() }, cubic, 1),
        ],
        say: if can {
            format!("Room for {POD_ROOM} less")
        } else if now.pods > 1 {
            "The hold is too full to give one up".into()
        } else {
            "The last pod stays".into()
        },
        ..sale("Sell a cargo pod".into(), now, brings, brings)
    };
    if can {
        return made;
    }
    let (purse, short) = no_sale();
    Comparison { price: "Not for sale now".into(), purse, short, more: String::new(), ..made }
}

/// None where there is no such part to sell.
pub fn class_sale(f: &Port, now: &PortNow, part: Part) -> Option<Comparison> {
    let fitted = now.class(part);
    let price = f.classes(part).get(usize::try_from(fitted - 1).ok()?)?;
    let row = match part {
        Part::Engines => row("Range, squares", range(fitted, now.fuel, &now.items), 0),
        Part::Shields => row("Shield points", now.shield_points, 0),
        Part::Armor => row("Armor points", now.armor_points, 0),
    };
    Some(Comparison {
        heads: heads(class_word(fitted), NONE),
        rows: vec![row],
        say: "Makes room for another class".into(),
        ..sale(format!("Sell {}: class {fitted}", part.id()), now, price.sell, price.buy)
    })
}

pub fn weapon_sale(f: &Port, now: &PortNow, i: usize) -> Comparison {
    let x = &f.weapons[i];
    let (old, left) = (best(f, now.weapons), best(f, now.weapons & !(1 << i)));
    let say = match (old, left) {
        (Some(old), Some(left)) => {
            let are = if left.name.ends_with('s') { "are" } else { "is" };
            if left == old {
                format!("The {} {are} still your best", left.name)
            } else if left.far > 0.0 {
                format!("The {} {are} then your best: {}", left.name, against(old.from_afar(), left.from_afar(), "damage a second"))
            } else {
                format!("The {} {are} then your best, but only close up", left.name)
            }
        }
        _ => "Leaves the ship unarmed".into(),
    };
    Comparison {
        tag: x.name.clone(),
        heads: heads(old.map_or(NONE, |w| &w.name), left.map_or(NONE, |w| &w.name)),
        about: Some("Damage"),
        rows: weapon_rows(old, left),
        say,
        more: format!("The same again costs {}: {} lost.", mu(x.buy), mu(x.buy - x.sell)),
        ..sale(format!("Sell: {}", x.name), now, x.sell, x.buy)
    }
}

/// What a piece of the vehicle's kit changes, where the cartridge says it in numbers; the others have no row.
fn kit_row(i: usize) -> Option<(Row, &'static str)> {
    Some(match i {
        3 => (row("Vehicle's hold", 50, 100), "Carries twice the load a trip"), // $6EFA, $6F0A
        4 => (row_as("Speed on open ground", 100, 150, percent, 1), "Half as fast again on open ground"), // $9D24, $9E1C
        5 => (row("Vehicle's armor", 224, 448), "Stands twice the damage"), // $9362, $937E
        6 => (row("Stun shots at once", 1, 3), "Three shots side by side"), // $80F0
        _ => return None,
    })
}

pub fn kit(f: &Port, now: &PortNow, i: usize, selling: bool) -> Comparison {
    let x = &f.kit[i];
    let known = kit_row(i);
    let (left, short) = purse(now.mu, if selling { x.price } else { -x.price });
    let (say, more) = match &known {
        _ if selling => ("Brings what it cost", "For the terrain vehicle."),
        Some((_, say)) => (*say, "It sells back for all it costs."),
        None => ("Sells back for all it costs", "For the terrain vehicle."),
    };
    let turn = |r: Row| if selling { Row { now: r.after, after: r.now, better: -r.better, ..r } } else { r };
    Comparison {
        title: if selling { format!("Sell: {}", x.name) } else { x.name.clone() },
        tag: x.name.clone(),
        price: format!("{}{} MU", if selling { "Brings " } else { "" }, mu(x.price)),
        purse: left,
        short,
        heads: if selling { heads("With", "Without") } else { heads("Now", "With it") },
        rows: known.into_iter().map(|k| turn(k.0)).collect(),
        say: say.into(),
        more: more.into(),
        goal: (!selling).then(|| format!("kit:{i}")),
        about: None,
    }
}

pub fn repair(f: &Port, now: &PortNow, i: usize) -> Comparison {
    let at = now.systems.get(i).copied().unwrap_or(100);
    let cost = (100 - at) * f.repair[i];
    let mut rows = vec![row_as(SYSTEMS[i], at, 100, percent, 1)];
    let (shields, armor) = (now.class(Part::Shields), now.class(Part::Armor));
    if i == 4 && shields > 0 {
        rows.push(row("Shield points", now.shield_points, points(100, shields)));
    }
    let (left, short) = purse(now.mu, -cost);
    Comparison {
        title: format!("Repair: {}", SYSTEMS[i].to_lowercase()),
        tag: SYSTEMS[i].into(),
        price: format!("{} MU", mu(cost)),
        purse: left,
        short,
        heads: heads("Now", "Repaired"),
        rows,
        say: if at >= 100 { "Nothing to repair".into() } else { format!("{}% to mend at {} MU each", 100 - at, mu(f.repair[i])) },
        more: if i > 0 || at >= 100 {
            String::new()
        } else if armor > 0 {
            format!("Armor already fitted stays at {} points. Buy armor after this repair, not before.", now.armor_points)
        } else {
            "Buy armor after this repair, not before: a worn hull weakens it for good.".into()
        },
        ..Comparison::default()
    }
}

pub fn race(f: &Port, i: usize) -> Comparison {
    let r = &f.races[i];
    let top = |r: &crate::port::Race, k: usize| r.limit[k].max(r.start[k]);
    let most = |k: usize| f.races.iter().map(|r| top(r, k)).max().unwrap_or(0);
    let learns = r.rate > 0;
    let strong: Vec<&str> = (0..5).filter(|&k| learns && top(r, k) == most(k)).map(|k| SKILLS[k]).collect();
    let line = |k: usize| Row {
        name: SKILLS[k].into(),
        now: r.start[k].to_string(),
        after: if learns { r.limit[k] } else { r.start[k] }.to_string(),
        better: match r.limit[k] {
            _ if !learns => 0,
            limit if limit == most(k) => 1,
            ..=100 => -1,
            _ => 0,
        },
        on: None,
        drop: None,
    };
    Comparison {
        title: r.name.into(),
        tag: r.name.into(),
        price: if learns { format!("{} points a lesson, {LESSON} MU", r.rate) } else { "Cannot be trained".into() },
        heads: heads("Starts", "Limit"),
        rows: (0..5).map(line).collect(),
        say: if !learns {
            "Skilled from the start, but never learns more".into()
        } else if !strong.is_empty() {
            format!("Highest limit in {}", list(&strong))
        } else {
            let highest = r.limit.iter().max();
            let at = r.limit.iter().position(|l| Some(l) == highest).unwrap_or(0);
            format!("Good at everything, best at {}", SKILLS[at])
        },
        ..Comparison::default()
    }
}

/// Lessons up to the limit, and what they cost: the last is free when it would go past the limit ($155D8).
fn lessons(at: i32, rate: i32, limit: i32) -> (i32, i32) {
    if rate == 0 || at >= limit {
        return (0, 0);
    }
    ((limit - at + rate - 1) / rate, (limit - at) / rate * LESSON)
}

/// `pick`: the marked skill, the only one a lesson raises.
pub fn lesson(f: &Port, have: i32, race: usize, skills: [i32; 5], pick: usize) -> Comparison {
    let r = &f.races[race];
    let (at, limit) = (skills[pick], r.limit[pick]);
    let next = |k: usize| if k == pick { at.max((at + r.rate).min(limit)) } else { skills[k] };
    let (done, free) = (at >= limit, at + r.rate > limit);
    let gain = next(pick) - at;
    let (count, cost) = lessons(at, r.rate, limit);
    let (left, short) = if done { no_sale() } else { purse(have, if free { 0 } else { -LESSON }) };
    let one = if r.name.starts_with(['A', 'E', 'I', 'O', 'U']) { "An" } else { "A" };
    Comparison {
        title: format!("Train: {}", SKILLS[pick]),
        price: if done {
            "No more lessons".into()
        } else {
            let cost = if free { "Free".into() } else { format!("{LESSON} MU") };
            format!("{cost} for {gain} {}", if gain == 1 { "point" } else { "points" })
        },
        purse: left,
        short,
        heads: heads("Now", "One lesson"),
        rows: (0..5)
            .map(|k| Row {
                name: SKILLS[k].into(),
                now: skills[k].to_string(),
                after: format!("{}/{}", next(k), r.limit[k]),
                better: (next(k) - skills[k]).signum(),
                on: Some(k == pick),
                drop: (k != pick).then_some(1),
            })
            .collect(),
        say: if count > 0 {
            let cost = if cost > 0 { format!("{} MU", mu(cost)) } else { "free".into() };
            format!("{count} {} it: {cost}", if count == 1 { "lesson fills" } else { "lessons fill" })
        } else {
            format!("{one} {} learns no more of this", r.name)
        },
        more: "Cancel takes every lesson back.".into(),
        ..Comparison::default()
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Officer {
    pub name: String,
    pub race: &'static str,
    pub health: i32,
    pub skills: [i32; 5],
}

/// `posts`: who holds each, from 1, 0 for nobody.
pub fn post(crew: &[Officer], posts: &[i32], post: usize, to: usize) -> Comparison {
    let holder = usize::try_from(posts[post] - 1).ok().and_then(|n| crew.get(n));
    let man = &crew[to];
    let also: Vec<&str> = (0..5).filter(|&k| k != post && posts[k] == to as i32 + 1).map(|k| POSTS[k]).collect();
    let (a, b) = (holder.map_or(0, |h| h.skills[post]), man.skills[post]);
    let rows = [row(SKILLS[post], a, b), row_as("Health", holder.map_or(0, |h| h.health), man.health, percent, 1)];
    let unheld = |r: Row| if holder.is_some() { r } else { Row { now: "-".into(), better: 0, ..r } };
    Comparison {
        title: format!("{}: {}", POSTS[post], man.name),
        tag: man.name.clone(),
        price: man.race.into(),
        heads: heads(holder.map_or("Nobody", |h| &h.name), &*man.name),
        rows: rows.into_iter().map(unheld).collect(),
        say: match holder {
            Some(h) if std::ptr::eq(h, man) => "Holds this post now".into(),
            None => "Nobody holds this post now".into(),
            _ if a == b => "Just as good here".into(),
            _ => format!("{} {} at {}", (b - a).abs(), if b > a { "better" } else { "worse" }, SKILLS[post].to_lowercase()),
        },
        more: if also.is_empty() { String::new() } else { format!("Also stands at {}.", list(&also)) },
        ..Comparison::default()
    }
}

/// Something of the Trade Depot's lists.
pub struct Goods {
    pub name: String,
    /// Tenths held of it: the depot's own count while a list is open.
    pub held: i32,
    pub price: i32,
    pub kind: Kind,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Kind {
    Element(usize),
    /// A thing to be found, by its number.
    Found(usize),
    /// Counted whole; one takes so many tenths of the hold's room.
    Whole(i32),
}

/// What a found thing does while it is aboard, where the cartridge tests for it.
fn item_does(item: usize) -> &'static str {
    match item {
        7 => "While it is aboard your weapons do not arm.",         // $CDA0
        9 => "While it is aboard shields grow back twice as fast.", // $A366
        10 => "While it is aboard every tank goes twice as far.",   // $A71A
        12 => "While it is aboard you see which race a ship is.",   // $FE5E
        _ => "",
    }
}

/// The most of a load the depot lets the player take: what the purse pays for and what the hold takes ($174A8).
fn most_to_buy(now: &PortNow, price: i32) -> i32 {
    ((now.mu as i64 * 10 / price as i64) as i32).min(9999).min(now.room()).max(0)
}

/// A load bought or sold, `amount` in tenths; None: the most there can be.
pub fn load(now: &PortNow, g: &Goods, selling: bool, amount: Option<i32>) -> Comparison {
    if let Kind::Found(item) = g.kind {
        let sell = g.price >> 1;
        let (left, short) = purse(now.mu, if selling { sell } else { -g.price });
        let [here, gone] = if selling { ["Yes", "No"] } else { ["No", "Yes"] };
        return Comparison {
            title: if selling { format!("Sell: {}", g.name) } else { g.name.clone() },
            tag: g.name.clone(),
            price: if selling { format!("Brings {} MU", mu(sell)) } else { format!("{} MU", mu(g.price)) },
            purse: left,
            short,
            heads: heads("Now", "After"),
            rows: vec![Row { name: "Aboard".into(), now: here.into(), after: gone.into(), better: 0, on: None, drop: None }],
            say: if selling { format!("Buying it back costs {} MU", mu(g.price)) } else { format!("Sells back for {} MU, half its price", mu(sell)) },
            more: item_does(item).into(),
            ..Comparison::default()
        };
    }
    let most = if selling { g.held } else { most_to_buy(now, g.price) };
    let n = amount.unwrap_or(most).min(most);
    let worth = (n as i64 * g.price as i64 / 10) as i32;
    let whole = matches!(g.kind, Kind::Whole(_));
    let takes = if let Kind::Whole(size) = g.kind { n * size / 10 } else { n };
    let sign = if selling { -1 } else { 1 };
    let (held, room) = (g.held + sign * n, now.room() - sign * takes);
    let mut rows = vec![row_as("Held", g.held, held, cubic, 0), row_as("Room left", now.room(), room, cubic, 0)];
    let (fuel, engines) = (g.kind == Kind::Element(FUEL), now.class(Part::Engines));
    if fuel && engines > 0 {
        rows.push(row("Range, squares", range(engines, g.held, &now.items), range(engines, held, &now.items)));
    }
    let (left, short) = purse(now.mu, -sign * worth);
    let say = if amount == Some(0) {
        "Nothing yet".into()
    } else if n == 0 {
        match selling {
            true => "None aboard to sell",
            false if now.room() <= 0 => "The hold is full",
            false => "Not enough MU for any",
        }
        .into()
    } else {
        let one = n == 10;
        let unit = if whole { "" } else if one { " cubic metre" } else { " cubic metres" };
        let verb = if selling { "bring" } else { "cost" };
        let all = match (amount, selling) {
            (Some(_), _) => "",
            (None, true) => ", all of it",
            (None, false) => ", the most you can take",
        };
        format!("{}{unit} {verb}{} {} MU{all}", cubic(n), if one { "s" } else { "" }, mu(worth))
    };
    let more = if fuel {
        if selling && held < 100 {
            "This is the ship's fuel: keep enough to fly.".into()
        } else if now.fuel_price < 2000 {
            let next = if now.fuel_price < 1500 { "1,500 MU on day 20 of month 2" } else { "2,000 MU on day 15 of month 5" };
            format!("This is the ship's fuel. It goes up to {next}.")
        } else {
            "This is the ship's fuel.".into()
        }
    } else if whole {
        String::new()
    } else {
        "The depot buys and sells it at one price.".into()
    };
    Comparison {
        title: format!("{}: {}", if selling { "Sell" } else { "Buy" }, g.name),
        tag: g.name.clone(),
        price: format!("{} MU {}", mu(g.price), if whole { "each" } else { "a cubic metre" }),
        purse: left,
        short,
        heads: heads("Now", "After"),
        rows,
        say,
        more,
        ..Comparison::default()
    }
}
