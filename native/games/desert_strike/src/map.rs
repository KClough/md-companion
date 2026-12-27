// SPDX-License-Identifier: GPL-3.0-only
//! What the map and the list of missions show: the level in squares of 8 by 8 cells, what the game's records mark on it,
//! and each mission with the game's own words for it.

use crate::facts::*;
use crate::level::{header_of, in_rom, placements, read_level, Piece, Tiles};
use crate::objects::{entry_of, is_revealed, map_list, mission_of, structures, things, MapEntry};
use crate::pause::{entry_page, mission_states, order, structure_entry, thing_entry};
use crate::status::Craft;
use crate::words::plain_name;
use shared::Bytes;
use std::collections::HashMap;

/// World pixels to a square.
pub const SQUARE: f32 = 64.0;

#[derive(Clone, Default, PartialEq)]
pub struct LevelView {
    pub on: bool,
    /// From 1.
    pub campaign: i32,
    /// In squares.
    pub width: i32,
    pub height: i32,
    /// A digit for each square: 0 nothing, 1 sea, 2 sea and land, 3 land.
    pub squares: String,
    /// Three hexadecimal digits for each square, red, green and blue, "000" for nothing: where the level's own tiles and
    /// colours give them.
    pub colours: Option<String>,
    pub at: Option<Here>,
    /// None while the records do not read.
    pub legend: Option<Vec<Line>>,
    pub marks: Option<Vec<Mark>>,
    /// The order the Status page always gives.
    pub order: Option<String>,
}
say::fields!(LevelView { on, campaign, width, height, squares, colours, at, legend, marks, order });

/// The player: in tenths of a square, and the way it faces in degrees, 0 east and 90 south.
#[derive(Clone, Copy, PartialEq)]
pub struct Here {
    pub x: i32,
    pub y: i32,
    pub angle: i32,
}
say::fields!(Here { x, y, angle });

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Goal,
    Enemy,
    Fuel,
    Ammo,
    Armour,
    People,
    Landing,
    Structure,
}

impl Kind {
    pub fn name(self) -> &'static str {
        ["goal", "enemy", "fuel", "ammo", "armour", "people", "landing", "structure"][self as usize]
    }
}

impl say::Say for Kind {
    fn say(&self, at: &str, out: &mut String) {
        self.name().say(at, out);
    }
}

/// A line of the map's key.
#[derive(Clone, PartialEq)]
pub struct Line {
    pub name: String,
    pub r#type: Kind,
    /// From 1; 0 for what is no mission.
    pub mission: i32,
    /// How many the level holds and how many are left: 0 and 0 for a mission whose targets the records do not name.
    pub total: i32,
    pub left: i32,
    /// Its targets are to be kept.
    pub protect: Option<bool>,
    /// The game has not revealed the mission yet: it is left out, and its buildings are marked as buildings.
    pub hidden: Option<bool>,
    /// The game's word for a mission now, whether it counts as done, and how many of how many for one that is counted.
    pub state: Option<String>,
    pub done: Option<bool>,
    pub count: Option<[i32; 2]>,
    /// From the Mission page, as the cartridge has it.
    pub title: Option<String>,
    pub armour: Option<i32>,
    pub notes: Option<Vec<String>>,
    pub brief: Option<String>,
    /// The armour of each target still standing.
    pub targets: Option<Vec<i32>>,
}
say::fields!(Line { name, r#type, mission, total, left, protect, hidden, state, done, count, title, armour, notes, brief, targets });

impl Line {
    fn new(name: &str, r#type: Kind) -> Line {
        Line {
            name: name.into(),
            r#type,
            mission: 0,
            total: 0,
            left: 0,
            protect: None,
            hidden: None,
            state: None,
            done: None,
            count: None,
            title: None,
            armour: None,
            notes: None,
            brief: None,
            targets: None,
        }
    }

    pub fn is_hidden(&self) -> bool {
        self.hidden == Some(true)
    }

    /// The name under which the player hides its marks: each kind of enemy has its own.
    pub fn key(&self) -> String {
        if self.r#type == Kind::Enemy { format!("enemy:{}", self.name) } else { self.r#type.name().into() }
    }
}

#[derive(Clone, Copy, PartialEq)]
pub struct Mark {
    /// The line of the key.
    pub line: usize,
    /// In tenths of a square.
    pub x: i32,
    pub y: i32,
    /// Destroyed or taken.
    pub gone: bool,
    /// For a building of a mission not yet revealed, the line it is drawn as.
    pub other: Option<usize>,
}

impl say::Say for Mark {
    fn say(&self, at: &str, out: &mut String) {
        let mut all = vec![self.line as i32, self.x, self.y, self.gone as i32];
        all.extend(self.other.map(|line| line as i32));
        all.say(at, out);
    }
}

/// World pixels in tenths of a square, to the nearest.
pub fn tenths(pixels: i32) -> i32 {
    (pixels * 20 + 64).div_euclid(128)
}

/// Which line a thing is on. The map list leaves two kinds out, whose lines are added when first needed.
#[derive(Clone, Copy, PartialEq)]
enum On {
    Line(usize),
    Armour,
    People,
}

/// The key and the marks being made.
struct Making {
    legend: Vec<Line>,
    marks: Vec<Mark>,
    armour: Option<usize>,
    people: Option<usize>,
}

impl Making {
    fn line(&mut self, on: On) -> usize {
        let Making { legend, armour, people, .. } = self;
        let (kept, name, kind) = match on {
            On::Line(line) => return line,
            On::Armour => (armour, "Armour repair", Kind::Armour),
            On::People => (people, "People to rescue", Kind::People),
        };
        *kept.get_or_insert_with(|| {
            legend.push(Line::new(name, kind));
            legend.len() - 1
        })
    }

    fn place(&mut self, line: usize, x: i32, y: i32, gone: bool, other: Option<usize>) {
        let own = &mut self.legend[line];
        own.total += 1;
        own.left += !gone as i32;
        self.marks.push(Mark { line, x: tenths(x), y: tenths(y), gone, other });
    }

    fn target(&mut self, line: usize, armour: i32, gone: bool) {
        let own = &mut self.legend[line];
        if own.mission > 0 && !gone {
            own.targets.get_or_insert_default().push(armour);
        }
    }
}

struct Seen {
    on: On,
    x: i32,
    y: i32,
}

/// Frames between two looks at more than this are a jump in time.
const JUMP: u64 = 600;

pub struct Book {
    strike: &'static Strike,
    /// The level in squares, by the campaign and the address of its list of tile sets: on a campaign's first frames that can
    /// still be the last one's.
    bases: HashMap<(i32, i32), LevelView>,
    /// The campaign's map list, with its key as it is before anything is counted.
    list: Option<(i32, Vec<MapEntry>, Vec<Line>)>,
    order: Option<Option<String>>,
    /// The things met in this campaign: where a game clears the record of one that is over, it is still marked.
    seen: Vec<Seen>,
    seen_at: HashMap<i32, usize>,
    seen_campaign: i32,
    frame: Option<u64>,
    lives: i32,
    /// The take-off scroll's timer as last read, and whether it has started over since the ship began to sail.
    timer: i32,
    wrapped: bool,
}

impl Book {
    pub fn new(strike: &'static Strike) -> Book {
        Book {
            strike,
            bases: HashMap::new(),
            list: None,
            order: None,
            seen: Vec::new(),
            seen_at: HashMap::new(),
            seen_campaign: -1,
            frame: None,
            lives: -1,
            timer: 0x10000,
            wrapped: false,
        }
    }

    /// The game was switched off or on, or went back in time.
    pub fn reset(&mut self) {
        self.forget();
        (self.frame, self.lives) = (None, -1);
    }

    fn forget(&mut self) {
        self.seen.clear();
        self.seen_at.clear();
    }

    pub fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64, lives: i32) -> LevelView {
        let strike = self.strike;
        // A jump in time or a new game.
        if self.frame.is_some_and(|last| frame < last || frame - last > JUMP) || self.lives == 0 && lives > 0 {
            self.forget();
        }
        (self.frame, self.lives) = (Some(frame), lives);
        let campaign = ram.u16(strike.level.campaign);
        let mut view = self.base(rom, ram, campaign);
        if !view.on {
            return view;
        }
        if let Some(p) = &strike.helicopter.parked {
            let timer = ram.u16(p.timer);
            self.wrapped = ram.u16(p.state_at) == p.sailing && (self.wrapped || timer > self.timer);
            self.timer = timer;
        }
        let inside = |at: f64, squares: i32| at >= 0.0 && at < f64::from(squares * 64);
        let craft = Craft::read(ram, strike, self.wrapped).filter(|c| inside(c.x, view.width) && inside(c.y, view.height));
        let tenths = |at: f64| (at / 64.0 * 10.0 + 0.5).floor() as i32;
        view.at = craft.map(|c| Here { x: tenths(c.x), y: tenths(c.y), angle: c.angle() });
        self.mark(&mut view, rom, ram, campaign);
        view.order = self.order.get_or_insert_with(|| order(rom, strike)).clone();
        view
    }

    fn mark(&mut self, view: &mut LevelView, rom: &[u8], ram: &[u8], campaign: i32) {
        let strike = self.strike;
        let facts = &strike.objects;
        if self.list.as_ref().is_none_or(|l| l.0 != campaign) {
            let list = map_list(rom, facts, strike.level.campaigns, campaign);
            let lines = list.iter().map(|e| line_of(rom, facts, campaign, e)).collect();
            self.list = Some((campaign, list, lines));
        }
        let Some((_, list, lines)) = &self.list else { return };
        let things = things(ram, rom, facts);
        let mut buildings = structures(ram, rom, facts);
        buildings.retain(|s| s.target && s.present);
        if things.is_empty() && buildings.is_empty() {
            return;
        }
        let mut now = Making { legend: lines.clone(), marks: Vec::new(), armour: None, people: None };
        let states = mission_states(ram, rom, strike);
        for (line, entry) in now.legend.iter_mut().zip(list).filter(|(line, _)| line.mission > 0) {
            line.hidden = (!is_revealed(ram, entry, facts, campaign)).then_some(true);
            if let Some(state) = states.get(line.mission as usize - 1) {
                line.state = Some(state.state.clone());
                line.done = Some(state.done);
                line.count = state.count;
            }
        }
        // Buildings first, so that what stands on or in them is drawn over them.
        if !buildings.is_empty() {
            now.legend.push(Line::new("Buildings", Kind::Structure));
            let plain = now.legend.len() - 1;
            for s in &buildings {
                let tagged = structure_entry(ram, rom, strike, list, s);
                let mission = tagged.or_else(|| mission_of(list, s).filter(|_| !strike.pause.tags.first));
                // The target of a hidden mission is still a building, as on the game's own map.
                let other = mission.filter(|&m| now.legend[m].is_hidden()).map(|_| plain);
                now.place(mission.unwrap_or(plain), s.x, s.y, s.destroyed, other);
                if let Some(mission) = mission {
                    now.target(mission, s.armour, s.destroyed);
                }
            }
        }
        if self.seen_campaign != campaign {
            self.seen.clear();
            self.seen_at.clear();
            self.seen_campaign = campaign;
        }
        let mut there = vec![false; self.seen.len()];
        for t in &things {
            let tagged = thing_entry(ram, rom, strike, list, t);
            let own = tagged.filter(|_| strike.pause.tags.first).or_else(|| entry_of(list, t)).map(On::Line);
            let armour = facts.kinds.armour.contains(&t.kind).then_some(On::Armour);
            let person = facts.people_types.contains(&t.pickup).then_some(On::People);
            let Some(on) = own.or(armour).or(person).or(tagged.map(On::Line)) else { continue };
            let seen = Seen { on, x: t.x, y: t.y };
            match self.seen_at.get(&t.at) {
                Some(&n) => (self.seen[n], there[n]) = (seen, true),
                None => {
                    self.seen_at.insert(t.at, self.seen.len());
                    self.seen.push(seen);
                    there.push(true);
                }
            }
            let line = now.line(on);
            // A landing zone has no armour to lose, and a person is gone when taken, not when hurt.
            let gone = if on == On::People { t.taken } else { now.legend[line].r#type != Kind::Landing && t.armour <= 0 };
            now.place(line, t.x, t.y, gone, None);
            now.target(line, t.armour, gone);
        }
        if facts.records.thing_gaps {
            for (seen, _) in self.seen.iter().zip(there).filter(|(_, there)| !there) {
                let line = now.line(seen.on);
                now.place(line, seen.x, seen.y, true, None);
            }
        }
        (view.legend, view.marks) = (Some(now.legend), Some(now.marks));
    }

    /// The level in squares.
    fn base(&mut self, rom: &[u8], ram: &[u8], campaign: i32) -> LevelView {
        let strike = self.strike;
        let fixed = strike.level.start.is_some();
        let sets = strike.objects.tile_sets;
        let key = (campaign, if fixed { 0 } else { ram.address(sets) });
        if let Some(view) = self.bases.get(&key) {
            return view.clone();
        }
        let now = (!fixed).then_some((ram, sets));
        let Some(level) = read_level(rom, &strike.level, campaign, now, &mut |_| None) else {
            return LevelView { campaign: campaign + 1, ..LevelView::default() };
        };
        let (width, height) = (level.width >> 3, level.height >> 3);
        let square = |x: i32, y: i32| {
            let cells = (0..64).map(|n| ((y * 8 + n / 8) * level.width + x * 8 + n % 8) as usize);
            let (mut wet, mut none) = (0, 0);
            for at in cells {
                let entry = level.cells[at];
                none += (entry < 0) as i32;
                // The pieces of words hold the shore's land too, in another palette line.
                wet += (entry >= 0 && level.words[at] && entry >> 13 & 3 == 0) as i32;
            }
            match (none, wet) {
                (64, _) => '0',
                (_, 64) => '1',
                (_, 0) => '3',
                _ => '2',
            }
        };
        let squares = (0..height).flat_map(|y| (0..width).map(move |x| (x, y))).map(|(x, y)| square(x, y)).collect();
        let colours = level_colours(rom, strike, campaign, ram);
        let view = LevelView { on: true, campaign: campaign + 1, width, height, squares, colours, ..LevelView::default() };
        if self.bases.len() >= 16 {
            self.bases.clear();
        }
        self.bases.insert(key, view.clone());
        view
    }
}

fn line_of(rom: &[u8], facts: &ObjectFacts, campaign: i32, e: &MapEntry) -> Line {
    let kinds = &facts.kinds;
    let kind = [(kinds.ammo, Kind::Ammo), (kinds.fuel, Kind::Fuel), (kinds.armour, Kind::Armour), (kinds.people, Kind::People), (kinds.landing, Kind::Landing)]
        .into_iter()
        .find(|(numbers, _)| numbers.contains(&e.kind))
        .map_or(Kind::Enemy, |(_, kind)| kind);
    let page = entry_page(rom, e.page);
    Line {
        mission: e.mission,
        protect: (e.mission > 0 && facts.protect.contains(&(campaign, e.mission))).then_some(true),
        title: page.title,
        armour: page.armour,
        notes: page.notes,
        brief: page.brief,
        ..Line::new(&plain_name(&e.name), if e.mission > 0 { Kind::Goal } else { kind })
    }
}

/// The average colour of each square, from the tiles and the colours in the cartridge: for a level whose header has them.
fn level_colours(rom: &[u8], strike: &Strike, campaign: i32, ram: &[u8]) -> Option<String> {
    let Colours::Header(at) = strike.level.colours else { return None };
    let header = header_of(rom, &strike.level, campaign)?;
    let places = placements(rom, &strike.level, header)?;
    let (colours, sets) = (rom.address(header + at), ram.address(strike.objects.tile_sets));
    if !in_rom(rom, colours, 128) || !in_rom(rom, sets, 1) {
        return None;
    }
    let (width, height) = (places.width >> 3, places.height >> 3);
    // Red, green, blue and the number of dots of each square. Colour 0 shows what is behind and does not count.
    let mut sums = vec![[0i64; 4]; (width * height) as usize];
    let mut top = 0f64;
    let mut cells: HashMap<usize, [i64; 4]> = HashMap::new();
    let mut tiles = Tiles::default();
    let mut known: HashMap<(i32, i32), [i64; 4]> = HashMap::new();
    for (header, x0, y0) in places.list {
        let piece = Piece::read(rom, header)?;
        let at = sets + rom.u16(header + 4);
        let set = rom.address(at);
        if !in_rom(rom, at, 4) || !in_rom(rom, set, 0x1e) {
            continue;
        }
        for y in 0..piece.height.min(places.height - y0) {
            for x in 0..piece.width.min(places.width - x0) {
                let c = piece.cell(x, y);
                if piece.bytes && c == 0 {
                    continue;
                }
                let entry = (c + piece.add) & 0x67ff;
                let sum = *known.entry((set, entry)).or_insert_with(|| {
                    let mut sum = [0; 4];
                    let from = (entry & 0x7ff) as usize * 16;
                    let words = tiles.of(rom, set).get(from..from + 16).unwrap_or(&[]);
                    for colour in words.iter().flat_map(|w| [w >> 12, w >> 8 & 15, w >> 4 & 15, w & 15]).filter(|&c| c != 0) {
                        let word = rom.u16(colours + (entry >> 13 & 3) * 32 + i32::from(colour) * 2);
                        for (part, shift) in [0, 4, 8].into_iter().enumerate() {
                            sum[part] += i64::from((word >> shift & 0xe) * 17);
                        }
                        sum[3] += 1;
                    }
                    sum
                });
                let (gx, gy) = (x0 + x, y0 + y);
                let cell = cells.entry((gy * places.width + gx) as usize).or_default();
                let square = &mut sums[((gy >> 3) * width + (gx >> 3)) as usize];
                for i in 0..4 {
                    cell[i] += sum[i];
                    square[i] += sum[i];
                }
            }
        }
    }
    // A night campaign is brightened, its lightest channel to full.
    for [r, g, b, n] in cells.into_values().filter(|c| c[3] > 0) {
        top = top.max(r.max(g).max(b) as f64 / n as f64);
    }
    let lift = if top > 0.0 && top < 120.0 { 238.0 / top } else { 1.0 };
    let digit = |sum: i64, n: i64| ((sum as f64 * (lift / n as f64 / 17.0) + 0.5).floor() as i64).min(15);
    let square = |s: &[i64; 4]| if s[3] == 0 { "000".into() } else { format!("{:x}{:x}{:x}", digit(s[0], s[3]), digit(s[1], s[3]), digit(s[2], s[3])) };
    Some(sums.iter().map(square).collect())
}
