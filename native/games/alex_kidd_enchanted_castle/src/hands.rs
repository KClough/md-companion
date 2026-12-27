// SPDX-License-Identifier: GPL-3.0-only
//! A match of rock, paper, scissors. The other player's hand is no matter of luck: while the music plays it steps through
//! a fixed list of sixteen ($BE28), one step every so many frames, from where the last match left it, and it stops when
//! the music does. So the hand it will show follows from what work RAM holds, all through the time in which the player
//! may still choose.

use crate::map::doing;
use shared::Bytes;

const MATCH: i32 = 5;
/// What the player's figure does: choosing while the music plays, a last second after it, and showing the hand.
const PLAYER: i32 = 0xd024;
const CHOOSING: i32 = 0x44;
const LAST_SECOND: i32 = 0x48;
const SHOWING: i32 = 0x4c;
const LEFT: i32 = 0xd02e;
const SECOND: i32 = 60;
/// The other player: 2 while its hand steps, 3 when it is shown.
const OTHER: i32 = 0xe101;
const OTHER_SHOWN: i32 = 0xe124;
/// Frames between two steps, and frames left of this one.
const EVERY: i32 = 0xe12c;
const WAIT: i32 = 0xe12d;
const STEP: i32 = 0xc37d;
/// Not 0 in a gambling house: there a jump button ends the music early.
const HOUSE: i32 = 0xc1a5;
/// The list the other player's hand steps through, in the cartridge.
const LIST: i32 = 0xbe28;

/// The hands in the game's own order, each with the one that beats it.
const HANDS: [[&str; 2]; 3] = [["rock", "paper"], ["scissors", "rock"], ["paper", "scissors"]];

/// The hand that beats this one.
pub fn beats(hand: &str) -> &'static str {
    HANDS.iter().find(|h| h[0] == hand).map_or("", |h| h[1])
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Match {
    /// The hand the other player will show, or shows; none before the music starts.
    pub other: Option<&'static str>,
    /// The hands are on the table.
    pub shown: bool,
    /// A jump button ends the music early, which can change the hand.
    pub house: bool,
}
say::fields!(Match { other, shown, house });

fn hand(number: i32) -> Option<&'static str> {
    HANDS.get(number as usize).map(|h| h[0])
}

pub fn read(rom: &[u8], ram: &[u8]) -> Option<Match> {
    if doing(ram) != MATCH {
        return None;
    }
    let house = ram.u8(HOUSE) != 0;
    let action = ram.u8(PLAYER);
    let other = ram.u8(OTHER) & 0x7f;
    if other == 3 {
        return Some(Match { other: hand(ram.u8(OTHER_SHOWN)), shown: true, house });
    }
    if other != 2 || ![CHOOSING, LAST_SECOND, SHOWING].contains(&action) {
        return Some(Match { other: None, shown: false, house });
    }
    let left = if action == SHOWING { 0 } else { ram.u16(LEFT) } + if action == CHOOSING { SECOND } else { 0 };
    let (every, wait) = (ram.u8(EVERY) + 1, ram.u8(WAIT));
    let steps = if left > wait { 1 + (left - wait - 1) / every } else { 0 };
    let next = rom.u8(LIST + ((ram.u8(STEP) + steps) & 15));
    Some(Match { other: hand(next), shown: false, house })
}
