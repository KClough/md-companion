// SPDX-License-Identifier: GPL-3.0-only
//! What the second screen reads from work RAM.

use crate::buttons::types;
use crate::memory::*;
use shared::{Bytes, View};

/// The kinds of thing that are listed: a repair dock (as often as wanted), a repair of one use, a weapon to pick up.
const DOCK: i32 = 43;
const REPAIR: i32 = 200;
const FIND: i32 = 163;

#[derive(Clone, Copy, PartialEq)]
enum Unit {
    Shots,
    Seconds,
    Full,
    Free,
}

/// A special weapon. The game shows them as pictures only, so the names are ours. `needs` is the least power the game
/// fires one at, `takes` what a use takes, both from its own code; full power is `FULL_POWER`.
struct Kind {
    name: &'static str,
    does: &'static str,
    needs: i32,
    takes: i32,
    unit: Unit,
}

const fn kind(name: &'static str, does: &'static str, needs: i32, takes: i32, unit: Unit) -> Kind {
    Kind { name, does, needs, takes, unit }
}

/// In the game's own order.
const KINDS: [Kind; 8] = [
    kind("Flame", "short range", 32, 32, Unit::Shots),
    kind("Ground blast", "runs along the ground", 256, 256, Unit::Shots),
    kind("Homing laser", "turns to its targets", 64, 32, Unit::Shots),
    // 4 a turn of the game's clock, which runs at half the picture's speed, and 64 a hit.
    kind("Falcon", "flies out and hunts", 1, 4 * 30, Unit::Seconds),
    kind("Burst", "wide, all ways ahead", 256, 256, Unit::Shots),
    kind("Great beam", "whole width, after 2 s", FULL_POWER, FULL_POWER, Unit::Full),
    kind("Shield", "on and off, no damage", 512, 16 * 30, Unit::Seconds),
    kind("Plasma", "balls that seek", 128, 0, Unit::Free),
];

impl Kind {
    /// What the power there is now is good for.
    fn left(&self, power: i32) -> String {
        match self.unit {
            Unit::Full if power >= self.needs => "Ready".into(),
            Unit::Full => "Needs full power".into(),
            _ if power < self.needs => "Needs power".into(),
            Unit::Free => "Takes no power".into(),
            Unit::Seconds => format!("{} s", (power / self.takes).max(1)),
            Unit::Shots if power / self.takes == 1 => "1 shot".into(),
            Unit::Shots => format!("{} shots", power / self.takes),
        }
    }
}

#[derive(Clone)]
pub struct Weapon {
    pub name: &'static str,
    pub does: &'static str,
    pub chosen: bool,
    /// There is power enough to use it.
    pub ready: bool,
    pub left: String,
}
say::fields!(Weapon { name, does, chosen, ready, left });

#[derive(Clone)]
pub struct Find {
    pub what: &'static str,
    /// Screens of the console's width to the side; above or below.
    pub r#where: String,
}
say::fields!(Find { what, r#where });

#[derive(Clone)]
pub struct Status {
    pub health: i32,
    /// None in a stage without the bike.
    pub bike: Option<i32>,
    pub power: i32,
    /// Flight left before the booster overheats.
    pub flight: i32,
    /// Joined to the bike or the dock: the only time weapons change.
    pub joined: bool,
    pub weapons: Vec<Weapon>,
    /// The repairs and weapons lying in the stage, the nearest three.
    pub finds: Vec<Find>,
}
say::fields!(Status { health, bike, power, flight, joined, weapons, finds });

/// Per cent of the whole, rounded up.
fn share(now: i32, full: i32) -> i32 {
    ((now * 100 + full - 1) / full).clamp(0, 100)
}

fn finds(ram: &[u8]) -> Vec<Find> {
    let [x, y] = [ram.u16(PLAYER_X), ram.u16(PLAYER_Y)];
    let mut found = Vec::new();
    for i in 0..THING_COUNT {
        let at = THINGS + i * THING_SIZE;
        let thing = ram.u16(at);
        if ![DOCK, REPAIR, FIND].contains(&thing) {
            continue;
        }
        let what = match thing {
            DOCK => "Repair dock",
            REPAIR => "Repair, once",
            _ => {
                // A weapon picked up shrinks into the bike for a second before it is gone.
                let n = ram.u16(at + 0x14);
                match KINDS.get(n as usize) {
                    Some(weapon) if ram.u8(WEAPONS + n) == 0 => weapon.name,
                    _ => continue,
                }
            }
        };
        let across = ram.u16(at + 2) - x;
        let down = ram.u16(at + 6) - y;
        // Tenths of a screen of 320 pixels.
        let tenths = (across.abs() + 16) / 32;
        let side = if across < 0 { "left" } else { "right" };
        let mut place = match tenths {
            _ if across.abs() < 32 => "Here".to_string(),
            ..=1 => format!("Just {side}"),
            10 => format!("1 screen {side}"),
            _ if tenths % 10 == 0 => format!("{} screens {side}", tenths / 10),
            _ => format!("{}.{} screens {side}", tenths / 10, tenths % 10),
        };
        if down.abs() >= 48 {
            place += if down < 0 { ", above" } else { ", below" };
        }
        found.push((across.abs() + down.abs(), Find { what, r#where: place }));
    }
    found.sort_by_key(|&(away, _)| away);
    found.into_iter().take(3).map(|(_, find)| find).collect()
}

/// None outside a stage, and before there is a weapon.
fn status(ram: &[u8]) -> Option<Status> {
    if ram.u8(SCENE) != STAGE_PLAY {
        return None;
    }
    let power = ram.u16(POWER).min(FULL_POWER);
    let weapons: Vec<Weapon> = KINDS
        .iter()
        .zip(0..)
        .filter(|&(_, n)| ram.u8(WEAPONS + n) == 1)
        .map(|(kind, n)| Weapon {
            name: kind.name,
            does: kind.does,
            chosen: ram.u16(WEAPON) == n,
            ready: power >= kind.needs,
            left: kind.left(power),
        })
        .collect();
    (!weapons.is_empty()).then(|| Status {
        health: share(ram.u16(HEALTH), FULL_HEALTH),
        bike: (ram.u16(HAS_BIKE) != 0).then(|| share(ram.u16(BIKE_HEALTH), FULL_HEALTH)),
        power: share(power, FULL_POWER),
        flight: share(ram.u16(COOL), ALL_COOL),
        joined: ram.u16(JOINED) != 0,
        weapons,
        finds: finds(ram),
    })
}

#[derive(Clone, Default)]
pub struct Seen {
    pub game: Option<Status>,
}
say::fields!(Seen { game });

#[derive(Default)]
pub struct Reader {
    /// Whether the cartridge is one that is read, once looked at.
    known: Option<bool>,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let known = *self.known.get_or_insert_with(|| types(rom).is_some());
        Seen { game: known.then(|| status(ram)).flatten() }
    }
}
