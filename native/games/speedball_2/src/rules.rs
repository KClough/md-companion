// SPDX-License-Identifier: GPL-3.0-only
//! What a figure does in a match, what training costs and how far it goes, and what a man is worth: the game's own
//! sums, read from the US cartridge's code.

use crate::facts::*;
use shared::Bytes;

/// Ten points at a time.
pub const STEP: i32 = 10;
/// A man's energy at the start of a match.
pub const FULL: i32 = 128;

pub fn mean(list: impl IntoIterator<Item = i32>) -> i32 {
    let (sum, n) = list.into_iter().fold((0, 0), |(sum, n), x| (sum + x, n + 1));
    sum / i32::max(n, 1)
}

/// What ten points of each figure cost for one man.
pub fn prices(rom: &[u8]) -> [i32; 8] {
    std::array::from_fn(|i| rom.u16(rom.address(BUTTONS_ROM + i as i32 * 4) + 8))
}

/// How far the gym trains a man: thirty points over the weakest of the four lines (defence, midfield, attack,
/// substitutes), so one line left behind holds the whole squad back; and never past a last limit.
pub fn gym_limit(squad: &[Man], ram: &[u8]) -> i32 {
    let weakest = squad.chunks(3).map(|three| mean((0..8).map(|i| mean(three.iter().map(|m| m.figures[i]))))).min();
    let limit = weakest.unwrap_or(0) / 10 * 10 + 30;
    let manager = ram.u8(SWITCHES) & 1 != 0;
    // The team manager's game: ten more, and a last limit of 230 in Division 1.
    if manager && ram.u8(0xe3d8) <= 8 {
        return (limit + 10).min(230);
    }
    let last = if ram.u8(MODE) == KNOCKOUT { 240 } else { 220 };
    (limit + if manager { 10 } else { 0 }).min(last)
}

/// A man bought on the market trains only back to the figures he came with.
pub fn limit_of(man: &Man, figure: usize, limit: i32) -> i32 {
    man.own.as_ref().map_or(limit, |own| own[figure])
}

/// What a man is worth: ten points at the gym's price each, and more for one from the market.
pub fn worth(man: &Man, price: &[i32; 8], ram: &[u8]) -> i32 {
    let plain: i32 = man.figures.iter().zip(price).map(|(f, p)| (f - 100).div_euclid(10) * p).sum();
    if man.own.is_none() {
        return plain;
    }
    let dear = ram.u8(MODE) == CUP || ram.u8(SWITCHES) & 1 != 0;
    plain + (plain >> if dear { 1 } else { 2 })
}

/// The chance, 0 to 1, that a sliding tackle from in front wins. A goalkeeper keeps his feet by a quarter more.
pub fn slide_wins(attack: i32, defence: i32, keeper: bool) -> f64 {
    let stands = if keeper { (defence + (defence >> 2)).min(255) } else { defence } - 16;
    f64::from(((256 + attack - stands) >> 1) + 1) / 256.0
}

/// Won tackles until a man with full energy is carried off; each takes energy by power against stamina.
pub fn tackles_to_put_off(power: i32, stamina: i32) -> i32 {
    let takes = ((150 + power - stamina) >> 4).max(1);
    (FULL + takes - 1) / takes
}

/// Pixels a step while running with the ball; one more without it.
fn pace(speed: i32) -> i32 {
    match speed {
        ..=140 => 4,
        141..=200 => 5,
        _ => 6,
    }
}

/// How far a throw flies and rolls with nobody in the way, in pixels.
fn throw_reach(throwing: i32) -> i32 {
    let mut flight = throwing >> 1;
    let mut slow_at = (throwing >> 2) + (throwing >> 3) + (throwing >> 4);
    let (mut speed, mut gone) = (8, 0);
    while speed > 0 && gone < PITCH_HEIGHT * 4 {
        if flight == 0 {
            speed -= 1;
        } else {
            if slow_at > flight {
                slow_at = (slow_at >> 1) + (slow_at >> 2);
                speed -= 1;
            }
            flight -= 1;
        }
        gone += speed;
    }
    gone
}

/// Steps a man nobody steers waits before he decides again.
fn waits(intelligence: i32) -> i32 {
    let at = (intelligence - 100).div_euclid(10).clamp(0, 15);
    [16, 16, 15, 15, 14, 14, 13, 13, 12, 12, 11, 11, 10, 10, 9, 8][at as usize]
}

pub fn percent(n: f64) -> String {
    format!("{}%", (n * 100.0 + 0.5).floor() as i64)
}

/// What a match shows of a figure: a name, its value, and whether more of it is better.
pub struct Effect {
    pub label: &'static str,
    pub value: String,
    pub size: f64,
    pub better: i32,
}

/// What figure `figure` at `value` comes to in a match against a side with these average figures.
pub fn effects(figure: usize, value: i32, foe: &[i32], keeper: bool) -> Vec<Effect> {
    let share = |label, n: f64, better| Effect { label, value: percent(n), size: n, better };
    let count = |label, n: i32, better| Effect { label, value: n.to_string(), size: f64::from(n), better };
    match figure {
        0 => vec![share("Goes for the tackle", f64::from(value >> 1) / 256.0, 1)],
        ATT => vec![share("His slide wins", slide_wins(value, foe[DEF], false), 1)],
        DEF => vec![share("Their slide wins", slide_wins(foe[ATT], value, keeper), -1)],
        3 => vec![count("Pace with the ball", pace(value), 1), count("Pace without it", pace(value) + 1, 1)],
        4 => vec![share("Throw, of the pitch", f64::from(throw_reach(value)) / f64::from(PITCH_HEIGHT), 1)],
        POW => vec![count("Tackles to put one off", tackles_to_put_off(value, foe[STA]), -1)],
        STA => vec![count("Tackles he can take", tackles_to_put_off(foe[POW], value), 1)],
        _ => vec![count("Steps before he acts", waits(value), -1)],
    }
}

/// What each figure does, in words.
pub const MEANINGS: [&str; 8] = [
    "How often a man you do not steer goes for the tackle.",
    "His chance to win a sliding tackle.",
    "His chance to keep his feet when tackled. More for a goalkeeper.",
    "How fast he runs: faster only at 150 and 210. He slides faster at 180 too.",
    "How far the ball flies.",
    "How much energy his tackle takes from the other man.",
    "How little energy a tackle takes from him.",
    "How soon a man you do not steer acts.",
];
