// SPDX-License-Identifier: GPL-3.0-only
//! What Herzog Zwei's units can do and what their orders really are: the figures from the game's own tables, the rest from
//! its code.
//!
//! The tables lie at the same place in both cartridges: UnitStats $5DC00 ($20 bytes a type: price +$08, armour +$0A, size
//! +$0C, shots +$0D, fuel +$0E, speed +$11, fuel a step +$13, a shot's speed +$14, life +$15, wait +$16 and harm +$17, sight
//! +$18, time to build +$19, missiles +$1A and the wait between two +$1D, orders +$1E) and OrderInfo $5DE20. How the game
//! uses them, each read in its code and tried on the running game with units put down for it:
//! - A unit thinks every 12 frames, and fires on every fourth thought, or the eighth when its wait is longer than four (in
//!   front of the other HQ on every second one): 48 or 96 frames between shots. A missile follows the last after its own wait.
//! - A shot takes its harm off the armour; what falls below nought is destroyed, so 64 armour stands four shots of 16 and
//!   goes at the fifth. The gun turret fires two shots at a time.
//! - A unit moves speed / 8 pixels every second frame on open ground, and each new 8-pixel step costs its fuel.
//! - A shot flies speed / 8 pixels a frame for its life; a unit looks for foes `sight` squares round it.
//! - A missile only ever flies at the other side's mech, in either form, from 256 pixels.
//! - A shot at an HQ takes half its harm. The computer's shots harm half as much again (type C, or in types A and B once it is
//!   hard pressed) or twice as much (type D), and its HQ then loses a quarter or a half less.

use crate::panels::{Unit, FLAGS, MAX_ARMOUR, MAX_HQ, MECHS, SQUARE_PIXELS, UNIT_NAMES};
use shared::Bytes;

pub const UNIT_STATS: i32 = 0x5dc00;
const DIFFICULTY: i32 = 0xf84b;
const BOOST: i32 = 0xf92e;
const FRAMES: f64 = 60.0;
const THINK: i32 = 12;

/// What each unit is, as its picture shows, and three letters at most for a column's head.
const UNIT_KINDS: [(i32, &str, &str); 8] = [
    (0, "Armoured car", "AMR"),
    (1, "Tank", "TAX"),
    (2, "Missile tank", "SAM"),
    (3, "Gunboat", "ST"),
    (4, "Truck", "SUP"),
    (5, "Gun turret", "GRM"),
    (8, "One man on foot", "INF"),
    (9, "Motorbike", "FWA"),
];

pub fn unit_kind(kind: i32) -> Option<&'static str> {
    UNIT_KINDS.iter().find(|k| k.0 == kind).map(|k| k.1)
}

pub fn unit_short(kind: i32) -> Option<&'static str> {
    UNIT_KINDS.iter().find(|k| k.0 == kind).map(|k| k.2)
}

pub const INFANTRY: i32 = 8;
const SUPPLY: i32 = 4;
/// Men a base takes.
pub const MEN: i32 = 4;

#[derive(Clone, Copy)]
pub struct Weapon {
    /// Of one firing.
    pub harm: i32,
    /// Frames between two.
    pub every: i32,
    pub count: i32,
    /// In squares.
    pub reach: i32,
}
say::fields!(Weapon { harm, every, count, reach });

#[derive(Clone)]
pub struct Figures {
    pub r#type: i32,
    pub armour: i32,
    pub gun: Option<Weapon>,
    pub missile: Option<Weapon>,
    /// Pixels a second on open ground.
    pub speed: f64,
    /// Squares on a full tank at most; None: needs no fuel.
    pub drives: Option<i32>,
    pub fuel: i32,
    pub shots: i32,
    pub missiles: i32,
    /// Seconds to build.
    pub build: f64,
}
say::fields!(Figures { r#type, armour, gun, missile, speed, drives, fuel, shots, missiles, build });

impl Figures {
    /// What it fires, the gun before the missiles.
    pub fn weapon(&self) -> Option<Weapon> {
        self.gun.or(self.missile)
    }
}

/// Every unit's, by type; empty for a cartridge too short for the tables.
pub fn figures(rom: &[u8]) -> Vec<Figures> {
    if (rom.len() as i32) < UNIT_STATS + 0x200 {
        return Vec::new();
    }
    let one = |&(kind, _): &(i32, &str)| {
        let at = UNIT_STATS + kind * 0x20;
        let b = |o: i32| rom.u8(at + o);
        let twin = if kind == 5 { 2 } else { 1 };
        let flies = b(0x14) * 32 * b(0x15) / 256;
        let gun = Weapon {
            harm: b(0x17) * twin,
            every: if b(0x16) > 4 { 8 } else { 4 } * THINK,
            count: b(0x0d) / twin,
            reach: b(0x18).min(flies / SQUARE_PIXELS),
        };
        let missile = Weapon { harm: (b(0x17) * 3).min(255), every: (b(0x1d) + 3) / 4 * 4 * THINK, count: b(0x1a), reach: 8 };
        let steps = rom.u16(at + 0x0e).checked_div(b(0x13));
        Figures {
            r#type: kind,
            armour: rom.u16(at + 0x0a),
            gun: (b(0x14) * b(0x15) != 0).then_some(gun),
            missile: (b(0x1a) != 0).then_some(missile),
            speed: f64::from(b(0x11) * 32) * (FRAMES / 2.0) / 256.0,
            drives: steps.map(|steps| steps * 8 / SQUARE_PIXELS),
            fuel: rom.u16(at + 0x0e),
            shots: b(0x0d),
            missiles: b(0x1a),
            build: f64::from(b(0x19) * 128) / FRAMES,
        }
    };
    UNIT_NAMES.iter().map(one).collect()
}

/// How much more the computer's shots harm now, and how much of the player's its HQ feels: 1 and 1 between two players.
#[derive(Clone, Copy)]
pub struct Edge {
    pub harm: f64,
    pub hq: f64,
}
say::fields!(Edge { harm, hq });

impl Default for Edge {
    fn default() -> Edge {
        Edge { harm: 1.0, hq: 1.0 }
    }
}

pub fn computers_edge(ram: &[u8]) -> Edge {
    if !is_computer(ram) || ram.u8(MECHS[0] + FLAGS) & 1 != 0 {
        return Edge::default();
    }
    match ram.u8(DIFFICULTY) {
        2 => Edge { harm: 1.5, hq: 0.75 },
        0 | 1 if ram.u16(BOOST) & 0x8000 != 0 => Edge { harm: 1.5, hq: 0.75 },
        0 | 1 => Edge::default(),
        _ => Edge { harm: 2.0, hq: 0.5 },
    }
}

/// The other side is played by the computer (bit 0 of its mech's flags).
pub fn is_computer(ram: &[u8]) -> bool {
    ram.u8(MECHS[1] + FLAGS) & 1 != 0
}

/// Shots that destroy `armour`: the one that takes it below nought. None for no harm.
fn shots_for(armour: i32, harm: i32) -> Option<i32> {
    armour.checked_div(harm).map(|n| n + 1)
}

/// Shots `me` needs for `foe`, or None when it cannot; and who is left when both stand and fire: 1 me, -1 the foe, 0 too
/// close to say.
pub fn duel(me: &Figures, foe: &Figures, edge: f64) -> (Option<i32>, i32) {
    let need = |a: &Figures, b: &Figures, more: f64| {
        let gun = a.gun?;
        let shots = shots_for(b.armour, (f64::from(gun.harm) * more) as i32)?;
        (shots <= gun.count).then_some((shots, (shots - 1) * gun.every))
    };
    let (mine, theirs) = (need(me, foe, 1.0), need(foe, me, edge));
    let shots = mine.map(|m| m.0);
    // A truck shoots nobody but drives off when it is hit: neither wins.
    if foe.r#type == SUPPLY {
        return (shots, 0);
    }
    let wins = match (mine, theirs) {
        (None, None) => 0,
        (None, Some(_)) => -1,
        (Some(_), None) => 1,
        (Some((_, mine)), Some((_, theirs))) if theirs * 2 > mine * 3 => 1,
        (Some((_, mine)), Some((_, theirs))) if mine * 2 > theirs * 3 => -1,
        _ => 0,
    };
    (shots, wins)
}

/// Shots for the other mech: a missile finds it anywhere, a gun only on foot.
pub fn mech_shots(me: &Figures) -> Option<i32> {
    let w = me.missile.or(me.gun)?;
    shots_for(MAX_ARMOUR, w.harm).filter(|&shots| shots <= w.count)
}

/// What a full load takes off the other HQ at most.
fn hq_load(me: &Figures, edge: Edge) -> i32 {
    let Some(gun) = me.gun else { return 0 };
    let half = gun.harm >> 1;
    let felt = match edge.hq {
        0.75 => half - (half >> 2),
        0.5 => half >> 1,
        _ => half,
    };
    gun.count * felt
}

fn squares(n: i32) -> String {
    format!("{n} square{}", if n == 1 { "" } else { "s" })
}

/// An order in plain words: what the unit does, when it stops and what it cannot do.
pub fn order_words(order: i32, me: &Figures, edge: Edge) -> String {
    let (gun, missile) = (me.gun, me.missile);
    let seconds = me.drives.map_or(0.0, |d| (f64::from(d * SQUARE_PIXELS) / me.speed + 0.5).floor());
    let dry = if seconds > 0.0 {
        format!("Dry after {seconds} seconds of driving at most. It never comes home to refuel.")
    } else {
        "Needs no fuel.".into()
    };
    let shoots = gun.map(|g| format!("Shoots what comes within {}", squares(g.reach)));
    let sends = missile.map(|m| {
        let (begin, end) = if gun.is_some() { ("and sends", "") } else { ("Sends", ", at nothing else") };
        format!("{begin} missiles at the other mech within {}{end}", squares(m.reach))
    });
    let fires = [shoots, sends].into_iter().flatten().collect::<Vec<_>>().join(" ");
    match order {
        1 => {
            let gone = missile.filter(|_| gun.is_none()).map_or("shots".into(), |m| format!("{} missiles", m.count));
            format!("Stays where you put it down. {fires}. Burns no fuel. Silent once its {gone} are gone.")
        }
        2 => format!("Wanders within 2 squares of where you put it down{}. {dry}", if gun.is_some() { " and stops to shoot" } else { "" }),
        3 if me.r#type == INFANTRY => {
            format!("Walks straight at the nearest base that is not yours and goes in: one of the {MEN} men it takes, and gone from the field. Shoots on the way. Needs no fuel.")
        }
        3 => format!("Drives to the nearest base that is not yours and waits beside it. Only Infantry can take it. Once it is yours it goes on to the next. {dry}"),
        5 => "Stays where you put it down. A foe within 4 squares: it drives out, shoots and comes back to its place. Burns fuel only then.".into(),
        9 => "The same walk into the nearest base as Take outposts, for more money. It never stops for a foe, and holds a way round longer when something stands in front.".into(),
        10 if gun.is_some() => {
            let drives = me.drives.map_or("Needs no fuel.".into(), |d| format!("Drives {} on one tank at most.", squares(d)));
            format!("Drives to the other HQ and fires at it. One full load takes {} of its {MAX_HQ} at most, then it sits there empty. {drives}", hq_load(me, edge))
        }
        10 => "Drives to the other HQ but cannot harm it: its missiles only fly at the mech. Good beside others, a waste alone.".into(),
        15 => "Waits until a unit of yours within 6 squares has under a quarter of its fuel or shots, then drives there and fills it. Mends no armour, serves no boat. Needs no fuel.".into(),
        _ => String::new(),
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Short {
    #[default]
    No,
    /// Under a quarter, as the game's own Supply truck asks.
    Low,
    Empty,
}

/// What a unit runs short of: its fuel, and its shots.
pub fn short_of(me: &Figures, unit: &Unit) -> (Short, Short) {
    let of = |n: i32, full: i32| match n {
        0 => Short::Empty,
        n if n < full / 4 => Short::Low,
        _ => Short::No,
    };
    let guns = me.gun.map(|_| of(unit.ammo, me.shots));
    let arms: Vec<Short> = guns.into_iter().chain(me.missile.map(|_| of(unit.missiles, me.missiles))).collect();
    let fuel = if me.drives.is_none() || me.speed == 0.0 { Short::No } else { of(unit.fuel, me.fuel) };
    // Empty only when nothing it fires is left; short when either runs low.
    let shots = if arms.iter().all(|&a| a == Short::No) {
        Short::No
    } else if arms.iter().all(|&a| a == Short::Empty) {
        Short::Empty
    } else {
        Short::Low
    };
    (fuel, shots)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unit(armour: i32, harm: i32) -> Figures {
        let gun = Weapon { harm, every: 48, count: 20, reach: 4 };
        Figures { r#type: 0, armour, gun: Some(gun), missile: None, speed: 30.0, drives: Some(40), fuel: 100, shots: 20, missiles: 0, build: 5.0 }
    }

    #[test]
    fn armour_goes_with_the_shot_that_takes_it_below_nought() {
        assert_eq!(duel(&unit(64, 16), &unit(64, 16), 1.0), (Some(5), 0));
        assert_eq!(duel(&unit(128, 16), &unit(64, 16), 1.0), (Some(5), 1));
        assert_eq!(duel(&unit(64, 16), &unit(64, 16), 2.0), (Some(5), -1));
        assert_eq!(duel(&unit(64, 2), &unit(64, 16), 1.0), (None, -1));
    }
}
