// SPDX-License-Identifier: GPL-3.0-only
//! What a car, its parts and its driver are worth in the race, from the cartridge's own tables, and what the computer's
//! cars get against them. Every figure is worked out the way the game does it at the start of a race ($DF00, $72F2 and
//! $DFEA in the US cartridge).

use shared::Bytes;

/// Per car, five bytes each: top speed, acceleration, grip, cornering, jumping. Then four for a part's levels, then the
/// planets.
const START: [u8; 25] = [
    0x28, 0x2a, 0x24, 0x24, 0x26, 0xc0, 0xd0, 0xa0, 0xa0, 0xb0, 0xd0, 0xd8, 0xc0, 0xc0, 0xc8, 4, 5, 2, 2, 2, 0x30, 0x38,
    0x20, 0x20, 0x28,
];
const ENGINE_TOP: i32 = 0x19;
const ENGINE_ACCELERATION: i32 = 0x1d;
const TYRES_GRIP: i32 = 0x21;
const TYRES_CORNERING: i32 = 0x25;
const SHOCKS_JUMPING: i32 = 0x29;
const PLANET_GRIP: i32 = 0x2d;
/// Pointers to the computer's tables: rookie, veteran, warrior, division A and B of each; then the same for two players.
const RIVALS: i32 = 0x3a;
/// Seven figures, each six bytes of a floor, six of a ceiling and six added: a byte for each planet.
const RIVAL_FIGURE: i32 = 18;

/// What a driver brings ($732E): top speed, acceleration, jumping and cornering, seven bytes each.
const DRIVERS: i32 = 0x732e;
const HEROES: i32 = 7;

/// Where the table of cars lies, or -1 in a cartridge whose tables are not these.
pub fn car_table(rom: &[u8]) -> i32 {
    let found = rom.get(0xc000..).and_then(|b| b.windows(START.len()).take(0x6000).position(|w| w == START));
    found.map_or(-1, |at| 0xc000 + at as i32)
}

fn signed(rom: &[u8], at: i32) -> i32 {
    i32::from(rom.u8(at) as u8 as i8)
}

#[derive(Clone, Copy, PartialEq)]
pub struct Car {
    /// 0 Battle Trak, 1 Havac, 2 Dirt Devil, 3 Marauder, 4 Air Blade.
    pub kind: i32,
    pub engine: i32,
    pub armour: i32,
    pub tyres: i32,
    pub shocks: i32,
}

#[derive(Clone, Copy, Default)]
pub struct Figures {
    /// The most speed the race lets the car reach.
    pub top: i32,
    /// In 256 steps the car gathers speed (or brakes) in this many.
    pub acceleration: i32,
    /// In 256 steps the wheels bite in this many.
    pub grip: i32,
    /// How much of a slide each bite takes away.
    pub cornering: i32,
    /// The hardest landing that does not bounce the car and cost it a quarter of its speed.
    pub jumping: i32,
    /// Points of damage until it blows up.
    pub armour: i32,
}

fn armour_of(level: i32) -> i32 {
    6 + 2 * level
}

pub fn figures(rom: &[u8], at: i32, car: Car, hero: i32, planet: i32) -> Figures {
    let base = |figure: i32| rom.u8(at + figure * 5 + car.kind);
    let driver = |figure: i32| if hero < HEROES { rom.u8(DRIVERS + figure * HEROES + hero) } else { 0 };
    Figures {
        top: base(0) + rom.u8(at + ENGINE_TOP + car.engine) + driver(0),
        acceleration: base(1) + rom.u8(at + ENGINE_ACCELERATION + car.engine) + driver(1),
        grip: base(2) + rom.u8(at + TYRES_GRIP + car.tyres) + signed(rom, at + PLANET_GRIP + planet),
        cornering: base(3) + rom.u8(at + TYRES_CORNERING + car.tyres) + driver(3),
        jumping: base(4) + rom.u8(at + SHOCKS_JUMPING + car.shocks) + driver(2),
        armour: armour_of(car.armour),
    }
}

#[derive(Clone, Copy)]
pub struct Season {
    pub planet: i32,
    /// 0 division A, 1 division B.
    pub division: i32,
    /// 0 rookie, 1 veteran, 2 warrior.
    pub league: i32,
    pub players: i32,
}

/// The computer's cars take the player's own figures, no lower than a floor and no higher than a ceiling, and a fixed
/// step up or down from there ($E100). With two players the lower of the two counts. Also: the charges of each weapon
/// they start every lap with.
pub fn rivals(rom: &[u8], at: i32, season: Season, mine: &[Figures], armour: i32) -> (Figures, i32) {
    let pointer = at + RIVALS + if season.players == 2 { 24 } else { 0 } + (season.league * 2 + season.division) * 4;
    let table = rom.u32(pointer) as i32;
    let one = |figure: i32, value: i32| {
        let row = table + figure * RIVAL_FIGURE + season.planet;
        value.max(rom.u8(row)).min(rom.u8(row + 6)) + signed(rom, row + 12)
    };
    let least = |of: fn(&Figures) -> i32| mine.iter().map(of).min().unwrap_or(0);
    let figures = Figures {
        armour: armour_of(one(0, armour)),
        top: one(1, least(|f| f.top)),
        acceleration: one(2, least(|f| f.acceleration)),
        grip: one(3, least(|f| f.grip)),
        cornering: one(4, least(|f| f.cornering)),
        jumping: one(5, least(|f| f.jumping)),
    };
    (figures, one(6, 0))
}
