// SPDX-License-Identifier: GPL-3.0-only

/// The top left of the picture and the brother, in pixels of the world.
pub const VIEW_X: i32 = 0xf19c;
pub const VIEW_Y: i32 = 0xf19e;
pub const HERO_X: i32 = 0xf1a0;
pub const HERO_Y: i32 = 0xf1a2;
pub const BRAVERY: i32 = 0xf1be;
pub const LUCK: i32 = 0xf1c0;
pub const KINDNESS: i32 = 0xf1c2;
pub const WEALTH: i32 = 0xf1c4;
pub const HUNGER: i32 = 0xf1c6;
pub const TIREDNESS: i32 = 0xf1c8;
/// 1 Julian, 2 Phillip, 3 Kevin; 0 at the title and 4 once all three are lost.
pub const BROTHER: i32 = 0xf1ca;
/// The time of day, 0 to 23999 from midnight.
pub const CLOCK: i32 = 0xf1d2;
/// Not 0 while the picture fades, a map is open or something else holds the game up.
pub const HELD_UP: i32 = 0xf1ec;
/// Where the fairy would bring him back to: the last quiet place he stood.
pub const WAKE_X: i32 = 0xf1a4;
pub const WAKE_Y: i32 = 0xf1a6;
pub const BAG: i32 = 0xefc0;
pub const VITALITY: i32 = 0xa58e;
pub const WEAPON: i32 = 0xa588;
pub const DOING: i32 = 0xa58c;
pub const DEAD: i32 = 15;
/// The game's window on the world; the parchment and the menu are below it.
pub const VIEW_W: i32 = 320;
pub const VIEW_H: i32 = 144;
/// The pad as the game read it: up, down, left, right, B, C, A, Start from the lowest bit.
pub const PAD_READ: i32 = 0xef98;
pub const MENU_OPEN: i32 = 0xefa2;
/// 0 Action, 1 Items; the choice in it; and paused by its own Pause.
pub const MENU: i32 = 0xefa4;
pub const CHOICE: i32 = 0xefa6;
pub const PAUSED: i32 = 0xefa8;
/// The weapon the Items menu would draw next.
pub const NEXT_WEAPON: i32 = 0xefbc;
pub static BROTHERS: &[&str] = &["", "Julian", "Phillip", "Kevin"];
pub static TIMES: &[&str] = &["Night", "Morning", "Midday", "Evening"];
/// From here on wizards and priests help.
pub const KIND_ENOUGH: i32 = 10;
/// From these on the game says so, and past the last it takes vitality.
pub static HUNGRY: &[i32] = &[35, 60, 100];
pub static TIRED: &[i32] = &[50, 70, 160];
