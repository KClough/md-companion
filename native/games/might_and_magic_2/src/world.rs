// SPDX-License-Identifier: GPL-3.0-only
//! Might and Magic II: the world map of the 20 outdoor sectors, the skills check, what's here, and the
//! calendar with its age warnings.

use crate::panels::{area_of, calendar_of, facing_of, on_map, party_skills, Automap, MemberView, CARTOGRAPHER, X, Y};
use crate::places::{is_sector, place_name, place_notes, sector_at, sector_label, HereLine, PLACE_NOTES, SECTOR_GRID, WORLD_SKILLS};
use shared::Bytes;

#[derive(Clone, Debug, PartialEq)]
pub struct WorldSector {
    pub area: i32,
    pub label: String,
    pub col: usize,
    pub row: usize,
    /// 256 numbers, row by row from y 0: the ground byte, or -1 for a square not on the map yet.
    pub cells: Vec<i32>,
}
say::fields!(WorldSector { area, label, col, row, cells });

#[derive(Clone, Debug, PartialEq)]
pub struct WorldMark {
    pub area: i32,
    pub x: i32,
    pub y: i32,
    /// "town", "castle" or "cave".
    pub mark: &'static str,
    pub text: &'static str,
}
say::fields!(WorldMark { area, x, y, mark, text });

#[derive(Clone, Debug, PartialEq)]
pub struct WorldParty {
    pub area: i32,
    pub x: i32,
    pub y: i32,
    pub facing: Option<&'static str>,
}
say::fields!(WorldParty { area, x, y, facing });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct WorldView {
    /// False when there is nothing to draw; `why` says so in a few words.
    pub on: bool,
    pub why: &'static str,
    /// The 20 sectors, north-west first.
    pub sectors: Vec<WorldSector>,
    /// The party's sector and square. Indoors: the square of the entrance, when the place notes have one; else None.
    pub party: Option<WorldParty>,
    /// Where the party is, in words ("Sector C2" or "Middlegate, in sector C2").
    pub r#where: String,
    /// Ways into towns, castles and caves the party has stood on or next to (every one at Full).
    pub marks: Vec<WorldMark>,
}
say::fields!(WorldView { on, why, sectors, party, r#where, marks });

fn ways() -> impl Iterator<Item = WorldMark> {
    let ways = PLACE_NOTES.iter().filter(|n| is_sector(n.area));
    ways.filter_map(|n| Some(WorldMark { area: n.area, x: n.x?, y: n.y?, mark: n.mark?, text: n.what }))
}

/// The world map: each sector from the squares the Automap setting lets the map show (outdoors
/// the companion's own record of squares stood on, and the game's).
pub fn world_view(ram: Option<&[u8]>, automap: &Automap, mode: &str, level: &str) -> WorldView {
    let off = |why| WorldView { why, ..Default::default() };
    let Some(ram) = ram.filter(|ram| on_map(ram)) else { return off("Start a game to see this.") };
    if mode == "off" {
        return off("The world map is off (the Automap setting)");
    }
    if mode == "with" && !party_skills(ram).iter().any(|(_, skills)| skills.contains(&CARTOGRAPHER)) {
        return off("Nobody in the party has the Cartographer skill. The Automap setting can show the map anyway.");
    }
    let sectors = SECTOR_GRID.iter().enumerate().flat_map(|(row, areas)| {
        let sector = move |(col, &area): (usize, &i32)| WorldSector {
            area,
            label: sector_label(col, row),
            col,
            row,
            cells: automap.cells(area, mode),
        };
        areas.iter().enumerate().map(sector)
    });
    let area = area_of(ram);
    let mut r#where = place_name(area);
    let party = if is_sector(area) {
        Some(WorldParty { area, x: ram.u8(X), y: ram.u8(Y), facing: facing_of(ram) })
    } else {
        // The entrance is the first mark that names the place.
        let way = ways().find(|w| w.text.contains(&r#where));
        if let Some((col, row)) = way.as_ref().and_then(|w| sector_at(w.area)) {
            r#where += &format!(", in sector {}", sector_label(col, row));
        }
        way.map(|w| WorldParty { area: w.area, x: w.x, y: w.y, facing: None })
    };
    let marks = ways().filter(|w| level == "full" || automap.near(w.area, w.x, w.y)).collect();
    WorldView { on: true, why: "", sectors: sectors.collect(), party, r#where, marks }
}

/// The colour of a kind of ground.
pub fn ground_colour(cell: i32) -> mdpages::ui::Colour {
    match cell >> 4 {
        // Grass.
        0 => [0x5a, 0x9a, 0x4e, 255],
        // A road, and what stands on it.
        1 => [0xc2, 0xa8, 0x6c, 255],
        // Trees.
        2 => [0x35, 0x78, 0x40, 255],
        // Open ground with a few trees.
        4 => [0x7d, 0xa8, 0x55, 255],
        // Dense forest.
        6 => [0x1c, 0x4a, 0x2a, 255],
        // Water.
        8 => [0x33, 0x66, 0xb8, 255],
        // An unknown kind of ground.
        _ => [0x8c, 0x86, 0x7c, 255],
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct SkillLine {
    pub name: &'static str,
    /// How many members have it, and who.
    pub have: usize,
    pub who: Vec<String>,
    /// How many the party needs before it works (0: it only helps its owner).
    pub need: i32,
    /// True when the party has as many as it needs.
    pub ok: bool,
    pub matters: &'static str,
    /// Where it is taught; "" unless the Place notes setting is Hints or Full.
    pub taught: &'static str,
}
say::fields!(SkillLine { name, have, who, need, ok, matters, taught });

/// What the party has and lacks against the skills the world asks for; the owner-only skills come last.
pub fn skills_check(ram: &[u8], level: &str) -> Vec<SkillLine> {
    let members = party_skills(ram);
    let line = |s: &crate::places::WorldSkill| {
        let who: Vec<_> = members.iter().filter(|(_, skills)| skills.contains(&s.number)).map(|(name, _)| name.clone()).collect();
        SkillLine {
            name: s.name,
            have: who.len(),
            ok: who.len() as i32 >= s.need.max(1),
            who,
            need: s.need,
            matters: s.matters,
            taught: if matches!(level, "hints" | "full") { s.taught } else { "" },
        }
    };
    WORLD_SKILLS.iter().map(line).collect()
}

#[derive(Clone, Debug, PartialEq)]
pub struct HereView {
    pub level: &'static str,
    pub area: i32,
    pub title: String,
    pub lines: Vec<HereLine>,
}
say::fields!(HereView { level, area, title, lines });

/// The place notes for the area the party is in, at the reveal level the setting asks for.
pub fn here_view(ram: Option<&[u8]>, automap: &Automap, level: &'static str) -> HereView {
    let Some(ram) = ram.filter(|ram| on_map(ram) && level != "off") else {
        return HereView { level, area: -1, title: String::new(), lines: vec![] };
    };
    let area = area_of(ram);
    HereView { level, area, title: place_name(area), lines: place_notes(area, level, |x, y| automap.near(area, x, y)) }
}

/// From the public PC manual (not measured here): natural death becomes possible when resting past about 80.
pub const AGE_WARN: i32 = 70;
pub const AGE_DANGER: i32 = 80;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct CalendarView {
    /// "Day 3, year 900", or "" when the calendar cannot be read.
    pub text: String,
    pub day: i32,
    pub year: i32,
    /// One line per member who is old, oldest first.
    pub warnings: Vec<String>,
}
say::fields!(CalendarView { text, day, year, warnings });

pub fn calendar_view(ram: &[u8], party: &[MemberView]) -> CalendarView {
    let mut old: Vec<_> = party.iter().filter(|m| m.age >= AGE_WARN).collect();
    old.sort_by_key(|m| -m.age);
    let warning = |m: &MemberView| {
        if m.age >= AGE_DANGER {
            format!("{} is {}: a rest can now end in death from old age.", m.name, m.age)
        } else {
            format!("{} is {}: old age (about {AGE_DANGER}) is {} years off.", m.name, m.age, AGE_DANGER - m.age)
        }
    };
    let warnings = old.into_iter().map(warning).collect();
    match calendar_of(ram) {
        Some((day, year)) => CalendarView { text: format!("Day {day}, year {year}"), day, year, warnings },
        None => CalendarView { warnings, ..Default::default() },
    }
}
