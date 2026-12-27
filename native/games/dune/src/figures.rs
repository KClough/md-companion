// SPDX-License-Identifier: GPL-3.0-only
//! What Dune's units and buildings do for their price, from the cartridge's own records, and which
//! unit beats which.
//!
//! Records (the pointers at $6C5BC and $6B954; the fields before +$34 are the same for both):
//!   +$10 armour, +$16 price, +$18 build time in half seconds. Units: +$38 flags (bit 10: fires
//!   twice), +$3E how it moves (0 foot, 1 tracks, 2 harvester, 3 wheels, 4 air), +$42 speed,
//!   +$50 reload, +$52 reach in squares, +$54 harm. Buildings: +$38 credits it holds, +$3A power
//!   (below 0: power it makes).
//!
//! Read from the game's code and measured in the running game:
//!   - a gun waits twice its reload ($44BF2), and a gun that fires twice 5 more between the two;
//!     about 16 of these steps a second pass on a busy battlefield. Under half its armour it fires
//!     once ($449D4).
//!   - a ground unit moves an eighth of a square a step at most ($7A of its record), so on sand a
//!     Trike, a Raider Trike and a Quad are equally fast: 2 squares a second.
//!   - rockets scatter and halve their harm a quarter of a square off ($A9FE): on one vehicle a
//!     Launcher took 39 a shot from four squares, 23 from seven, 13 from nine. A Sonic Tank's wave
//!     hits three or four times at 22 near by, once at its full reach.
//!   - turrets keep their figures in code ($CEF0-$CFDC): 20 a shot, or a rocket of 30 from three
//!     squares on. Their reach and rate are measured.

use crate::build::{BuildableInfo, Catalogue, STRUCTURE_TABLE, UNIT_TABLE};
use crate::facts::Table;
use shared::Bytes;

pub struct Turrets {
    pub harm: i32,
    pub reload: i32,
    pub reach: i32,
}

/// Steps of the game's fire clock in a second, as measured on Atreides mission 5.
pub const STEPS: i32 = 16;
/// ROM: speed on sand by the way a unit moves, as a factor in 256ths (the table's first row).
pub const SAND_SPEEDS: i32 = 0x6ccb6;
pub static UNIT_WORDS: Table<i32, &'static str> = Table(&[
    (0, "Flies your harvesters to the spice and back by itself."),
    (1, "Flies and attacks by itself."),
    (2, "On foot: takes a building under a quarter of its strength. Tracks run it over."),
    (3, "On foot: takes a building under a quarter of its strength. Tracks run it over."),
    (4, "On foot: takes a building under a quarter of its strength. Tracks run it over."),
    (5, "On foot: takes a building under a quarter of its strength. Tracks run it over."),
    (
        7,
        "Rockets scatter: 112 when one lands on the spot, most fall beside it. About 39 a shot near by, 13 from 9 squares. Outreaches both turrets.",
    ),
    (8, "No harm: its gas turns a vehicle to your side for a while."),
    (9, ""),
    (10, "Outreaches the gun turret."),
    (11, "Slow. Outreaches the gun turret."),
    (12, "Its wave hits three times or more near by, 22 each, but once at its full reach. Outreaches both turrets."),
    (13, "Fires twice until half its life is gone. As fast as a Quad."),
    (14, "Fires twice until half its life is gone. As fast as a Quad."),
    (15, "Fires twice until half its life is gone."),
    (16, "No gun. A full load brings 700 credits."),
    (17, "Unfolds into a second construction yard."),
]);
pub static BUILDING_WORDS: Table<i32, &'static str> = Table(&[
    (0, "Floor for one square. On bare rock a building starts at half strength."),
    (1, "Floor for four squares. On bare rock a building starts at half strength."),
    (2, "Gives your house its special weapon, free, again and again."),
    (3, "Builds light vehicles. Upgrades turn it into the factory for tanks."),
    (4, "Builds tanks. Upgrades add stronger ones."),
    (5, "Builds Carryalls, which fly your harvesters."),
    (7, "Trains Troopers."),
    (9, "Makes 100 power. Damaged it makes less."),
    (10, "Trains Soldiers."),
    (11, "Buys vehicles that a ship brings."),
    (12, "Turns spice into credits. Comes with a harvester."),
    (13, "Mends vehicles that drive in."),
    (14, "Keeps vehicles out."),
    (17, "Room for 1000 more credits."),
    (18, "Shows the map while you have enough power."),
]);
/// The two turrets as fighters, by building type.
pub static TURRETS: Table<i32, Turrets> = Table(&[
    (15, Turrets { harm: 20, reload: 20, reach: 4 }),
    (16, Turrets { harm: 30, reload: 32, reach: 7 }),
]);

/// A unit or a turret.
#[derive(Clone, Copy)]
pub struct Fighter {
    pub armour: i32,
    /// The usual damage of a shot, 0 for no gun; at short range, where `scatters`.
    pub harm: i32,
    /// Does less damage at long range.
    pub scatters: bool,
    /// Fires two shots a time while over half its armour is left.
    pub twin: bool,
    /// Steps of the fire clock (`STEPS` a second) from one firing to the next.
    pub reload: i32,
    /// Squares.
    pub reach: i32,
    /// Squares it drives over sand in ten seconds; 0 for a turret and for what flies.
    pub speed: f64,
}

pub struct UnitFigures {
    pub r#type: i32,
    pub name: String,
    pub price: i32,
    /// Seconds to build in an undamaged factory.
    pub build: f64,
    pub fighter: Fighter,
    /// A sentence on what the numbers do not show.
    pub words: &'static str,
}

impl say::Say for UnitFigures {
    fn say(&self, at: &str, out: &mut String) {
        let f = &self.fighter;
        let scatters = f.scatters.then_some(true);
        let all: [(&str, &dyn say::Say); 12] = [
            ("type", &self.r#type),
            ("name", &self.name),
            ("price", &self.price),
            ("build", &self.build),
            ("words", &self.words),
            ("armour", &f.armour),
            ("harm", &f.harm),
            ("scatters", &scatters),
            ("twin", &f.twin),
            ("reload", &f.reload),
            ("reach", &f.reach),
            ("speed", &f.speed),
        ];
        say::named(all.into_iter().map(|(name, v)| (name.to_string(), v)).collect(), at, out);
    }
}

pub struct BuildingFigures {
    pub r#type: i32,
    pub name: String,
    pub price: i32,
    pub armour: i32,
    pub build: f64,
    /// Power it uses, or below 0 the power it makes.
    pub power: i32,
    /// Credits it holds.
    pub store: i32,
    pub words: &'static str,
}
say::fields!(BuildingFigures { r#type, name, price, armour, build, power, store, words });

pub struct Figures {
    pub units: Vec<UnitFigures>,
    pub buildings: Vec<BuildingFigures>,
}

/// The usual damage of a unit's shot: that of its record, corrected for units whose shots do not hit in full.
fn usual_harm(r#type: i32, harm: i32) -> i32 {
    match r#type {
        7 => (harm as f64 * 0.35).round() as i32,
        12 => (harm >> 2) * 3,
        // A 'Thopter's small rockets lose a quarter ($44AE6).
        1 => harm - (harm >> 2),
        _ => harm,
    }
}

pub fn read_figures(rom: &[u8], cat: &Catalogue) -> Figures {
    let unit = |(r#type, c): (i32, &BuildableInfo)| {
        let at = rom.address(UNIT_TABLE + r#type * 4);
        let moves = rom.u16(at + 0x3e);
        let twin = rom.u16(at + 0x38) & 0x400 != 0;
        let pace = ((rom.u16(at + 0x42) * rom.u8(SAND_SPEEDS + moves) + 0x50) >> 8).min(16);
        let harm = rom.u16(at + 0x54);
        let fires = harm != 0 || r#type == 8;
        let fighter = Fighter {
            armour: rom.u16(at + 0x10),
            harm: usual_harm(r#type, harm),
            scatters: r#type == 7 || r#type == 12,
            twin,
            reload: if fires { rom.u16(at + 0x50) * 2 + if twin { 5 } else { 0 } } else { 0 },
            reach: if fires { rom.u16(at + 0x52) } else { 0 },
            speed: if moves > 3 { 0.0 } else { pace as f64 / 16.0 * 20.0 },
        };
        let (build, words) = (rom.u16(at + 0x18) as f64 / 2.0, UNIT_WORDS.get(r#type).copied().unwrap_or(""));
        UnitFigures { r#type, name: c.name.clone(), price: c.cost, build, fighter, words }
    };
    let building = |(r#type, c): (i32, &BuildableInfo)| {
        let at = rom.address(STRUCTURE_TABLE + r#type * 4);
        BuildingFigures {
            r#type,
            name: c.name.clone(),
            price: c.cost,
            armour: rom.u16(at + 0x10),
            build: rom.u16(at + 0x18) as f64 / 2.0,
            power: rom.s16(at + 0x3a),
            store: rom.u16(at + 0x38),
            words: BUILDING_WORDS.get(r#type).copied().unwrap_or(""),
        }
    };
    Figures { units: (0..).zip(&cat.units).map(unit).collect(), buildings: (0..).zip(&cat.structures).map(building).collect() }
}

impl Fighter {
    /// Damage of a shot from `apart` squares away.
    fn harm_at(&self, apart: f64) -> i32 {
        if !self.scatters || apart <= 5.0 {
            return self.harm;
        }
        (self.harm as f64 * if apart <= 7.0 { 0.6 } else { 0.33 }).round() as i32
    }

    /// Shots a minute, with both of a gun that fires twice; 0 for none.
    pub fn shots_a_minute(&self) -> i32 {
        if self.reload == 0 {
            return 0;
        }
        ((60 * STEPS) as f64 / self.reload as f64 * if self.twin { 2.0 } else { 1.0 }).round() as i32
    }
}

impl BuildingFigures {
    /// A turret as a fighter, or None for any other building.
    pub fn turret(&self) -> Option<Fighter> {
        let &Turrets { harm, reload, reach } = TURRETS.get(self.r#type)?;
        Some(Fighter { armour: self.armour, harm, scatters: false, twin: false, reload, reach, speed: 0.0 })
    }
}

pub struct Duel {
    /// Shots that land until the foe falls, or None: it never does.
    pub shots: Option<i32>,
    /// Above 0 this one wins alone against one, below 0 the foe does, 0 too close to say.
    pub wins: i32,
}

/// One against one on open sand: the longer reach fires first while the other drives up. A turret
/// stays, so what outreaches it is never hit. Close ends (under a quarter of the winner's armour
/// left) count as even.
pub fn duel(me: &Fighter, foe: &Fighter) -> Duel {
    // What stands still is shot at from outside its reach.
    let outside = foe.speed == 0.0 && me.reach > foe.reach || foe.reach == 0;
    let near = if outside { me.reach } else { me.reach.min(foe.reach) };
    let shots = (me.harm != 0).then(|| (foe.armour as f64 / me.harm_at(near as f64) as f64).ceil() as i32);
    let (short, comes) = if me.reach < foe.reach { (me.reach, me) } else { (foe.reach, foe) };
    let mut apart = me.reach.max(foe.reach) as f64;
    // Their armour left, when each fires next, and when a second shot follows.
    let (mut life, mut next, mut second) = ([me.armour, foe.armour], [0; 2], [-1; 2]);
    for t in 0..60 * STEPS * 3 {
        let mut hits = [0; 2];
        for (i, f) in [me, foe].into_iter().enumerate() {
            if f.harm == 0 || (f.reach as f64) < apart {
                continue;
            }
            if t == second[i] {
                hits[1 - i] += f.harm_at(apart);
            }
            if t >= next[i] {
                hits[1 - i] += f.harm_at(apart);
                next[i] = t + f.reload;
                second[i] = if f.twin && life[i] * 2 > f.armour { t + 5 } else { -1 };
            }
        }
        life = [life[0] - hits[0], life[1] - hits[1]];
        if life[0] <= 0 || life[1] <= 0 {
            let left = (life[0] as f64 / me.armour as f64).max(life[1] as f64 / foe.armour as f64);
            return Duel { shots, wins: if left < 0.25 { 0 } else if life[0] > 0 { 1 } else { -1 } };
        }
        // The shorter reach closes in.
        if (short as f64) < apart {
            apart = (short as f64).max(apart - comes.speed / 10.0 / STEPS as f64);
        }
    }
    let better = if (me.harm != 0) != (foe.harm != 0) { me.harm != 0 } else { me.reach > foe.reach };
    Duel { shots, wins: if better { 1 } else { -1 } }
}

/// The foes met most, by the campaign's number (0 on mission 1): the units, by type, that stand on missions 1, 2, 5 and 9,
/// and the turret, by building type.
pub fn usual_foes(campaign: i32) -> (&'static [usize], Option<usize>) {
    match campaign {
        ..2 => (&[4, 2, 13, 15], None),
        2..5 => (&[3, 15, 9], Some(15)),
        _ => (&[9, 10, 7], Some(16)),
    }
}
