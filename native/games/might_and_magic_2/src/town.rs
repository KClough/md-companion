// SPDX-License-Identifier: GPL-3.0-only
//! Might and Magic II: the town board, the shop helper, the hireling roster and the scene the party
//! is in.
//!
//! Measured on US/Europe revision 01, by button input only:
//! - The blacksmiths' stock: four lists in the ROM from $BF9A6, each five towns (in area order,
//!   Middlegate first) of six item numbers: weapons ($BF9A6), armour ($BF9C4), other things
//!   ($BF9E2) and the day's specials ($BFA00, the same items with a bonus that changes by day).
//!   Found by walking into Middlegate's blacksmith (4,4) and searching the ROM for the six weapons
//!   the shop showed (Dagger 8 ... Nunchakas 30, item numbers 4, 6, 7, 10, 12, 13); its armour,
//!   other things and specials agree with the next lists. Prices are the item table's.
//! - A rest: the byte $FFCB91 was 0 while the party rested and until the "Rest complete" box was
//!   closed; 3 walking, with the menu open, in a shop and in a fight (one rest measured).
//! - Hirelings: a member waits at the inn of the town in +$10 of the record (area + 1). The game's
//!   own roster (in the cartridge's save memory, which the companion does not read) holds the 24
//!   hirelings with their class, level and inn; the list below gives them from the public lists.
//!   Their daily pay is not known.

use crate::foes::{compare_item, in_battle, is_armour, Compared, Item, Tables};
use crate::gear::{smith_price, Counters};
use crate::panels::{area_of, on_map, whole, MemberView, Pose, CLASSES, X, Y};
use crate::places::{is_town, place_name, service_at, Service, SERVICES};
use crate::prices::{PriceView, TOWNS};
use serde_json::{json, Map, Value};
use shared::Bytes;

pub static SHOP_LISTS: &[&'static str] = &["Weapons", "Armour", "Other things", "Today's specials"];
/// The numbers of the same lists in the smith's own menu, as `Counters::stock` takes them.
const SMITH_LISTS: [i32; 4] = [1, 3, 4, 2];
pub const REST: i32 = 0xcb91;

/// Whether the ROM has the blacksmiths' lists where expected: weapons, and the specials, are weapons, and armour is
/// armour.
pub fn has_shop_lists(counters: &Counters, tables: &Tables) -> bool {
    let fits = |list: i32, n: i32| match list {
        1 | 2 => tables.item(n).is_some_and(|i| i.kind.ends_with("weapon")),
        3 => tables.item(n).is_some_and(|i| is_armour(i.kind)),
        _ => n > 0,
    };
    (0..TOWNS).all(|town| SMITH_LISTS.iter().all(|&list| counters.stock(town, list, 1).iter().all(|s| fits(list, s.0))))
}

/// The scene of one snapshot: a fight, a rest, standing at a town's service, walking, or none of these (title, menus).
/// The second screen follows it.
pub fn scene_of(ram: Option<&[u8]>) -> &'static str {
    match ram {
        None => "none",
        Some(ram) if in_battle(ram) => "battle",
        Some(ram) if !on_map(ram) => "none",
        Some(ram) if ram.u8(REST) == 0 => "rest",
        Some(ram) if is_town(area_of(ram)) && service_at(area_of(ram), ram.u8(X), ram.u8(Y)).is_some() => "town",
        _ => "walking",
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct BoardLine {
    pub text: &'static str,
    pub kind: &'static str,
    pub x: Option<i32>,
    pub y: Option<i32>,
    /// The party has stood on or next to it.
    pub seen: bool,
    /// The party stands on it now.
    pub here: bool,
}
say::fields!(BoardLine { text, kind, x, y, seen, here });

#[derive(Clone, Debug, PartialEq)]
pub struct ShopItem {
    pub index: i32,
    pub name: String,
    pub price: i64,
    /// What it is, in a few words (damage or armour class).
    pub what: String,
    /// For each member: may use it, and the change against what they wear.
    pub members: Vec<Compared>,
}
say::fields!(ShopItem { index, name, price, what, members });

#[derive(Clone, Debug, PartialEq)]
pub struct ShopList {
    pub title: &'static str,
    pub items: Vec<ShopItem>,
}
say::fields!(ShopList { title, items });

#[derive(Clone, Debug, PartialEq)]
pub struct ShopView {
    /// The party stands at the blacksmith.
    pub at: bool,
    pub lists: Vec<ShopList>,
}
say::fields!(ShopView { at, lists });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct TownView {
    pub on: bool,
    pub why: &'static str,
    /// The town shown: the one the party is in, else the last one it was in; -1 for none.
    pub area: i32,
    pub title: String,
    /// True when the party is in that town now.
    pub inside: bool,
    pub lines: Vec<BoardLine>,
    /// The blacksmith's lists, with the Item compare on (None when off or the table could not be read).
    pub shop: Option<ShopView>,
    pub shop_why: &'static str,
    /// What the temple and the training ground would charge each member here (prices.rs); None with the board off or no tables. Set by the companion.
    pub prices: Option<PriceView>,
}
say::fields!(TownView { on, why, area, title, inside, lines, shop, shop_why, prices });

/// What the shop part of the town board needs.
pub struct Goods<'a> {
    pub shop: Option<(&'a Tables, &'a Counters)>,
    pub members: &'a [MemberView],
    /// The day, which decides the bonuses on sale; None while no game is on screen, and then no bonus is shown.
    pub day: Option<i32>,
}

/// The town board at a reveal level (the Place notes setting): Seen, the services the party has stood on or next to;
/// Hints, those and a nudge for the rest; Full, every service with its square. `party` is where it stands, when it is
/// in this town. `goods` is None when the Item compare setting is off.
pub fn town_view(area: i32, party: Option<Pose>, level: &str, near: impl Fn(i32, i32) -> bool, goods: Option<Goods>) -> TownView {
    let board = TownView { area, inside: party.is_some(), ..Default::default() };
    if area < 0 {
        return TownView { why: "Not in a town yet: the board shows the town the party is in, or was in last.", ..board };
    }
    let (shop, shop_why) = shop_part(area, party, goods);
    let board = TownView { title: place_name(area), shop, shop_why, ..board };
    if level == "off" {
        return TownView { why: "Place notes are off, as in the original game (the Place notes setting).", ..board };
    }
    let line = |s: &Service| {
        let square = s.x.zip(s.y);
        let seen = square.is_some_and(|(x, y)| near(x, y));
        let here = party.is_some_and(|p| square == Some((p.x, p.y)));
        let kind = s.kind;
        match s.hint {
            _ if seen || level == "full" => Some(BoardLine { text: s.what, kind, x: s.x, y: s.y, seen, here }),
            Some(text) if level == "hints" => Some(BoardLine { text, kind, x: None, y: None, seen, here }),
            _ => None,
        }
    };
    let lines: Vec<_> = SERVICES.iter().filter(|s| s.area == area).filter_map(line).collect();
    let why = match (lines.is_empty(), level) {
        (false, _) => "",
        (_, "seen") => "No service the party has stood next to yet.",
        _ => "No notes for this town.",
    };
    TownView { on: true, why, lines, ..board }
}

fn shop_part(area: i32, party: Option<Pose>, goods: Option<Goods>) -> (Option<ShopView>, &'static str) {
    let Some(goods) = goods else {
        return (None, "The blacksmith's lists come with the Item compare setting (Party), off as in the original game.");
    };
    let Some((tables, counters)) = goods.shop else { return (None, "The blacksmiths' lists could not be read from this ROM.") };
    let at = party.is_some_and(|p| service_at(area, p.x, p.y).is_some_and(|s| s.kind == "blacksmith"));
    let describe = |item: &Item| {
        let what = match item.kind {
            "other" => String::new(),
            kind if is_armour(kind) => format!("armour class {}", item.power),
            _ => format!("damage 1 to {}", item.power),
        };
        [what, item.bonus.clone()].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(", ")
    };
    let list = |(&title, list): (&&'static str, i32)| {
        let thing = |(index, plus): (i32, i32)| {
            let plus = if goods.day.is_some() { plus } else { 0 };
            let item = &tables.items[index as usize];
            ShopItem {
                index,
                name: with_plus(&item.name, plus),
                price: smith_price(item.value, plus, false),
                what: describe(item),
                members: goods.members.iter().map(|m| compare_item(tables, index, m)).collect(),
            }
        };
        ShopList { title, items: counters.stock(area, list, goods.day.unwrap_or(1)).into_iter().map(thing).collect() }
    };
    (Some(ShopView { at, lists: SHOP_LISTS.iter().zip(SMITH_LISTS).map(list).collect() }), "")
}

pub fn with_plus(name: &str, plus: i32) -> String {
    if plus != 0 { format!("{name} +{plus}") } else { name.into() }
}

pub struct Hireling {
    pub name: &'static str,
    /// The class as the game numbers it (0 Knight ... 7 Barbarian).
    pub job: i32,
    /// The level the hireling starts at.
    pub level: i32,
    /// The town whose inn the hireling waits at, once free to hire (area number).
    pub inn: i32,
    /// Where the party meets or frees the hireling, in our own words (public lists).
    pub met: &'static str,
}
/// The 24 hirelings: names, classes and starting levels from the public lists (almarsguides.com
/// and dungeoncrawl-classics.com, which agree but for one class); the inn each waits at is the
/// game's own (+$10 of each record in its roster, read once from a saved game; not kept here).
pub static HIRELINGS: &[Hireling] = &[
    Hireling {
        name: "Sir Hyron",
        job: 0,
        level: 1,
        inn: 0,
        met: "held by kobolds in the cavern under Middlegate (0,15); their mother Nordonna asks for them",
    },
    Hireling {
        name: "Drog",
        job: 7,
        level: 1,
        inn: 0,
        met: "held with Sir Hyron in the cavern under Middlegate (0,15)",
    },
    Hireling {
        name: "H K Phooey",
        job: 6,
        level: 1,
        inn: 4,
        met: "met in Sandsobar (4,10) after a meal at the tavern",
    },
    Hireling {
        name: "Thund R.",
        job: 7,
        level: 3,
        inn: 3,
        met: "met in Vulcania (4,2) after a meal at the tavern and a fight",
    },
    Hireling { name: "Aeriel", job: 4, level: 3, inn: 3, met: "met with Thund R. in Vulcania (4,2)" },
    Hireling { name: "Big Bootay", job: 3, level: 5, inn: 1, met: "met in Atlantium (0,14)" },
    Hireling { name: "Cleogotcha", job: 2, level: 5, inn: 1, met: "met with Big Bootay in Atlantium (0,14)" },
    Hireling { name: "Harry Kari", job: 6, level: 6, inn: 0, met: "in the cavern under Vulcania (1,14)" },
    Hireling { name: "No Name", job: 1, level: 6, inn: 0, met: "with Harry Kari in the cavern under Vulcania (1,14)" },
    Hireling { name: "Gertrude", job: 7, level: 7, inn: 2, met: "freed in Tundara (15,10)" },
    Hireling { name: "Rat Fink", job: 5, level: 7, inn: 2, met: "freed with Gertrude in Tundara (15,10)" },
    Hireling { name: "Friar Fly", job: 3, level: 9, inn: 4, met: "in Castle Hillstone (8,4)" },
    Hireling { name: "Dark Mage", job: 4, level: 9, inn: 4, met: "with Friar Fly in Castle Hillstone (8,4)" },
    Hireling { name: "Red Duke", job: 1, level: 11, inn: 3, met: "in sector D1 (14,1)" },
    Hireling { name: "Dead Eye", job: 2, level: 11, inn: 3, met: "with Red Duke in sector D1 (14,1)" },
    Hireling { name: "Nakazawa", job: 6, level: 13, inn: 1, met: "in sector B4 (10,1)" },
    Hireling { name: "Sherman", job: 1, level: 13, inn: 1, met: "with Nakazawa in sector B4 (10,1)" },
    Hireling { name: "Flailer", job: 0, level: 14, inn: 1, met: "in sector A3 (8,1)" },
    Hireling { name: "Fumbler", job: 5, level: 16, inn: 1, met: "with Flailer in sector A3 (8,1)" },
    Hireling { name: "Sir Kill", job: 0, level: 15, inn: 2, met: "in Sarakin's Mine (7,2)" },
    Hireling { name: "Jed I", job: 2, level: 15, inn: 2, met: "with Sir Kill in Sarakin's Mine (7,2)" },
    Hireling { name: "Holy Moley", job: 3, level: 19, inn: 1, met: "in Dawn's Cavern (4,11)" },
    Hireling { name: "Slick Pick", job: 5, level: 25, inn: 1, met: "with Holy Moley in Dawn's Cavern (4,11)" },
    Hireling { name: "Mr. Wizard", job: 4, level: 21, inn: 4, met: "in sector D3 (1,14)" },
];

/// Names compared without case, spaces or full stops ("Mr. Wizard" and "Mr Wizard" are one).
pub fn name_key(name: &str) -> String {
    name.chars().filter(|c| !c.is_whitespace() && *c != '.').flat_map(char::to_lowercase).collect()
}

fn hireling(key: &str) -> Option<&'static Hireling> {
    HIRELINGS.iter().find(|x| name_key(x.name) == key)
}

pub struct HireLevels {
    pub value: &'static str,
    pub label: &'static str,
}
pub static HIRE_LEVELS: &[HireLevels] = &[
    HireLevels { value: "off", label: "Off" },
    HireLevels { value: "met", label: "Met" },
    HireLevels { value: "all", label: "All" },
];
/// The setting "Hirelings": off (as the original game), the ones met, or all 24.
pub fn hire_level(text: Option<&str>) -> &'static str {
    match text {
        Some("met") => "met",
        Some("all") => "all",
        _ => "off",
    }
}

/// What the companion keeps of a hireling met: the level last seen, and where and when first met.
#[derive(Clone, Debug, PartialEq)]
pub struct HireMet {
    pub level: i32,
    pub area: i32,
    pub day: i32,
    pub year: i32,
}

/// The hirelings met, fed with the party and the journal, and saved in hirelings.json.
#[derive(Default)]
pub struct HireRecord {
    pub met: std::collections::BTreeMap<String, HireMet>,
    pub changed: bool,
}

impl HireRecord {
    pub fn load(&mut self, saved: &Value) {
        for (key, v) in saved.as_object().into_iter().flatten() {
            let Some(level) = whole(&v["level"]).filter(|_| hireling(key).is_some()) else { continue };
            let number = |name: &str| whole(&v[name]);
            let met = HireMet { level, area: number("area").unwrap_or(-1), day: number("day").unwrap_or(0), year: number("year").unwrap_or(0) };
            self.met.insert(key.clone(), met);
        }
    }

    pub fn save(&self) -> Map<String, Value> {
        let met = |m: &HireMet| json!({ "level": m.level, "area": m.area, "day": m.day, "year": m.year });
        self.met.iter().map(|(key, m)| (key.clone(), met(m))).collect()
    }

    /// A member of the party, or a name in a line the game showed: either is a hireling met.
    pub fn see(&mut self, name: &str, level: Option<i32>, area: i32, when: Option<(i32, i32)>) {
        let key = name_key(name);
        let Some(known) = hireling(&key) else { return };
        let (day, year) = when.unwrap_or((0, 0));
        let new = HireMet { level: level.unwrap_or(known.level), area, day, year };
        match self.met.get_mut(&key) {
            None => {
                self.met.insert(key, new);
                self.changed = true;
            }
            Some(had) => {
                if let Some(level) = level.filter(|&l| l != had.level) {
                    had.level = level;
                    self.changed = true;
                }
            }
        }
    }

    /// Every hireling named in a text (the journal's lines).
    pub fn see_text(&mut self, text: &str, area: i32, when: Option<(i32, i32)>) {
        let flat = name_key(text);
        for x in HIRELINGS {
            let key = name_key(x.name);
            if key.len() >= 4 && flat.contains(&key) {
                self.see(x.name, None, area, when);
            }
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct HireLine {
    pub name: &'static str,
    pub job: &'static str,
    pub level: i32,
    /// The town whose inn the hireling waits at.
    pub waits: String,
    pub met: bool,
    pub in_party: bool,
    /// Where the party meets or frees the hireling (All only, and for the ones not yet met).
    pub r#where: &'static str,
}
say::fields!(HireLine { name, job, level, waits, met, in_party, r#where });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct HireView {
    pub on: bool,
    pub why: &'static str,
    pub lines: Vec<HireLine>,
    pub met_count: usize,
    /// In the party now.
    pub hired: Vec<&'static str>,
    /// The party's gold.
    pub gold: i64,
    /// The pay a day for the hirelings in the party, in words (the game's rule is not known).
    pub pay: &'static str,
}
say::fields!(HireView { on, why, lines, met_count, hired, gold, pay });

/// The hireling roster: Met, the hirelings met (and any in the party); All, the 24.
pub fn hire_view(record: &HireRecord, party: &[MemberView], level: &str) -> HireView {
    if level == "off" {
        return HireView { why: "The hireling roster is off, as in the original game (the Hirelings setting).", ..Default::default() };
    }
    let member = |x: &Hireling| party.iter().rfind(|m| name_key(&m.name) == name_key(x.name));
    let line = |x: &'static Hireling| {
        let (now, met) = (member(x), record.met.get(&name_key(x.name)));
        let known = now.is_some() || met.is_some();
        (known || level == "all").then(|| HireLine {
            name: x.name,
            job: CLASSES[x.job as usize],
            level: now.map(|m| m.level).or(met.map(|m| m.level)).unwrap_or(x.level),
            waits: place_name(x.inn),
            met: known,
            in_party: now.is_some(),
            r#where: if known { "" } else { x.met },
        })
    };
    let lines: Vec<_> = HIRELINGS.iter().filter_map(line).collect();
    let hired: Vec<_> = HIRELINGS.iter().filter(|x| member(x).is_some()).map(|x| x.name).collect();
    HireView {
        on: true,
        why: if lines.is_empty() { "No hireling met yet." } else { "" },
        lines,
        met_count: record.met.len(),
        gold: party.iter().map(|m| m.gold).sum(),
        pay: if hired.is_empty() {
            "No hireling in the party: nothing to pay."
        } else {
            "Pay a day: not known yet (it rises with the hireling's level and is paid at each rest)."
        },
        hired,
    }
}
