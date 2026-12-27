// SPDX-License-Identifier: GPL-3.0-only
//! Asha, what she has, her Pepelogoo, and the room she is in.

use crate::goals::{has_flag, AREA, CARRIED, FRIEND, HAS_MEDICINE};
use crate::layers::ORIGIN;
use crate::names::Names;
use shared::Bytes;

pub const NUMBER: i32 = 0xcbb4;
pub const HEARTS: i32 = 0xda76;
pub const ROOM_FOR: i32 = 0xda74;
pub const BLUE: i32 = 0xda7a;
pub const GOLD: i32 = 0xda7e;
pub const SWORD: i32 = 0xde24;
pub const SHIELD: i32 = 0xde25;
pub const ARMOUR: i32 = 0xde26;

/// Medicine does nothing by itself. When the last heart goes the game asks for Pepelogoo, hatched and not yet at its last
/// sizes; without him it is over, with the medicine unused.
pub fn can_nurse(ram: &[u8]) -> bool {
    ram.u8(FRIEND) < 3
}

/// Pepelogoo, once he is hatched. He grows after the first and the second spirit, and each gate wants its own size of him.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Friend {
    /// 1 to 3; 0 while he is not at Asha's side.
    pub size: i32,
    /// A fruit waits for him on the tree in the city, and the next gate stays shut until he has eaten it.
    pub hungry: bool,
}
say::fields!(Friend { size, hungry });

impl Friend {
    fn read(ram: &[u8]) -> Option<Friend> {
        let stage = ram.u8(FRIEND);
        let hungry = stage == 0 && has_flag(ram, 0x10b) || stage == 1 && has_flag(ram, 0x10c);
        (stage <= 5).then(|| Friend { size: if stage < 3 { stage + 1 } else { 0 }, hungry })
    }

    /// What Asha can do with him now, each line with its button.
    pub fn words(&self) -> &'static [(&'static str, &'static str)] {
        if self.size == 0 {
            return &[("", "Pepelogoo is not at Asha’s side now: no second jump and no slow fall.")];
        }
        &[
            ("Hold A", "he comes, and Asha holds him. Then:"),
            ("C, then C", "a second jump in the air, and a slow fall"),
            ("A", "throws him ahead, with Up straight up"),
            ("B or Down", "lets him go"),
        ]
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Bag {
    pub hearts: i32,
    pub capacity: i32,
    pub red: i32,
    pub blue: i32,
    pub drops: i32,
    pub gold: u32,
    pub sword: String,
    pub shield: String,
    pub armor: String,
    pub medicine: bool,
    /// Pepelogoo can give it to her.
    pub nurse: bool,
    pub friend: Option<Friend>,
    pub carried: Vec<String>,
}
say::fields!(Bag { hearts, capacity, red, blue, drops, gold, sword, shield, armor, medicine, nurse, friend, carried });

impl Bag {
    pub fn read(ram: &[u8], names: &Names) -> Option<Bag> {
        let [hearts, capacity, red, blue] = [HEARTS, ROOM_FOR, 0xda78, BLUE].map(|at| ram.u16(at));
        let [sword, shield, armour] = [SWORD, SHIELD, ARMOUR].map(|at| ram.u8(at));
        if sword > 7 || shield >> 3 != 1 || armour >> 3 != 2 || red == 0 || red + blue != capacity || hearts > capacity {
            return None;
        }
        Some(Bag {
            hearts,
            capacity,
            red,
            blue,
            drops: ram.u16(0xda7c),
            gold: ram.u32(GOLD),
            sword: names.of(sword),
            shield: names.of(shield),
            armor: names.of(armour),
            medicine: ram.u8(HAS_MEDICINE) != 0,
            nurse: can_nurse(ram),
            friend: Friend::read(ram),
            carried: CARRIED.map(|at| ram.u8(at)).filter(|&id| id != 0xff).map(|id| names.of(id)).collect(),
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Room {
    /// Area * 65536 + room.
    pub key: i32,
    /// In blocks of 16 pixels; a row holds `stride` of them.
    pub width: i32,
    pub height: i32,
    pub stride: i32,
    /// Asha's place, and the top-left of the picture, in pixels.
    pub x: i32,
    pub y: i32,
    pub left: i32,
    pub top: i32,
    /// She walks: no door, talk or menu.
    pub playing: bool,
}

/// Area and room as the game has them, which may be ahead of the room in memory.
pub fn chosen(ram: &[u8]) -> i32 {
    ram.u16(AREA) << 16 | ram.u16(NUMBER)
}

impl Room {
    /// The room in memory. In a door the game may choose the next one while the old layer is still up.
    pub fn read(ram: &[u8]) -> Option<Room> {
        let place = |at: i32| ram.u16(at) - ORIGIN;
        let (right, bottom) = (place(0xc72e) + 1, place(0xc730) + 1);
        let shift = ram.u8(0xc717);
        let (width, height) = (right / 16, bottom / 16);
        let r = Room {
            key: chosen(ram),
            width,
            height,
            stride: 8 << shift.min(8),
            x: place(0xa122),
            y: place(0xa226),
            left: place(0xc73a),
            top: place(0xc746),
            playing: ram.u8(0x9f1a) == 0xc0,
        };
        let loaded = ram.u8(0xc716) == 0xc0 && ram.u8(0x96c1) == 0 && ram.u8(0x9f1a) & 0xc0 == 0xc0;
        let known = ram.u32(0xc722) == 0xffff_0000 && ram.u16(AREA) == ram.u16(0xcbb6);
        let fits = right % 16 == 0 && bottom % 16 == 0 && width > 0 && height > 0 && shift <= 7 && width <= r.stride && r.stride * height <= 0x2000;
        let inside = (0..width * 16).contains(&r.x) && (0..height * 16).contains(&r.y);
        (loaded && known && fits && inside).then_some(r)
    }

    pub fn area(&self) -> i32 {
        self.key >> 16
    }

    /// The kind of a block: 1 is solid ground.
    pub fn block(&self, ram: &[u8], x: i32, y: i32) -> i32 {
        ram.u8(0x6000 + (ram.u16(2 * (y * self.stride + x)) & 0x3ff))
    }
}
