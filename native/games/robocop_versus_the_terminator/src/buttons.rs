// SPDX-License-Identifier: GPL-3.0-only
//! Aiming and firing with the right stick, while the left one walks. The game has one direction for both: the pad's
//! eight ways walk, turn and aim. It takes a shot only every few turns with fire held, though, and between two shots it
//! leaves the gun as it is. So on the turn of a shot the pad says where to aim, and between shots where to walk.
//!
//! What that cannot do: he turns to the side he walks to, and each start of a walk lets off a shot ahead. So on the
//! ground he walks only while firing ahead, up ahead or down ahead; with the stick straight up or behind him the aim
//! wins and he stands. In a jump the walk keeps its turns, so that he does not drop short. Straight down while walking
//! is down ahead, as down alone makes him duck.
//!
//! Everything goes through the game's own buttons, wherever its options put them. X jumps as well.

use crate::memory::*;
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

const UP: u32 = 1 << 0;
const DOWN: u32 = 1 << 1;
const LEFT: u32 = 1 << 2;
const RIGHT: u32 = 1 << 3;
const B: u32 = 1 << 4;
const C: u32 = 1 << 5;
const A: u32 = 1 << 6;
const X: u32 = 1 << 10;
const SIDES: u32 = LEFT | RIGHT;
const WAYS: u32 = UP | DOWN | SIDES;
/// The eight ways, clockwise from up, as the game counts them.
const EIGHT: [u32; 8] = [UP, UP | RIGHT, RIGHT, DOWN | RIGHT, DOWN, DOWN | LEFT, LEFT, UP | LEFT];
/// How far the right stick has to be pushed.
const PUSHED: f32 = 0.4;
/// This gun's shot leaves a turn after the others', by the direction of that turn.
const LATE_GUN: i32 = 2;
/// The game's loop has stood still for so many pictures: a menu, a text, a pause.
const STILL: u32 = 6;

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| Some(Box::new(Aim { known: known_code(rom), turn: -1, still: STILL, stick: [0.0; 2] }) as Box<dyn Hand>),
};

struct Aim {
    known: bool,
    turn: i32,
    still: u32,
    stick: [f32; 2],
}

/// The pad's button the game has for a use: its routine there is one `btst` of the pad's first or second read.
fn button_for(rom: &[u8], ram: &[u8], routine: i32) -> u32 {
    let at = (ram.u32(routine) & 0xff_ffff) as i32;
    if rom.u16(at) != 0x0839 {
        return 0;
    }
    let bit = rom.u16(at + 2);
    match (rom.u16(at + 6) == 0xf1e4, bit) {
        (true, 4) => A,
        (false, 4) => B,
        (false, 5) => C,
        _ => 0,
    }
}

/// The pad's directions for this turn of the game.
fn ways(rom: &[u8], ram: &[u8], aim: u32, held: u32) -> u32 {
    let side = aim & SIDES;
    let walk = held & SIDES;
    let set = |at| ram.u8(at) != 0;
    // Fire held on a ladder or a wire keeps him in place, so the aim has the pad to itself.
    if set(ON_LADDER) || set(HANGS) {
        return aim;
    }
    let gun = ram.u8(GUNS + (ram.u8(HAND) & 1));
    let next = ram.u8(WAIT) == rom.u8(WAITS + gun);
    let shoots = ram.u8(WAIT) == 0 || (next && gun == LATE_GUN);
    let turned = side == 0 || (side == LEFT) == set(FACES_LEFT);
    if set(FLIES) {
        return if shoots && !turned { side } else { held & WAYS };
    }
    if set(RISES) || !set(ON_GROUND) {
        if shoots {
            return if aim == side && turned && walk == 0 { 0 } else { aim };
        }
        // A shot back leaves by the side he faces a turn later: he holds it, but does not fly that way.
        if next && walk != 0 && side != 0 && walk != side {
            return if aim == side { 0 } else { aim };
        }
        return held & WAYS;
    }
    // Ducking, by either stick: the shots go along the ground.
    if aim & UP == 0 && (held & DOWN != 0 || aim == DOWN) && walk == 0 {
        return DOWN | if turned { 0 } else { side };
    }
    if aim == DOWN {
        return DOWN | walk;
    }
    if aim == UP {
        return UP;
    }
    if walk == side || !turned {
        return aim;
    }
    // Standing: level shots need no direction once he faces the right way; the others only as they leave.
    if aim == side {
        0
    } else if shoots {
        aim
    } else if set(DUCKS) {
        0
    } else {
        aim & UP
    }
}

impl Aim {
    /// The way the right stick points, or 0.
    fn pointed(&self) -> u32 {
        let [x, y] = self.stick;
        if x.hypot(y) < PUSHED {
            return 0;
        }
        EIGHT[(((x.atan2(-y) * 4.0 / std::f32::consts::PI).round() as i32) & 7) as usize]
    }
}

impl Hand for Aim {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn right_stick(&mut self, at: [f32; 2]) {
        self.stick = at;
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        let x = held & X != 0;
        if !self.known {
            return if x { C } else { 0 };
        }
        let (rom, ram) = (now.m.rom, now.m.ram);
        let turn = ram.u8(TURN);
        self.still = if turn == self.turn { self.still.saturating_add(1) } else { 0 };
        self.turn = turn;
        let playing = self.still < STILL;
        let jump = match () {
            _ if !x => 0,
            _ if playing => button_for(rom, ram, FIRE + 8),
            _ => C,
        };
        let aim = self.pointed();
        if aim == 0 || !playing {
            return jump;
        }
        ways(rom, ram, aim, held) | jump | button_for(rom, ram, FIRE)
    }

    /// The directions are the aim's while the stick is pushed in play.
    fn without(&self) -> u32 {
        if self.known && self.pointed() != 0 && self.still < STILL {
            X | WAYS
        } else {
            X
        }
    }

    fn cancel(&mut self) {
        (self.turn, self.still, self.stick) = (-1, STILL, [0.0; 2]);
    }

    fn said(&mut self) -> Option<String> {
        None
    }
}
