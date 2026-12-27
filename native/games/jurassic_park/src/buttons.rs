// SPDX-License-Identifier: GPL-3.0-only
//! The weapon before and the next one on X and Y, and any weapon by a tap. The game has one button for this, which goes
//! round the weapons that have something left, one a press. Here that button is pressed for the player, one read of the
//! pad at a time, until the wanted weapon is the one in use. The game's memory is only read.

use crate::memory::*;
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

/// As `Genesis::set_buttons` takes them.
const Y: u32 = 1 << 9;
const X: u32 = 1 << 10;
/// The game's button for the next weapon, by control type: C, C, B, C, B, A, A.
const NEXT: [u32; 7] = [1 << 5, 1 << 5, 1 << 4, 1 << 5, 1 << 4, 1 << 6, 1 << 6];
/// A wish the game has not met after this many frames is dropped.
const GIVE_UP: i32 = 180;
/// What a tap on the Weapons page asks for.
pub const WEAPON: &str = "weapon";

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| shift(rom).map(|_| Box::<Shoulders>::default() as Box<dyn Hand>),
};

fn counted(ram: &[u8], weapon: i32) -> bool {
    (1..=WEAPONS).contains(&weapon) && ram.u8(COUNTS + weapon) > 0
}

/// The next weapon with something left, on from `from` in one direction.
fn neighbour(ram: &[u8], from: i32, way: i32) -> i32 {
    let from = if from != 0 { from } else if way > 0 { 0 } else { 1 };
    (1..=WEAPONS).map(|i| (from - 1 + way * i).rem_euclid(WEAPONS) + 1).find(|&w| counted(ram, w)).unwrap_or(0)
}

#[derive(Default)]
struct Shoulders {
    /// The weapon on its way, or 0.
    wanted: i32,
    down: bool,
    waited: i32,
    turn: Option<u32>,
    held: u32,
}

impl Shoulders {
    fn ask(&mut self, ram: &[u8], weapon: i32) {
        if counted(ram, weapon) {
            (self.wanted, self.waited) = (weapon, 0);
        }
    }

    fn stop(&mut self) -> u32 {
        (self.wanted, self.down) = (0, false);
        0
    }

    /// The button to press in this frame.
    fn press(&mut self, ram: &[u8]) -> u32 {
        if self.wanted == 0 {
            return 0;
        }
        self.waited += 1;
        if !in_level(ram) || ram.u8(RAPTOR) != 0 || ram.u8(RECORDING) != 0 || !counted(ram, self.wanted) || self.waited > GIVE_UP {
            return self.stop();
        }
        let button = *NEXT.get(ram.u16(CONTROLS) as usize).unwrap_or(&0);
        let turn = ram.u32(TURNS);
        if self.turn == Some(turn) {
            // A slow moment, or the game is paused: then nothing is pressed and the wish stays.
            if self.waited > 4 && !self.down {
                self.waited -= 1;
            }
            return if self.down { button } else { 0 };
        }
        self.turn = Some(turn);
        let seen = ram.u8(PAD) & PAD_NEXT != 0;
        if self.down {
            self.down = !seen;
        } else if !seen {
            if ram.u16(CHOSEN) == self.wanted {
                return self.stop();
            }
            self.down = true;
        }
        if self.down { button } else { 0 }
    }

    /// The buttons the game gets beside the player's own.
    fn give(&mut self, ram: &[u8], held: u32) -> u32 {
        let fresh = held & (X | Y) & !self.held;
        self.held = held;
        if fresh != 0 {
            let from = if self.wanted != 0 { self.wanted } else { ram.u16(CHOSEN) };
            self.ask(ram, neighbour(ram, from, if fresh & Y != 0 { 1 } else { -1 }));
        }
        self.press(ram)
    }
}

impl Hand for Shoulders {
    fn touch(&mut self, now: &Moment, touch: Touch) -> bool {
        let Touch::Press { what: WEAPON, numbers: [weapon, _] } = touch else { return false };
        self.ask(now.m.ram, weapon);
        true
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        self.give(now.m.ram, held)
    }

    fn without(&self) -> u32 {
        X | Y
    }

    fn cancel(&mut self) {
        *self = Shoulders::default();
    }

    fn said(&mut self) -> Option<String> {
        None
    }

    fn busy(&self) -> bool {
        self.wanted != 0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn y_presses_the_games_button_until_the_next_weapon_is_in_hand() {
        let mut ram = vec![0; 0x10000];
        let put = |ram: &mut [u8], at: i32, value: u32| ram[at as usize..][..4].copy_from_slice(&value.to_be_bytes());
        put(&mut ram, PLAYER, 0xff0000 + THINGS as u32);
        put(&mut ram, RECORD, 1);
        ram[THINGS as usize] = 1;
        (ram[COUNTS as usize + 1], ram[COUNTS as usize + 4]) = (9, 2);
        ram[CHOSEN as usize + 1] = 1;
        let mut hand = Shoulders::default();
        assert_eq!(hand.give(&ram, Y), NEXT[0]);
        ram[CHOSEN as usize + 1] = 4;
        ram[PAD as usize] = PAD_NEXT as u8;
        put(&mut ram, TURNS, 1);
        assert_eq!(hand.give(&ram, 0), 0);
        ram[PAD as usize] = 0;
        put(&mut ram, TURNS, 2);
        assert_eq!((hand.give(&ram, 0), hand.wanted), (0, 0));
    }
}
