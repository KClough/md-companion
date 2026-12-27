// SPDX-License-Identifier: GPL-3.0-only
//! A stage as the game keeps it. When a stage begins its whole ground is unpacked into work RAM: 448 by 64 cells, each the
//! very word the chip's plane A takes, and the game draws columns of the plane from there. What the player blows up is
//! changed in both. Every place below is a pixel of that ground.

use shared::Bytes;

pub const COLUMNS: i32 = 448;
pub const ROWS: i32 = 64;
pub const HEIGHT: i32 = ROWS * 8;
const GROUND: i32 = 0x1a88;

/// 0 to 5: the future, the streets twice, the club, the police station, the factory.
const STAGE: i32 = 0xfe2c;
const CAMERA_X: i32 = 0x147e;
const CAMERA_Y: i32 = 0x1480;
/// Not 0 while the pause screen is up. The ground and the camera wait as they were.
const PAUSED: i32 = 0xff2b;
/// The player: on the screen, counted as the chip counts sprites.
const PLAYER_X: i32 = 0x184a;
const PLAYER_Y: i32 = 0x184c;
/// Everybody and everything else: `BIG` big things and then small ones, `ALL` in all, `THING_SIZE` bytes each.
pub const THINGS: i32 = 0x1868;
pub const BIG: i32 = 4;
pub const ALL: i32 = 17;
pub const THING_SIZE: i32 = 32;
/// A small thing that gives energy.
const ENERGY: i32 = 0x13;
/// The first stage lays out its gun, once, and grenades, again and again, at places of its own when the player is near
/// ($FCC96): how many grenades the player has, whether there is a gun, and the difficulty, where 0 moves the gun.
const GRENADES: i32 = 0xff20;
const MOST_GRENADES: i32 = 9;
const ARMED: i32 = 0xfe34;
const DIFFICULTY: i32 = 0x1490;
/// Not 0 once the generator in the first stage has blown up.
const BLOWN: i32 = 0xff29;

/// Not 0 once the machine that waits by the gun is beaten, and turns until grenades are laid out again.
const TANK_DEAD: i32 = 0xff3c;
const GRENADES_WAIT: i32 = 0xff35;
/// Where the player is, counted like the places of the things.
const PLAYER_DOWN: i32 = 0xff02;

/// Code this was read from, so that nothing is asked of another cartridge.
const CODE: [(i32, u32); 9] = [
    (0xf969a, 0x48e7f0e0),
    (0xf98fa, 0x41f900ff),
    (0xf9eec, 0x45f900ff),
    (0xfa0be, 0x23f84300),
    (0xfa186, 0x4a3900ff),
    (0xfa1aa, 0x41f900ff),
    (0xfa296, 0x38280006),
    (0xfc752, 0x303900ff),
    (0xff83e, 0x207900ff),
];

pub fn same_code(rom: &[u8]) -> bool {
    rom.len() >= 0x10_0000 && CODE.iter().all(|&(at, code)| rom.u32(at) == code)
}

/// None outside the stages.
pub fn number(ram: &[u8]) -> Option<i32> {
    Some(ram.u8(STAGE)).filter(|&stage| stage < 6)
}

pub fn camera(ram: &[u8]) -> [i32; 2] {
    [ram.u16(CAMERA_X), ram.u16(CAMERA_Y)]
}

pub fn paused(ram: &[u8]) -> bool {
    ram.u8(PAUSED) != 0
}

/// The word of a cell, as plane A takes it. Empty past the ends.
pub fn ground(ram: &[u8], x: i32, y: i32) -> i32 {
    if !(0..COLUMNS).contains(&x) || !(0..ROWS).contains(&y) {
        return 0;
    }
    ram.u16(GROUND + (y * COLUMNS + x) * 2)
}

/// Scraps of art that were left in the sky over the streets: the stage, first cell across and down, cells across and down.
const SCRAPS: [(i32, [i32; 4]); 5] = [
    (1, [84, 1, 19, 13]),
    (1, [83, 18, 4, 2]),
    (1, [302, 5, 3, 3]),
    (1, [426, 2, 22, 10]),
    (2, [426, 2, 22, 10]),
];

/// The ground without those scraps.
pub fn scenery(ram: &[u8], x: i32, y: i32) -> i32 {
    let stage = ram.u8(STAGE);
    let scrap = |&(of, [left, top, across, down]): &(i32, [i32; 4])| {
        of == stage && (left..left + across).contains(&x) && (top..top + down).contains(&y)
    };
    if y < 20 && SCRAPS.iter().any(scrap) {
        0
    } else {
        ground(ram, x, y)
    }
}

/// Columns up to the last one with anything in it: the club takes up less than half of the space.
pub fn used_columns(ram: &[u8]) -> i32 {
    let used = |&x: &i32| (1..ROWS).any(|y| ground(ram, x, y) != ground(ram, x, 0));
    (0..COLUMNS).rev().find(used).map_or(0, |x| x + 1)
}

/// A thing of the first stage that the game makes at a place of its own once the player is near.
pub struct Waiting {
    /// In the stage, plus 128.
    pub x: i32,
    pub y: i32,
    /// Where its first picture lies in the cartridge.
    pub art: i32,
    pub big: bool,
}

/// The machine ($FB584), the grenades and the gun ($FCC96), each while it is not made yet, by the game's own tests except
/// how near the player is.
pub fn waiting(ram: &[u8]) -> impl Iterator<Item = Waiting> {
    let missing = |kind: i32| (0..ALL).all(|i| ram.u8(THINGS + i * THING_SIZE) != kind);
    let first = number(ram) == Some(0);
    let tank = first && ram.u8(TANK_DEAD) == 0 && missing(0x08);
    let grenades = first && ram.u8(GRENADES) < MOST_GRENADES && ram.u8(GRENADES_WAIT) == 0 && missing(0x12);
    let gun = first && ram.u8(ARMED) != 1 && missing(0x11);
    let [grenades_x, grenades_y] = if ram.u16(PLAYER_DOWN) < 0xf8 { [0x172, 0xea] } else { [0xb0, 0x168] };
    let [gun_x, gun_y] = if ram.u8(DIFFICULTY) != 0 { [0x9c, 0x240] } else { [0xa2a, 0x168] };
    [
        tank.then_some(Waiting { x: 0xdc, y: 0x220, art: 0x4cc00, big: true }),
        grenades.then_some(Waiting { x: grenades_x, y: grenades_y, art: 0x6d680, big: false }),
        gun.then_some(Waiting { x: gun_x, y: gun_y, art: 0x6eb80, big: false }),
    ]
    .into_iter()
    .flatten()
}

#[derive(Clone, Copy)]
pub struct Spot {
    pub x: i32,
    pub y: i32,
    pub what: &'static str,
}
say::fields!(Spot { x, y, what });

const fn spot(x: i32, y: i32, what: &'static str) -> Spot {
    Spot { x, y, what }
}

#[derive(Clone)]
pub struct Place {
    pub stage: i32,
    /// The middle of the player's body.
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
    pub screen_y: i32,
    /// What the stage wants next, and what lies ready to be picked up.
    pub goal: Spot,
    pub supplies: Vec<Spot>,
}
say::fields!(Place { stage, x, y, screen_x, screen_y, goal, supplies });

/// Where each stage lets the player go on, from the game's own test of the player's place.
const EXITS: [Spot; 6] = [
    spot(3470, 120, "Go to the lab"),
    spot(3500, 440, "Go to the end of the street"),
    spot(3540, 440, "Go to the end of the street"),
    spot(1420, 440, "Get out of the club"),
    spot(467, 190, "Find Sarah"),
    spot(3438, 400, "Lure the Terminator under the press"),
];
const GENERATOR: Spot = spot(3187, 430, "Blow up the generator");

pub fn place(ram: &[u8]) -> Option<Place> {
    let stage = number(ram)?;
    let [screen_x, screen_y] = camera(ram);
    let energy = |at: i32| {
        (ram.u8(at) == ENERGY).then(|| spot(ram.u16(at + 2) - 128 + 12, ram.u16(at + 4) - 128 + 16, "Energy"))
    };
    let mut supplies: Vec<Spot> = (BIG..ALL).filter_map(|i| energy(THINGS + i * THING_SIZE)).collect();
    if stage == 0 && ram.u8(ARMED) == 0 {
        supplies.push(if ram.u8(DIFFICULTY) != 0 { spot(40, 464, "Gun") } else { spot(2486, 248, "Gun") });
    }
    if stage == 0 && ram.u8(GRENADES) < MOST_GRENADES {
        supplies.extend([spot(254, 122, "Grenades"), spot(60, 248, "Grenades")]);
    }
    Some(Place {
        stage,
        x: screen_x + ram.u16(PLAYER_X) - 128 + 24,
        y: screen_y + ram.u16(PLAYER_Y) - 128 + 32,
        screen_x,
        screen_y,
        goal: if stage == 0 && ram.u8(BLOWN) == 0 { GENERATOR } else { EXITS[stage as usize] },
        supplies,
    })
}
