// SPDX-License-Identifier: GPL-3.0-only
//! What the Map page tells of a round: the player, the kiwi in its cage, the hidden way, the letters, the clock and the air.

use crate::level::{loaded_round, ROUNDS};
use shared::Bytes;

/// Things: 145 places of 44 bytes. The first is the player's; the pointers name the player and the kiwi in its cage.
pub const THINGS: i32 = 0x9454;
pub const THING: i32 = 0x2c;
pub const COUNT: i32 = 0x91;
const PLAYER: i32 = 0x93b4;
const KIWI: i32 = 0x93ba;
/// In a thing's place: flags and kind, its routine, its place in the maze in pixels.
const ROUTINE: i32 = 0x02;
pub const DOWN: i32 = 0x12;
pub const ACROSS: i32 = 0x14;
/// The six letters are things of these kinds, from E to D ($A5CC); the ones the player has, a byte each. All six give a
/// life ($A776).
const LETTER: i32 = 0x44;
pub const LETTERS: [&str; 6] = ["E", "X", "T", "E", "N", "D"];
const LETTERS_HELD: i32 = 0x9402;
const LYING: u32 = 0xa6f0;
/// A way to another place: hidden until it has been shot ($50, eight times) or open from the start ($51); where it leads
/// ($ABAA).
const WARP: i32 = 0x50;
const WARP_OPEN: i32 = 0x51;
/// Shots a thing still takes.
const SHOTS: i32 = 0x19;
const LEADS_ROUND: i32 = 0x943d;
const LEADS_Y: i32 = 0x9442;
const LEADS_X: i32 = 0x9444;
/// Frames until the chaser comes ($5568); 0 once it has.
const CLOCK: i32 = 0x8006;
const LIVES: i32 = 0x8003;
/// The air used up, 256 a step and full at 38 steps; 10 go a frame under water ($A9E4), 15 come back a frame above it.
const AIR: i32 = 0x9438;
const AIR_FULL: i32 = 0x2600;
const AIR_USED: i32 = 10;
const SECOND: i32 = 60;

#[derive(Clone, Copy)]
pub struct Point {
    pub x: i32,
    pub y: i32,
}
say::fields!(Point { x, y });

pub struct Warp {
    pub x: i32,
    pub y: i32,
    /// Shots until it opens.
    pub shots: i32,
    /// The round it leads to, and where it comes out.
    pub to: i32,
    pub out: Point,
}
say::fields!(Warp { x, y, shots, to, out });

pub struct Letter {
    pub x: i32,
    pub y: i32,
    pub letter: &'static str,
}
say::fields!(Letter { x, y, letter });

pub struct Status {
    /// 0 to 13.
    pub round: i32,
    pub lives: i32,
    /// Seconds until the chaser comes, 0 once it is there.
    pub seconds: i32,
    /// Seconds of air left while any has been used; none with full lungs.
    pub air: Option<i32>,
    pub you: Point,
    /// The kiwi in its cage; round 4-1 has none, there the way out is a door ($51).
    pub kiwi: Option<Point>,
    pub warp: Option<Warp>,
    /// Letters that still lie in the maze.
    pub letters: Vec<Letter>,
    /// Which of the six the player has.
    pub held: Vec<bool>,
}
say::fields!(Status { round, lives, seconds, air, you, kiwi, warp, letters, held });

/// The middle of a thing 16 pixels wide and high.
fn middle(ram: &[u8], at: i32) -> Point {
    Point { x: ram.s16(at + ACROSS) + 8, y: ram.s16(at + DOWN) + 8 }
}

pub fn read(ram: &[u8]) -> Option<Status> {
    let round = loaded_round(ram)?;
    let (you, kiwi) = (ram.u16(PLAYER), ram.u16(KIWI));
    if you < THINGS || kiwi < THINGS || ram.u16(you) == 0 || ram.u16(kiwi) == 0 {
        return None;
    }
    let mut letters = Vec::new();
    let mut warp = None;
    for at in (0..COUNT).map(|i| THINGS + i * THING) {
        let kind = ram.u8(at + 1);
        if ram.u32(at + ROUTINE) == LYING && (LETTER..LETTER + 6).contains(&kind) {
            let Point { x, y } = middle(ram, at);
            letters.push(Letter { x, y, letter: LETTERS[(kind - LETTER) as usize] });
        }
        // A cage of 32 x 32; bit 6 marks a thing that can be shot ($AB70).
        if ram.u8(at) & 0x40 != 0 && (kind == WARP || kind == WARP_OPEN) && ram.u8(LEADS_ROUND) < ROUNDS {
            let Point { x, y } = middle(ram, at);
            warp = Some(Warp {
                x: x + 8,
                y: y + 8,
                shots: if kind == WARP { ram.u8(at + SHOTS) } else { 0 },
                to: ram.u8(LEADS_ROUND),
                out: Point { x: (ram.u16(LEADS_X) >> 5) + 8, y: (ram.u16(LEADS_Y) >> 5) + 8 },
            });
        }
    }
    let air = (AIR_FULL - ram.s16(AIR) >= 0x100).then(|| {
        let step = AIR_USED * SECOND;
        ((ram.s16(AIR) + step - 1).div_euclid(step)).max(0)
    });
    Some(Status {
        round,
        lives: ram.u8(LIVES),
        seconds: (ram.u16(CLOCK) + SECOND - 1) / SECOND,
        air,
        you: middle(ram, you),
        kiwi: (ram.s16(kiwi + ACROSS) >= 0).then(|| middle(ram, kiwi)),
        warp,
        letters,
        held: (0..LETTERS.len() as i32).map(|i| ram.u8(LETTERS_HELD + i) != 0).collect(),
    })
}
