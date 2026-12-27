// SPDX-License-Identifier: GPL-3.0-only
//! What can be asked of the game now, read from work RAM: orders to the crew on the Bridge, a flight, a walk to one of the
//! starport's doors. `pilot` carries them out.

use crate::addresses::Addresses;
use crate::state::Object;
use crate::travel::number;
use crate::waits::calls;
use shared::Bytes;

/// The console's buttons, as `Genesis::set_buttons` takes them.
pub const UP: u32 = 1;
pub const DOWN: u32 = 2;
pub const LEFT: u32 = 4;
pub const RIGHT: u32 = 8;
pub const B: u32 = 16;
pub const C: u32 = 32;
pub const A: u32 = 64;
pub const START: u32 = 128;

pub const CREW_ROWS: i32 = 5;
/// Rows of each station's list.
pub const STATION_ROWS: [i32; 5] = [4, 4, 2, 2, 1];
pub const STATION_NAMES: [&str; 5] = ["Science", "Navigation", "Engineering", "Communications", "Doctor"];
/// Fuel (tenths) below which a flight is not started or carried on.
pub const FUEL_FLOOR: i32 = 20;

const STAR_SYSTEM: i32 = 2;
const HYPERSPACE: i32 = 3;

/// One order of a station's list.
#[derive(Debug, PartialEq)]
pub struct Order {
    pub id: &'static str,
    pub station: usize,
    pub row: i32,
    pub label: &'static str,
    /// It works only in orbit round a planet.
    pub in_orbit: bool,
}

const fn order(id: &'static str, station: usize, row: i32, label: &'static str, in_orbit: bool) -> Order {
    Order { id, station, row, label, in_orbit }
}

/// The distress call is left to the player's own hands.
pub static ORDERS: [Order; 11] = [
    order("scan", 0, 0, "Scan", true),
    order("analyse", 0, 1, "Analyse", true),
    order("logplanet", 0, 3, "Log planet", true),
    order("land", 1, 0, "Land", true),
    order("starmap", 1, 1, "Starmap", false),
    order("shields", 1, 2, "Shields", false),
    order("weapons", 1, 3, "Weapons", false),
    order("cargo", 2, 0, "Cargo", false),
    order("repair", 2, 1, "Repair", false),
    order("hail", 3, 0, "Hail", false),
    order("treat", 4, 0, "Treat", false),
];

/// A door of the starport and the middle of its stretch of the corridor.
#[derive(Debug, PartialEq)]
pub struct Door {
    pub id: &'static str,
    pub label: &'static str,
    pub x: i32,
}

pub static DOORS: [Door; 5] = [
    Door { id: "operations", label: "Operations", x: 168 },
    Door { id: "personnel", label: "Personnel", x: 276 },
    Door { id: "shipyard", label: "Ship Configuration", x: 392 },
    Door { id: "trade", label: "Trade Depot", x: 514 },
    Door { id: "dock", label: "Docking Bay", x: 646 },
];

/// Whether this cartridge has the frame wait where it should be, and the loops that call it.
pub fn is_known(rom: &[u8], a: &Addresses) -> bool {
    let wait = a.rom.wait_frame;
    rom.len() >= 0x40000
        && rom.u16(wait) == 0x2038
        && rom.u16(wait + 2) == 0x8006
        && calls(rom, a.rom.flight_idle, wait)
        && calls(rom, a.rom.list_wait, wait)
}

/// Where the game waits, as far as the Bridge goes. Anything not surely known is `Other`, with the reason.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum At {
    Flight,
    Crew { row: i32 },
    Station { station: usize, row: i32 },
    Other(&'static str),
}

fn class(ram: &[u8], a: &Addresses) -> i32 {
    ram.u8(a.ram.location_class + 1)
}

/// The station whose list, or whose order, is the innermost call.
fn station(ram: &[u8], a: &Addresses) -> Option<usize> {
    let from = ram.address(a.ram.stack_top - 16) - a.rom.station_first;
    (from >= 0 && from % 16 == 0 && from / 16 < 5).then_some((from / 16) as usize)
}

pub fn at(ram: &[u8], a: &Addresses) -> At {
    match class(ram, a) {
        STAR_SYSTEM | HYPERSPACE => {}
        4 => return At::Other("the ship is on a planet"),
        1 => return At::Other("the ship is in the starport"),
        _ => return At::Other("no game in flight"),
    }
    let top = a.ram.stack_top;
    let bottom = ram.address(top);
    if bottom == a.rom.flight_idle {
        return At::Flight;
    } else if bottom != a.rom.bridge {
        return At::Other(if bottom == a.rom.message || bottom == a.rom.encounter { busy(bottom, a) } else { "the game is busy" });
    }
    let (row, last, draw) = (ram.u16(a.ram.list_row), ram.u16(a.ram.list_last), ram.address(a.ram.list_draw));
    let listed = ram.u8(a.ram.list_open) == 1 && row & 7 == 0 && row <= last;
    let called = ram.address(top - 12);
    let waits = |depth: i32| ram.address(top - depth) == a.rom.list_wait;
    if listed && called == a.rom.crew_call && waits(16) && draw == a.rom.crew_draw && last == 8 * (CREW_ROWS - 1) {
        return At::Crew { row: row >> 3 };
    }
    if let Some(n) = station(ram, a).filter(|_| listed && called == a.rom.station_call && waits(24)) {
        if ram.address(top - 20) == a.rom.station_waits[n] && draw == a.rom.station_draws[n] && last == 8 * (STATION_ROWS[n] - 1) {
            return At::Station { station: n, row: row >> 3 };
        }
    }
    At::Other("a command or another menu is open")
}

/// The station whose order is being carried out: its own window is open, not the list.
pub fn at_work(ram: &[u8], a: &Addresses) -> Option<usize> {
    let top = a.ram.stack_top;
    let is_order = ram.address(top) == a.rom.bridge && ram.address(top - 12) == a.rom.station_call && matches!(at(ram, a), At::Other(_));
    station(ram, a).filter(|_| is_order)
}

/// Why an order cannot be given now, or "". `closes`: the window that is open is one that C closes first.
pub fn order_refused(ram: &[u8], order: &Order, a: &Addresses, closes: bool) -> &'static str {
    match if closes { At::Flight } else { at(ram, a) } {
        At::Other(why) => why,
        At::Station { station, .. } if station != order.station => "another station's list is open",
        _ if order.in_orbit && ram.u8(a.ram.in_orbit) != 1 => "only in orbit round a planet",
        _ => "",
    }
}

/// The crew's place along the corridor (144 to 719), while the game waits there.
pub fn in_corridor(ram: &[u8], a: &Addresses) -> Option<i32> {
    let top = a.ram.stack_top;
    let is_there = class(ram, a) == 1 && ram.address(top) == a.rom.starport && ram.address(top - 4) == a.rom.corridor;
    is_there.then(|| ram.u16(a.ram.walker_x) - ram.s16(a.ram.corridor_scroll))
}

/// Whether the crew is in one of the starport's rooms.
pub fn in_room(ram: &[u8], a: &Addresses) -> bool {
    let top = a.ram.stack_top;
    class(ram, a) == 1 && ram.address(top) == a.rom.starport && ram.address(top - 4) == a.rom.room
}

pub fn door_refused(ram: &[u8], a: &Addresses) -> &'static str {
    if in_corridor(ram, a).is_some() {
        ""
    } else if class(ram, a) == 1 {
        "only in the starport's corridor"
    } else {
        "only in the starport"
    }
}

/// A star or a planet in the units of the system's own table, y to the north.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Sphere {
    /// Its record; 0 is the star.
    pub index: i32,
    pub x: i32,
    pub y: i32,
}

/// The star and the planets of the system the ship is in; empty outside one.
pub fn spheres(ram: &[u8], a: &Addresses) -> Vec<Sphere> {
    let count = ram.u16(a.ram.object_count);
    if class(ram, a) != STAR_SYSTEM || !(1..=12).contains(&count) {
        return Vec::new();
    }
    let read = |index: i32| {
        let at = a.ram.objects + index * crate::state::OBJECT;
        let (x, y) = (ram.u16(at), ram.u16(at + 2));
        ((1..=255).contains(&x) && y <= 255).then_some(Sphere { index, x, y })
    };
    (0..count).map(read).collect::<Option<_>>().unwrap_or_default()
}

/// The planets outward from the star, each with the number the log gives it.
pub fn planets(ram: &[u8], a: &Addresses) -> Vec<(i32, Sphere)> {
    let all = spheres(ram, a);
    if all.len() < 2 {
        return Vec::new();
    }
    let fine: Vec<Object> = all.iter().map(|o| Object { index: o.index, x: o.x * 32 - 118, y: (150 - o.y) * 32 - 80 }).collect();
    let mut out: Vec<(i32, Sphere)> =
        number(&fine).into_iter().filter_map(|(n, o)| Some((n, *all.iter().find(|s| s.index == o.index && s.index > 0)?))).collect();
    out.sort_by_key(|p| p.0);
    out
}

/// What the game does instead of flying, by the outermost return address.
pub fn busy(bottom: i32, a: &Addresses) -> &'static str {
    if bottom == a.rom.message {
        "the game is showing a message"
    } else if bottom == a.rom.encounter {
        "another ship is here"
    } else if bottom == a.rom.bridge {
        "a menu is open"
    } else {
        "the game is doing something else"
    }
}

/// Why no flight can be started now, or "".
pub fn flight_refused(ram: &[u8], a: &Addresses) -> &'static str {
    match class(ram, a) {
        STAR_SYSTEM | HYPERSPACE => {}
        4 => return "the ship is on a planet",
        1 => return "the ship is in the starport",
        _ => return "no game in flight",
    }
    let bottom = ram.address(a.ram.stack_top);
    if bottom != a.rom.flight_idle {
        busy(bottom, a)
    } else if ram.u16(a.ram.fuel) <= FUEL_FLOOR {
        "the fuel is nearly gone"
    } else {
        ""
    }
}

/// The same for a flight inside a star system, which takes no fuel.
pub fn local_refused(ram: &[u8], a: &Addresses) -> &'static str {
    if class(ram, a) == HYPERSPACE {
        return "the ship is in hyperspace";
    }
    match flight_refused(ram, a) {
        "the fuel is nearly gone" => "",
        "" if spheres(ram, a).len() < 2 => "the system's table is not readable",
        why => why,
    }
}
