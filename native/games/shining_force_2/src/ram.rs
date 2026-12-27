// SPDX-License-Identifier: GPL-3.0-only
//! Where things are in work RAM (offsets from $FF0000; words and longs have the high byte first).

/// One character record, member or enemy: 56 bytes. Offsets inside it.
pub const RECORD_SIZE: i32 = 56;
pub mod record {
    pub const NAME: i32 = 0x00; // 10 bytes of ASCII, zero padded
    pub const CLASS: i32 = 0x0a;
    pub const LEVEL: i32 = 0x0b;
    pub const HP_MAX: i32 = 0x0c; // word
    pub const HP: i32 = 0x0e; // word
    pub const MP_MAX: i32 = 0x10;
    pub const MP: i32 = 0x11;
    pub const ATTACK_BASE: i32 = 0x12;
    pub const ATTACK: i32 = 0x13;
    pub const DEFENCE_BASE: i32 = 0x14;
    pub const DEFENCE: i32 = 0x15;
    pub const AGILITY_BASE: i32 = 0x16;
    pub const AGILITY: i32 = 0x17;
    pub const MOVE_BASE: i32 = 0x18;
    pub const MOVE: i32 = 0x19;
    pub const ITEMS: i32 = 0x20; // 4 words
    pub const SPELLS: i32 = 0x28; // 4 bytes
    pub const STATUS: i32 = 0x2c; // word
    pub const X: i32 = 0x2e;
    pub const Y: i32 = 0x2f;
    pub const EXPERIENCE: i32 = 0x30;
    pub const MOVE_TYPE: i32 = 0x31; // upper 4 bits
    pub const KILLS: i32 = 0x32; // word (allies)
    pub const DEFEATS: i32 = 0x36; // word (allies)
    pub const ENEMY_TYPE: i32 = 0x37; // byte (enemies)
}
pub const NAME_LENGTH: i32 = 10;
pub const ALLY_COUNT: i32 = 30;
pub const RECORD_COUNT: i32 = 32;
/// A combatant's number: allies $00 to $1F, enemies $80 to $9F.
pub const ENEMY_BIT: i32 = 0x80;

// The saved-data block: a save slot is a straight copy of $E800-$F7AF.
pub const SAVED: i32 = 0xe800;
pub const ALLIES: i32 = 0xe800;
pub const ENEMIES: i32 = 0xef00;
pub const MONEY: i32 = 0xf600;
pub const STORAGE_COUNT: i32 = 0xf644; // probable
pub const STORAGE: i32 = 0xf646; // unconfirmed
pub const FLAGS: i32 = 0xf686;
pub const BATTLE_AREA: i32 = 0xf706; // probable
pub const MAP: i32 = 0xf711;
pub const BATTLE: i32 = 0xf712;
pub const TURN_ORDER: i32 = 0xf71a;
pub const TURN_POSITION: i32 = 0xf79a;

// The map on screen.
pub const LAYOUT: i32 = 0x0000;
pub const BLOCKS: i32 = 0x2000;
pub const VIEW_A: i32 = 0xa810;
pub const VIEW_B: i32 = 0xa814;
pub const AREA_BOUNDS: i32 = 0xa82e; // probable
pub const MAP_PLANE: i32 = 0xaf46;
pub const ENTITIES: i32 = 0xa902;
pub const CURSOR: i32 = 0xaf02;
pub const ALLY_ENTITY: i32 = 0xb140;
pub const ENEMY_ENTITY: i32 = 0xb160;

// Battle.
pub const TERRAIN: i32 = 0x5f00;
pub const MOVE_COST: i32 = 0x4400;

// Menus, shops, text.
// Shop index and the list on screen: checked at two shop keepers.
// The list is a shop's stock only while the buy list is up (scene "shop (buy list)").
pub const SHOP: i32 = 0xb6d2;
pub const LIST: i32 = 0xb0ae;
pub const LIST_LENGTH: i32 = 0xb12e;
pub const TEXT_WINDOW: i32 = 0xaf6c;
pub const PORTRAIT_WINDOW: i32 = 0xb080;
pub const PORTRAIT: i32 = 0xb0a0;

/// The 48 x 48 grids used in battle (terrain, movement cost), a byte each.
pub const GRID_SIZE: i32 = 48;
/// The entity table: 48 records of 32 bytes, then the battle cursor's.
pub const ENTITY_SIZE: i32 = 32;
pub const ENTITY_COUNT: i32 = 48;
/// An entity parked off the map stands at square 63 or beyond on both axes.
pub const OFF_MAP: f64 = 63.0;

// Progress flags: flag n is bit 7 - (n mod 8) of byte n div 8.
/// 0 to 31: member n has joined.
pub const JOINED: i32 = 0;
/// 32 to 63: member n is in the group that fights.
pub const ACTIVE: i32 = 32;
/// Battle n was won.
pub const BATTLE_DONE: i32 = 500;

pub const NO_BATTLE: i32 = 0xff;
pub const MAP_COUNT: i32 = 79;
pub const BATTLE_COUNT: i32 = 45;

/// A map is at most 64 x 64 squares, of 3 x 3 cells, 24 x 24 pixels.
pub const MAP_BLOCKS: i32 = 64;
pub const BLOCK_PIXELS: i32 = 24;
/// Positions and cameras count sixteenths of a pixel.
pub const UNITS_PER_PIXEL: i32 = 16;
pub const UNITS_PER_BLOCK: i32 = 384;
/// The picture's top row shows the map this many pixels below the camera's Y.
pub const SCREEN_TOP: i32 = 8;
