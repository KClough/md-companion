// SPDX-License-Identifier: GPL-3.0-only
//! The level map in work RAM.

/// The map of a level in squares, 19 by 26 words.
pub const MAP_COLS: i32 = 19;
pub const MAP_ROWS: i32 = 26;
pub const MAP_BYTES: usize = (MAP_COLS * MAP_ROWS * 2) as usize;

/// Work RAM (offsets from $FF0000).
pub const CAMERA_X: i32 = 0x8002;
pub const CAMERA_Y: i32 = 0x8004;
pub const SPLIT_SCREEN: i32 = 0x8010;
pub const P1_MAP: i32 = 0x81aa;
pub const P1_MAP_LEVEL: i32 = 0x912c;
