// SPDX-License-Identifier: GPL-3.0-only
//! Might and Magic II: the game's own story flags in work RAM, read for the quest log.
//!
//! SPOILERS: this file names quest steps.
//!
//! Measured on US/Europe revision 01:
//! - The game's event scripts reach their variables through one routine (ROM $165B8) that turns a
//!   variable number into an address: numbers 0 to 23 are a 24-byte bank from $FFFEC0, 35 is
//!   $FFFE28, 39 to 42 are $FFFE70 to $FFFE73, 43 and 44 are $FFFE30 and $FFFE32, 50 is $FFFEA6, 51
//!   is $FFFEAD, 59 to 62 are $FFFEAE to $FFFEB1, 128 to 131 are $FFFEA8 to $FFFEAB. The variable
//!   numbers and what the scripts do with them are the public decode of the PC game's event file
//!   (github.com/Vairn/MM2 wiki, "Event Loc" pages); the addresses are this version's own.
//! - The 24-byte bank is the hirelings' "freed or met" flags, one byte each in the game's roster
//!   order (the order of town.rs HIRELINGS): the scripts that free Harry Kari and No Name (Vulcania's
//!   cavern), Red Duke and Dead Eye (D1), Sir Kill and Jed I (Sarakin's Mine) and Mr. Wizard (D3) set
//!   exactly their slots, and the fight at B4 10,1 asks for Nakazawa's slot (15) before it starts.
//! - $FFFE34 holds the temple donations, one bit a town: the temple's code (ROM $1B00C) ORs in the
//!   bit for the area number from the table at ROM $BFBEA (1, 2, 4, 8, 16 for Middlegate, Atlantium,
//!   Tundara, Vulcania, Sandsobar), and clears the byte once all five are given. Seen by buttons:
//!   a donation at Middlegate's temple (7,7) set $FFFE34 from 0 to 1, and nothing else in the block.
//! - $FFFE30 and $FFFE32 are the Eagle Eye and Wizard Eye step counts: Middlegate's fountain at 8,4
//!   set both to 50 (by buttons), as the PC game's script for it does.
//! - Each member keeps marks of their own, which the event scripts (one packed list an area, read through ROM
//!   $2C166) set and ask for: +$7E bit 0 the class quest done and bit 1 rewarded, bits 6 and 7 the two wizards
//!   freed; +$7F bit 7 the phaser won; +$81 bit 5 Dawn beaten; +$85 bit 0 a Chosen One, bit 1 the king saved,
//!   bit 3 the adventure won, bit 5 the way to the last code open.

use crate::panels::{PARTY, RECORD_BYTES};
use crate::quests::QuestStepFlag;
use shared::Bytes;

/// The number of members in the party, and a member's class as an offset in the record.
pub const MEMBERS: i32 = 0xfedf;
pub const CLASS: i32 = 0x14;
/// The temple donations, one bit a town (bit 0 Middlegate).
pub const TEMPLE_DONATIONS: i32 = 0xfe34;
/// The 24 hirelings' flags, one byte each in the roster order (0 not yet freed or met).
pub const HIRELING_FLAGS: i32 = 0xfec0;

/// True when the game's flag is set: a temple's donation, a hireling's, or a bit in a member's own record as the event
/// scripts set it (any member's, or one of a class, 0 Knight to 7 Barbarian).
pub fn flag_set(ram: &[u8], flag: &QuestStepFlag) -> bool {
    match (flag.kind, flag.town, flag.index, flag.at) {
        ("temple", Some(town), ..) => (0..5).contains(&town) && ram.u8(TEMPLE_DONATIONS) >> town & 1 != 0,
        ("hireling", _, Some(index), _) => (0..24).contains(&index) && ram.u8(HIRELING_FLAGS + index) != 0,
        ("member", _, _, Some(at)) => (0..ram.u8(MEMBERS).min(8)).map(|i| PARTY + i * RECORD_BYTES).any(|r| {
            ram.u8(r + at) & flag.bits.unwrap_or(0) != 0 && flag.job.is_none_or(|job| ram.u8(r + CLASS) == job)
        }),
        _ => false,
    }
}
