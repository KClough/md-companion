// SPDX-License-Identifier: GPL-3.0-only
//! Whom a portrait shows, as the public disassembly SF2DISASM names them: 0 to 29 are the members, 47 to 51 the promoted
//! looks of some of them, 52 the leader as a painting.

use shared::facts::Table;

pub static PROMOTED: Table<i32, i32> = Table(&[(47, 0), (48, 7), (49, 9), (50, 5), (51, 6), (52, 0)]);
pub static PEOPLE: Table<i32, &str> = Table(&[
    (30, "Elis"),
    (31, "Astral"),
    (32, "King of Granseal"),
    (33, "Merchant"),
    (34, "Priest"),
    (36, "Mitula"),
    (37, "Creed"),
    (38, "King Galam"),
    (39, "Galam"),
    (40, "Oddler"),
    (41, "Odd Eye"),
    (42, "Taros"),
    (43, "Zalbard"),
    (44, "Cameela"),
    (45, "Geshp"),
    (46, "Zeon"),
]);
/// The classes whose member has a portrait of their own once promoted.
pub static PROMOTED_PORTRAIT: Table<i32, i32> = Table(&[(12, 47), (24, 49), (26, 48), (27, 50), (28, 51)]);

/// The portrait of a member of a class, as the game picks it.
pub fn member_portrait(member: i32, class: i32) -> i32 {
    PROMOTED_PORTRAIT.get(class).copied().unwrap_or(member)
}

pub fn portrait_member(portrait: i32) -> Option<i32> {
    if (0..30).contains(&portrait) { Some(portrait) } else { PROMOTED.get(portrait).copied() }
}
