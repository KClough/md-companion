// SPDX-License-Identifier: GPL-3.0-only
//! One moment of the game, read from work RAM.

use crate::addresses::Addresses;
use crate::cartridge::Cartridge;
use crate::fight::{combat, Combat};
use crate::point::{at, Point};
use crate::trade::{hold_value, Trade};
use shared::Bytes;

pub const CREW: i32 = 5;
pub const SKILLS: [&str; 5] = ["science", "navigation", "engineering", "communications", "medicine"];
pub const STATIONS: [&str; 5] = ["scienceOfficer", "navigator", "engineer", "communications", "doctor"];
pub const RACES: [&str; 5] = ["Human", "Velox", "Thrynn", "Elowan", "Android"];
const NAME: i32 = 8;
/// Planets of all systems, each with a word in the game's table.
pub const PLACES: i32 = 811;
pub const ITEMS: i32 = 17;
/// Elements in the hold; the last is the ship's fuel.
pub const ELEMENTS: usize = 22;
pub const FUEL: usize = 21;
/// The two marks of a place's word: logged with Interstel (set at $01BADA), and set at $01C50E.
pub const MARK_A: i32 = 0x8000;
pub const MARK_B: i32 = 0x4000;
const MINERALS: i32 = 0x7f;
/// One byte for each star * 8 + orbit - 1; a place's number counts those before it that are not 0 (ROM $1990A).
pub const PLACE_KINDS: i32 = 0x074da4;

/// Records of the objects of a star system, the star first: x and y in coarse units, and further on the orbit, 1 nearest.
pub const OBJECT: i32 = 38;
const OBJECT_ORBIT: i32 = 0x24;
const MOST_OBJECTS: i32 = 12;
/// Cubic metres a cargo pod takes.
pub const POD_ROOM: i32 = 50;

/// Two binary digits of ten. None for other bytes.
pub fn bcd(byte: i32) -> Option<i32> {
    (byte >> 4 < 10 && byte & 15 < 10).then_some((byte >> 4) * 10 + (byte & 15))
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Class {
    #[default]
    Unknown,
    Title,
    Starport,
    System,
    Hyperspace,
    Surface,
}

impl Class {
    pub fn read(ram: &[u8], a: &Addresses) -> Class {
        // The low byte only: the title's menu sets the high one to $FF, and a game loaded from a slot keeps it.
        match ram.u8(a.at.location_class + 1) {
            0 => Class::Title,
            1 => Class::Starport,
            2 => Class::System,
            3 => Class::Hyperspace,
            4 => Class::Surface,
            _ => Class::Unknown,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Class::Unknown => "unknown",
            Class::Title => "title",
            Class::Starport => "starport",
            Class::System => "system",
            Class::Hyperspace => "hyperspace",
            Class::Surface => "surface",
        }
    }
}

impl say::Say for Class {
    fn say(&self, at: &str, out: &mut String) {
        self.name().say(at, out)
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Object {
    pub index: i32,
    pub x: i32,
    pub y: i32,
}
say::fields!(Object { index, x, y });

impl Object {
    pub fn place(&self) -> Point {
        at(self.x, self.y)
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Location {
    pub class: Class,
    /// Which loop of the game runs, by the return addresses on the stack.
    pub screen: Option<&'static str>,
    /// On the galaxy's map; in a star system, the system's. None on the title screen and in a meeting, where the game uses
    /// the variable for something else.
    pub galaxy: Option<Point>,
    /// In the star system, in the game's fine units.
    pub in_system: Option<Point>,
    /// In flight, clockwise from up the screen.
    pub heading_degrees: Option<f64>,
    /// The star and its planets, in fine units. The game's own small map shows them as soon as a system is entered.
    pub system_objects: Vec<Object>,
    /// Held in orbit: the ship's place is the planet's.
    pub in_orbit: bool,
    /// The cursor of the landing site, in cells of the planet's map.
    pub landing_site: Option<Point>,
}
say::fields!(Location { class, screen, galaxy, in_system, heading_degrees, system_objects, in_orbit, landing_site });

#[derive(Clone, Debug, PartialEq)]
pub struct Stardate {
    pub hour: i32,
    pub day: i32,
    pub month: i32,
    pub year: i32,
    /// Since the first hour of 4620. A month has 30 days.
    pub hours_elapsed: i32,
    /// As the game prints it.
    pub text: String,
}
say::fields!(Stardate { hour, day, month, year, hours_elapsed, text });

#[derive(Clone, Debug, PartialEq)]
pub struct Ship {
    pub name: String,
    pub captain: String,
    pub balance: u32,
    /// In cubic metres.
    pub fuel: f64,
    pub engine_class: i32,
    pub shield_class: i32,
    pub armor_class: i32,
    /// A bit for each weapon, in the shop's order, and their names.
    pub weapon_id: i32,
    pub weapons: Vec<String>,
    pub cargo_pods: i32,
    pub mass_tons: i32,
    pub acceleration: i32,
    /// In cubic metres.
    pub hold_used: f64,
    pub hold_room: i32,
    pub armor_points: i32,
    pub shield_points: i32,
    /// Efficiency of each system in per cent, in the order of `fight::SYSTEMS`.
    pub systems: Vec<i32>,
}
say::fields!(Ship {
    name, captain, balance, fuel, engine_class, shield_class, armor_class, weapon_id, weapons, cargo_pods, mass_tons, acceleration,
    hold_used, hold_room, armor_points, shield_points, systems
});

/// The terrain vehicle: its fuel in per cent as its gauge shows it, and its hold in cubic metres.
#[derive(Clone, Debug, PartialEq)]
pub struct Vehicle {
    pub fuel: f64,
    pub cargo: f64,
    pub room: f64,
}
say::fields!(Vehicle { fuel, cargo, room });

/// Every planet's mineral number and number for life, by its place number.
#[derive(Clone, Debug, PartialEq)]
pub struct Minerals {
    pub numbers: Vec<i32>,
    pub bio: Vec<i32>,
    /// Tens of digs on this landing: the game takes them off the planet's number when the ship leaves (ROM $199CC).
    pub dig_tens: i32,
    pub landed_place: i32,
}
say::fields!(Minerals { numbers, bio, dig_tens, landed_place });

impl Minerals {
    /// A planet's number as it will be once the ship has left.
    pub fn now(&self, place: i32, on_surface: bool) -> Option<i32> {
        let number = *self.numbers.get(usize::try_from(place).ok()?)?;
        Some((number - if on_surface && place == self.landed_place { self.dig_tens } else { 0 }).max(0))
    }
}

/// In the order of `SKILLS`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Skills(pub [i32; 5]);

impl say::Say for Skills {
    fn say(&self, at: &str, out: &mut String) {
        say::named(SKILLS.iter().zip(&self.0).map(|(name, skill)| (name.to_string(), skill as &dyn say::Say)).collect(), at, out)
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Member {
    /// From 1, as the game numbers them.
    pub slot: i32,
    pub name: String,
    pub race: String,
    pub race_id: i32,
    pub vitality: i32,
    pub skills: Skills,
    pub station: Option<&'static str>,
}
say::fields!(Member { slot, name, race, race_id, vitality, skills, station });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct State {
    pub location: Location,
    pub stardate: Option<Stardate>,
    pub ship: Option<Ship>,
    pub vehicle: Option<Vehicle>,
    /// What the hold sells for.
    pub trade: Option<Trade>,
    pub combat: Option<Combat>,
    pub minerals: Option<Minerals>,
    pub crew: Vec<Member>,
    /// Who stands at each station, by slot, 0 for nobody. One member may hold several.
    pub posts: Vec<i32>,
    /// The tile number the print routine adds to a glyph.
    pub font_base: i32,
}

/// Text of up to `most` characters. The game's text is upper case; bytes from $60 are commands.
fn text(ram: &[u8], from: i32, most: i32) -> String {
    let bytes = (from..from + most).map(|at| ram.u8(at) as u8).take_while(|&b| b != 0 && b < 0x60);
    let text: String = bytes.map(|b| if b >= 32 { b as char } else { '?' }).collect();
    text.trim_end().to_string()
}

/// Whether `ret` is the address just after an instruction that calls.
pub fn follows_call(rom: &[u8], ret: u32) -> bool {
    if ret & 1 != 0 || ret < 0x206 || ret as usize > rom.len() {
        return false;
    }
    let word = |back: i32| rom.u16(ret as i32 - back);
    let (w2, w4) = (word(2), word(4));
    w2 & 0xff00 == 0x6100 && !matches!(w2 & 0xff, 0 | 0xff) // bsr.s
        || (0x4e90..=0x4e97).contains(&w2) // jsr (An)
        || matches!(w4, 0x6100 | 0x4eb8 | 0x4eba | 0x4ea8..=0x4eaf)
        || word(6) == 0x4eb9 // jsr abs.l
}

/// The return addresses on the stack, the outermost first.
fn stack(rom: &[u8], ram: &[u8], a: &Addresses) -> Vec<i32> {
    let slots = (0xff82..=a.at.stack_base).rev().step_by(2);
    slots.map(|at| ram.u32(at)).filter(|&v| (v as usize) < rom.len() && follows_call(rom, v)).take(6).map(|v| v as i32).collect()
}

/// Screens by the return addresses that stand on the stack, each a range in revision 01. The first tells which of the game's
/// outer loops runs, those after it narrow it down. The fifth of a command says whose menu it came from.
const SCREENS: &[(&str, &[(i32, i32)])] = &[
    ("title", &[(0x006e20, 0)]),
    ("starport.corridor", &[(0x006e44, 0), (0x013130, 0)]),
    ("starport.operations", &[(0x006e44, 0), (0x013154, 0), (0x013d62, 0x013ea0)]),
    ("starport.dockingBay", &[(0x006e44, 0), (0x013154, 0), (0x016efe, 0)]),
    ("starport.room", &[(0x006e44, 0), (0x013154, 0)]),
    ("starport", &[(0x006e44, 0)]),
    ("flight.command.scienceOfficer", &[(0x00b4ac, 0), (0x00bae6, 0), (0x00bbb4, 0), (0x00c8da, 0), (0x00c928, 0)]),
    ("flight.command.navigator", &[(0x00b4ac, 0), (0x00bae6, 0), (0x00bbb4, 0), (0x00c8da, 0), (0x00c938, 0)]),
    ("flight.command", &[(0x00b4ac, 0), (0x00bae6, 0), (0x00bbb4, 0), (0x00c8da, 0)]),
    ("flight.menu", &[(0x00b4ac, 0)]),
    ("flight", &[(0x00b41c, 0)]),
    // A message waits for a button.
    ("flight.message", &[(0x00b58e, 0)]),
    ("encounter", &[(0x00b582, 0)]),
];

fn screen(rom: &[u8], ram: &[u8], a: &Addresses) -> Option<&'static str> {
    let chain = stack(rom, ram, a);
    let hit = |&(from, to): &(i32, i32), v: i32| (a.code(from)..=a.code(to.max(from))).contains(&v);
    let fits = |wanted: &[(i32, i32)]| {
        let mut at = 0;
        chain.first().is_some_and(|&v| hit(&wanted[0], v))
            && wanted[1..].iter().all(|w| {
                // One stale entry may stand between two.
                let next = (at + 1..=at + 2).find(|&k| chain.get(k).is_some_and(|&v| hit(w, v)));
                at = next.unwrap_or(at);
                next.is_some()
            })
    };
    SCREENS.iter().find(|s| fits(s.1)).map(|s| s.0)
}

/// Empty when the count or a place looks wrong.
fn system_objects(ram: &[u8], a: &Addresses) -> Vec<Object> {
    let count = ram.u16(a.at.system_object_count);
    if !(1..=MOST_OBJECTS).contains(&count) {
        return Vec::new();
    }
    let read = |index: i32| {
        let record = a.at.system_objects + index * OBJECT;
        let (x, y) = (ram.u16(record), ram.u16(record + 2));
        ((1..256).contains(&x) && y < 256).then_some(Object { index, x: x * 32 - 118, y: (150 - y) * 32 - 80 })
    };
    (0..count).map(read).collect::<Option<_>>().unwrap_or_default()
}

fn stardate(ram: &[u8], a: &Addresses) -> Option<Stardate> {
    let read = |at: i32| bcd(ram.u8(at));
    let (hour, day) = (read(a.at.date_hour_bcd)?, read(a.at.date_day_bcd)?);
    let (month, year) = (read(a.at.date_month_bcd)?, 4600 + read(a.at.date_year_bcd)?);
    if hour > 23 || !(1..=30).contains(&day) || !(1..=12).contains(&month) {
        return None;
    }
    let hours_elapsed = (year - 4620) * 8640 + (month - 1) * 720 + (day - 1) * 24 + hour;
    Some(Stardate { hour, day, month, year, hours_elapsed, text: format!("{hour:02}:{day:02}-{month:02}-{year}") })
}

fn vehicle(ram: &[u8], a: &Addresses) -> Option<Vehicle> {
    let gauge = bcd(ram.u8(a.at.vehicle_fuel))? * 100 + bcd(ram.u8(a.at.vehicle_fuel + 1))?;
    // 0 before the vehicle is first set up.
    let room = Some(ram.u16(a.at.vehicle_room)).filter(|&r| r != 0)?;
    let tenths = |n: i32| n as f64 / 10.0;
    Some(Vehicle { fuel: tenths(gauge - 100).clamp(0.0, 100.0), cargo: tenths(ram.u16(a.at.vehicle_cargo)), room: tenths(room) })
}

fn crew(ram: &[u8], a: &Addresses) -> Vec<Member> {
    let posts = posts(ram, a);
    let read = |i: i32| {
        let race_id = ram.u8(a.at.crew_race + i);
        let skills = std::array::from_fn(|k| ram.u8(a.at.crew_skills + i * 5 + k as i32));
        Member {
            slot: i + 1,
            name: text(ram, a.at.crew_names + i * NAME, NAME),
            race: RACES.get(race_id as usize).map_or(format!("race {race_id}"), |r| r.to_string()),
            race_id,
            vitality: ram.u8(a.at.crew_vitality + i),
            skills: Skills(skills),
            station: posts.iter().position(|&p| p == i + 1).map(|k| STATIONS[k]),
        }
    };
    (0..ram.u8(a.at.crew_count).min(CREW)).map(read).collect()
}

fn posts(ram: &[u8], a: &Addresses) -> Vec<i32> {
    (0..STATIONS.len() as i32).map(|k| ram.u8(a.at.station_assignments + k)).collect()
}

impl State {
    pub fn read(rom: &[u8], ram: &[u8], c: &Cartridge) -> State {
        let a = c.a;
        let class = Class::read(ram, a);
        let started = !matches!(class, Class::Title | Class::Unknown);
        let screen = screen(rom, ram, a);
        let pair = |x: i32, y: i32| at(ram.u16(x), ram.u16(y));
        let flies = matches!(class, Class::System | Class::Hyperspace);
        let location = Location {
            class,
            screen,
            galaxy: match class {
                Class::Hyperspace => (screen != Some("encounter")).then(|| pair(a.at.coord_x, a.at.coord_y)),
                Class::System | Class::Surface => Some(pair(a.at.system_x, a.at.system_y)),
                _ => None,
            },
            in_system: (class == Class::System).then(|| pair(a.at.in_system_x, a.at.in_system_y)),
            heading_degrees: flies.then(|| (((ram.u16(a.at.heading) & 127) - 8) as f64 * 2.8125).rem_euclid(360.0)),
            system_objects: if class == Class::System { system_objects(ram, a) } else { Vec::new() },
            in_orbit: class == Class::System && ram.u8(a.at.in_orbit) == 1,
            landing_site: (class == Class::Surface).then(|| pair(a.at.landing_x, a.at.landing_y)),
        };
        let font_base = (ram.u16(a.at.font_attr) + ram.u16(a.at.font_base) + ram.u16(a.at.font_extra)) & 0x7ff;
        if !started {
            return State { location, font_base, ..State::default() };
        }
        let stardate = stardate(ram, a);
        let weapon_id = ram.u8(a.at.weapon_id);
        let weapons = c.port.iter().flat_map(|p| &p.weapons).enumerate().filter(|(i, _)| weapon_id >> i & 1 != 0);
        let ship = Ship {
            name: text(ram, a.at.ship_name, NAME),
            captain: text(ram, a.at.captain_name, NAME),
            balance: ram.u32(a.at.balance),
            fuel: ram.u16(a.at.fuel_tenths) as f64 / 10.0,
            engine_class: ram.u8(a.at.engine_class),
            shield_class: ram.u8(a.at.shield_class),
            armor_class: ram.u8(a.at.armor_class),
            weapon_id,
            weapons: weapons.map(|(_, w)| w.name.clone()).collect(),
            cargo_pods: ram.u8(a.at.cargo_pods),
            mass_tons: ram.u16(a.at.mass_tons),
            acceleration: ram.u16(a.at.acceleration),
            hold_used: ram.u16(a.at.hold_used) as f64 / 10.0,
            hold_room: ram.u8(a.at.cargo_pods) * POD_ROOM,
            armor_points: ram.u16(a.at.armor_points),
            shield_points: ram.u16(a.at.shield_points),
            systems: (0..6).map(|i| ram.u8(a.at.system_efficiency + i)).collect(),
        };
        let hold: [i32; ELEMENTS] = std::array::from_fn(|i| ram.u16(a.at.cargo_hold + 2 * i as i32));
        let place = |p: i32| ram.u16(a.at.places + 2 * p);
        State {
            trade: hold_value(c, hold, stardate.as_ref().map(|d| (d.month, d.day))),
            combat: if class == Class::Surface { None } else { combat(rom, ram, a) },
            vehicle: if class == Class::Surface { vehicle(ram, a) } else { None },
            minerals: Some(Minerals {
                numbers: (0..PLACES).map(|p| place(p) & MINERALS).collect(),
                bio: (0..PLACES).map(|p| place(p) >> 7 & 127).collect(),
                dig_tens: ram.u16(a.at.dig_tens),
                landed_place: ram.u16(a.at.place_landed),
            }),
            crew: crew(ram, a),
            posts: posts(ram, a),
            ship: Some(ship),
            location,
            stardate,
            font_base,
        }
    }
}

/// The place number of the planet whose record in the system's table stands at `record` (ROM $1990A).
pub fn place_of(rom: &[u8], ram: &[u8], a: &Addresses, record: i32) -> Option<i32> {
    let orbit = ram.u16(record + OBJECT_ORBIT);
    let kinds = usize::try_from(a.code(PLACE_KINDS)).ok()?;
    let before = (1..=8).contains(&orbit).then(|| (ram.u16(a.at.star_number) * 8 + orbit - 1) as usize)?;
    let place = rom.get(kinds..kinds + before)?.iter().filter(|&&kind| kind != 0).count() as i32;
    (place < PLACES).then_some(place)
}

/// The place number and the four elements of planet `index` of the system. None unless it is the planet the game last worked
/// out, with its scan (ROM $1B6C8).
pub fn planet_minerals(rom: &[u8], ram: &[u8], a: &Addresses, index: i32) -> Option<(i32, Vec<i32>)> {
    let record = a.at.system_objects + index * OBJECT;
    if ram.u32(a.at.planet_record) as i32 & 0xffff != record {
        return None;
    }
    let elements: Vec<i32> = (0..4).map(|i| ram.u8(a.at.planet_elements + i)).collect();
    let place = place_of(rom, ram, a, record)?;
    elements.iter().all(|&e| (e as usize) < ELEMENTS).then_some((place, elements))
}

/// The game's own record of the story, in numbers.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Story {
    /// Each found thing's state: 0 not found, 1 aboard, 2 gone, 3 in the vehicle, 4 in the starport's shop.
    pub items: Vec<i32>,
    /// The places with mark a, and with mark b.
    pub marks: [Vec<i32>; 2],
    pub flags: [i32; 3],
    /// The fuel's element in the hold and in the vehicle, in tenths.
    pub fuel: [i32; 2],
}

/// Why the story cannot be read: no game is running, or the table of places differs from the game's own copy of it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Unreadable {
    Title,
    Mirror,
}

impl Story {
    pub fn read(ram: &[u8], a: &Addresses) -> Result<Story, Unreadable> {
        if matches!(Class::read(ram, a), Class::Title | Class::Unknown) {
            return Err(Unreadable::Title);
        }
        let place = |table: i32, p: i32| ram.u16(table + 2 * p) & (MARK_A | MARK_B);
        if (0..PLACES).any(|p| place(a.at.places, p) != place(a.at.places_mirror, p)) {
            return Err(Unreadable::Mirror);
        }
        let with = |mark: i32| (0..PLACES).filter(|&p| place(a.at.places, p) & mark != 0).collect();
        Ok(Story {
            items: (0..ITEMS).map(|n| ram.u16(a.at.special_items + 2 * n)).collect(),
            marks: [with(MARK_A), with(MARK_B)],
            flags: [a.at.story_flag1, a.at.story_flag2, a.at.story_flag3].map(|at| ram.u8(at)),
            fuel: [a.at.cargo_hold, a.at.cargo_vehicle].map(|at| ram.u16(at + 2 * FUEL as i32)),
        })
    }
}

/// Things that a new game has in the shop, state 4 ($00AC0E, $00AC14). All others begin with 0.
const IN_SHOP: [i32; 2] = [11, 13];

/// Whether a thing in this state has been held: aboard, gone or in the vehicle, or sold to the shop.
pub fn item_held(item: i32, state: i32) -> bool {
    (1..=3).contains(&state) || state == 4 && !IN_SHOP.contains(&item)
}
