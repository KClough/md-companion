// SPDX-License-Identifier: GPL-3.0-only
//! Aiming with the right stick, and the bike on one button. The game has a button to fire left and one to fire right; the
//! stick holds the one for its side. X, Y and Z are the game's own (bike left, special weapon, bike right). Mode, which
//! the game does not read, does the next useful thing with the bike, by the game's own buttons:
//!   away from it     drives it to the player for as long as it is held
//!   standing on it   goes in
//!   joined           changes to the next weapon, once a press
//! Everything goes through the control type chosen in the game's options.

use crate::memory::*;
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

const DOWN: u32 = 1 << 1;
const B: u32 = 1 << 4;
const C: u32 = 1 << 5;
const A: u32 = 1 << 6;
const Z: u32 = 1 << 8;
const Y: u32 = 1 << 9;
const X: u32 = 1 << 10;
const MODE: u32 = 1 << 11;
const FIRST: [u32; 3] = [A, C, B];
const SECOND: [u32; 3] = [X, Y, Z];
/// How far the right stick has to be pushed to a side, and how near the bike is near enough.
const PUSHED: f32 = 0.4;
const NEAR: i32 = 8;
/// The dock takes the player in from this near.
const AT_DOCK: i32 = 16;
/// A change of weapon the game has not taken after this many frames is dropped.
const GIVE_UP: u32 = 60;

/// Where this copy's control types lie: two tables of eight bytes a type, saying what A, C and B (bits 2, 1, 0) mean, and
/// X, Y and Z.
#[derive(Clone, Copy)]
pub struct Types {
    first: i32,
    second: i32,
    /// The game has six types; from the fourth on the two groups change places.
    six: bool,
}

/// `move.w d7,(pad after the control type).l`, the end of the routine that turns the pad round.
const STORE: [u16; 3] = [0x33c7, 0x00ff, PAD as u16];
/// `move.w (type in force).l,d0` a little earlier, in the copies with six types.
const STORE_TYPE: [u16; 3] = [0x33c6, 0x00ff, TYPE as u16];

/// None for a cartridge whose code is not known.
pub fn types(rom: &[u8]) -> Option<Types> {
    let end = find(rom, &STORE, 0x4000, 0x5400)?;
    // `lea table(pc),a0`, twice.
    let tables: Vec<i32> = (end - 0x80..end)
        .step_by(2)
        .filter(|&at| rom.u16(at) == 0x41fa)
        .map(|at| at + 2 + rom.s16(at + 2))
        .collect();
    let &[first, second] = &tables[..] else { return None };
    // The first type is the plain one: a cartridge without it is another game.
    let plain = (0..8).all(|v| rom.u8(first + v) == v && rom.u8(second + v) == v);
    plain.then(|| Types { first, second, six: find(rom, &STORE_TYPE, end - 0x80, end).is_some() })
}

/// The pad's button that does something, by the control type in force.
struct Uses {
    fire_left: u32,
    fire_right: u32,
    bike_left: u32,
    bike_right: u32,
    next_weapon: u32,
}

fn uses(rom: &[u8], ram: &[u8], at: Types) -> Uses {
    let kind = ram.u16(if at.six { TYPE } else { TYPE_CHOSEN });
    let swapped = at.six && kind > 2;
    let button = |first: bool, meaning: i32| {
        let table = (if first { at.first } else { at.second }) + kind * 8;
        let bit = (0..3).find(|n| rom.u8(table + (4 >> n)) == meaning);
        bit.map_or(0, |n| (if first { FIRST } else { SECOND })[n])
    };
    Uses {
        fire_left: button(!swapped, 4),
        fire_right: button(!swapped, 2),
        bike_left: button(swapped, 4),
        bike_right: button(swapped, 1),
        next_weapon: button(true, if swapped { 2 } else { 1 }),
    }
}

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| types(rom).map(|types| Box::new(Bike { types, aside: 0.0, held: false, asked: 0, down: false }) as Box<dyn Hand>),
};

struct Bike {
    types: Types,
    /// The right stick, to the right.
    aside: f32,
    /// Mode was held in the frame before.
    held: bool,
    /// Frames since a change of weapon was asked for; 0 with none waiting.
    asked: u32,
    down: bool,
}

impl Bike {
    /// The buttons the game is to see, of those the player holds.
    fn give(&mut self, rom: &[u8], ram: &[u8], mut mask: u32) -> u32 {
        let mode = mask & MODE != 0;
        let fresh = mode && !self.held;
        self.held = mode;
        mask &= !MODE;
        if ram.u8(SCENE) != STAGE_PLAY || ram.u16(LOST) != 0 {
            self.asked = 0;
            return mask;
        }
        let uses = uses(rom, ram, self.types);
        // A and C come with the stick's first push (the program sends them as a tap): they are the stick's here.
        if self.aside.abs() > PUSHED {
            let fire = if self.aside < 0.0 { uses.fire_left } else { uses.fire_right };
            mask = (mask & !(A | C | uses.fire_left | uses.fire_right)) | fire;
        }
        if ram.u16(JOINED) != 0 {
            return self.change(ram, &uses, mask, fresh);
        }
        self.asked = 0;
        if !mode {
            return mask;
        }
        let dock = ram.u16(HAS_DOCK) != 0;
        let state = ram.u16(BIKE_STATE);
        let away = ram.u16(if dock { DOCK_X } else { BIKE_X }) - ram.u16(PLAYER_X);
        let on_it = if dock { away.abs() <= AT_DOCK } else { state == 1 };
        if on_it {
            return mask | DOWN;
        }
        if dock || state != 0 || ram.u16(HAS_BIKE) == 0 || away.abs() <= NEAR {
            return mask;
        }
        (mask & !(uses.bike_left | uses.bike_right)) | if away > 0 { uses.bike_left } else { uses.bike_right }
    }

    /// One press of the game's own button for the next weapon, once it has seen the button up and the last change is over.
    fn change(&mut self, ram: &[u8], uses: &Uses, mask: u32, fresh: bool) -> u32 {
        if fresh {
            (self.asked, self.down) = (1, false);
        }
        if self.asked == 0 {
            return mask;
        }
        let seen = ram.u16(PAD) & 0x1002 != 0;
        self.asked += 1;
        if self.asked > GIVE_UP || (self.down && seen) {
            self.asked = 0;
            return mask & !uses.next_weapon;
        }
        if !self.down && (seen || ram.u16(CHANGING) != 0) {
            return mask & !(uses.next_weapon | B | Y);
        }
        self.down = true;
        mask | uses.next_weapon
    }
}

impl Hand for Bike {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn right_stick(&mut self, at: [f32; 2]) {
        self.aside = at[0];
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        self.give(now.m.rom, now.m.ram, held)
    }

    /// All of them: `frame` answers with the whole pad.
    fn without(&self) -> u32 {
        u32::MAX
    }

    fn cancel(&mut self) {
        (self.aside, self.held, self.asked) = (0.0, false, 0);
    }

    fn said(&mut self) -> Option<String> {
        None
    }
}
