// SPDX-License-Identifier: GPL-3.0-only
//! What a technique does at its strength, by the routines from $10D20. The strength is the sum of a member's two bytes for it
//! at $FFDF20, less one ($1117E).

use shared::Bytes;

/// Two bytes for each of 16 techniques, 32 bytes a member.
pub const STRENGTHS: i32 = 0xdf20;
pub const GROUPS: [&str; 4] = ["Melee", "Healing", "Time", "Order"];

pub fn strength_at(bytes: &[u8], at: i32) -> i32 {
    (bytes.u8(at) + bytes.u8(at + 1) - 1).max(0)
}

/// 0 for one not known.
pub fn strength(ram: &[u8], member: i32, index: i32) -> i32 {
    strength_at(ram, STRENGTHS + member * 32 + index * 2)
}

pub struct Work {
    /// "30-44 harm"
    pub does: String,
    pub size: i32,
    /// Whom or what it is for.
    pub what: &'static str,
}

pub fn work(index: i32, strength: i32) -> Work {
    let work = |does: String, size: i32, what: &'static str| Work { does, size, what };
    let harm = |each: i32, what| {
        let low = each * strength;
        work(format!("{low}-{} harm", low + low * 127 / 256), low, what)
    };
    let heals = |each: i32, what| work(format!("{} HP", each * strength), each * strength, what);
    let plus = |what| work(format!("+{strength}"), strength, what);
    let share = |n: i32| (f64::from(n) * 100.0 / 256.0).round();
    let chance = |least: i32, what| {
        let n = (least + 3 * strength).min(255) + 1;
        work(format!("{}%", share(n)), n, what)
    };
    match index {
        0 => harm(5, "one enemy"),
        1 => harm(3, "a whole row"),
        2 => harm(2, "every enemy"),
        3 => harm(3, "a whole side"),
        4 => heals(5, "heals one"),
        5 => heals(2, "heals all"),
        6 => chance(0x4d, "to revive"),
        7 => chance(0x7f, "to cure poison"),
        8 => plus("to speed"),
        9 => work(format!("+{}%", share(3 * strength)), strength, "to get away"),
        10 => chance(0x7f, "to stop spells"),
        11 => chance(0x7f, "to stop blows"),
        12 => plus("to each weapon"),
        13 => chance(0x7f, "to kill one"),
        14 => chance(0x7f, "own life for all"),
        _ => plus("to defence"),
    }
}
