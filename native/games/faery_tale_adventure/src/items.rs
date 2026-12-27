// SPDX-License-Identifier: GPL-3.0-only

pub struct Item {
    pub name: &'static str,
    pub does: &'static str,
    /// Its picture in the game's menu, by number.
    pub icon: Option<i32>,
    /// Its place in the game's Items menu, for what can be used there.
    pub r#use: Option<i32>,
}

pub static ITEMS: &[Item] = &[
    Item { name: "Dirk", does: "A hit takes 1 or 3.", icon: Some(0), r#use: Some(0) },
    Item { name: "Mace", does: "A hit takes 2 or 4.", icon: Some(1), r#use: Some(0) },
    Item { name: "Sword", does: "A hit takes 3 or 5.", icon: Some(2), r#use: Some(0) },
    Item { name: "Bow", does: "A shot takes 4 to 11 and an arrow.", icon: Some(3), r#use: Some(0) },
    Item { name: "Magic Wand", does: "A shot takes 4 to 11, without arrows.", icon: Some(4), r#use: Some(0) },
    Item { name: "Golden Lasso", does: "Lets you ride the swan.", icon: None, r#use: None },
    Item { name: "Sea Shell", does: "Calls the turtle to a shore.", icon: Some(20), r#use: Some(14) },
    Item { name: "Sunstone", does: "Lets your weapons hurt the witch.", icon: None, r#use: None },
    Item { name: "Arrows", does: "For the bow.", icon: None, r#use: None },
    Item { name: "Blue Stone", does: "In a stone ring: go to another ring.", icon: Some(13), r#use: Some(7) },
    Item { name: "Green Jewel", does: "Lights up the dark for a while.", icon: Some(14), r#use: Some(8) },
    Item { name: "Glass Vial", does: "Gives back 4 to 11 vitality.", icon: Some(15), r#use: Some(9) },
    Item { name: "Crystal Orb", does: "Shows hidden things for a while.", icon: Some(16), r#use: Some(10) },
    Item { name: "Bird Totem", does: "Shows the land around you from above.", icon: Some(17), r#use: Some(11) },
    Item { name: "Gold Ring", does: "Everyone else stands still for a while.", icon: Some(18), r#use: Some(12) },
    Item { name: "Jade Skull", does: "Kills foes near you, 1 bravery each.", icon: Some(19), r#use: Some(13) },
    Item { name: "Gold Key", does: "Opens one lock of its colour.", icon: Some(6), r#use: Some(1) },
    Item { name: "Green Key", does: "Opens one lock of its colour.", icon: Some(7), r#use: Some(2) },
    Item { name: "Blue Key", does: "Opens one lock of its colour.", icon: Some(8), r#use: Some(3) },
    Item { name: "Red Key", does: "Opens one lock of its colour.", icon: Some(9), r#use: Some(4) },
    Item { name: "Grey Key", does: "Opens one lock of its colour.", icon: Some(10), r#use: Some(5) },
    Item { name: "White Key", does: "Opens one lock of its colour.", icon: Some(11), r#use: Some(6) },
    Item { name: "Talisman", does: "What the brothers set out for.", icon: None, r#use: None },
    Item { name: "Rose", does: "Keeps you from burning in the lava.", icon: None, r#use: None },
    Item { name: "Apple", does: "Eaten by itself when you are hungry.", icon: None, r#use: None },
    Item { name: "Gold Statue", does: "Five of them open the hidden city.", icon: None, r#use: None },
    Item { name: "Book", does: "Nothing in the game asks for it.", icon: None, r#use: None },
    Item { name: "Herb", does: "Nothing in the game asks for it.", icon: None, r#use: None },
    Item { name: "Writ", does: "The King's letter, for his priest.", icon: None, r#use: None },
    Item { name: "Bone", does: "Something to give to a spirit.", icon: None, r#use: None },
    Item { name: "Shard", does: "Lets you pass where others cannot.", icon: None, r#use: None },
];
/// The Items menu's place for the weapons, and how many things there are weapons.
pub const WEAPONS: i32 = 5;
pub const ARROWS: i32 = 8;
pub const APPLE: i32 = 24;
pub const STATUE: i32 = 25;
