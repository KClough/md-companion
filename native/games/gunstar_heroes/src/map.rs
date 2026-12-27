// SPDX-License-Identifier: GPL-3.0-only
//! Where the player is on the ground of a stage. A stage's layout lies in work RAM whole, but the art of its later parts is
//! loaded on the way, while the camera stands still, so each part is a map of its own.

use crate::wideview::{ACTIVE, CAMERA_X, CAMERA_Y, LAYOUT, STAGE};
use shared::facts::Table;
use shared::Bytes;

/// A part of a stage, in chunks of 256 pixels of the layout. `from` is the camera's x from which its art is loaded.
pub struct Part {
    pub from: i32,
    pub left: i32,
    pub right: i32,
    pub top: i32,
    pub bottom: i32,
    pub name: &'static str,
}

/// Left out: the mine's track, which goes round, the ship's columns, which move each by itself, and the flight.
pub static PARTS: Table<i32, &'static [Part]> = Table(&[
    (
        0,
        &[
            Part { from: 0, left: 0, right: 13, top: 7, bottom: 8, name: "The wood" },
            Part { from: 3297, left: 13, right: 25, top: 2, bottom: 8, name: "The pyramid" },
            Part { from: 6144, left: 24, right: 32, top: 6, bottom: 8, name: "The log fort" },
        ],
    ),
    (12, &[Part { from: 0, left: 0, right: 12, top: 0, bottom: 1, name: "The fortress" }]),
    (
        16,
        &[
            Part { from: 0, left: 0, right: 21, top: 0, bottom: 1, name: "The road" },
            Part { from: 5377, left: 21, right: 26, top: 0, bottom: 1, name: "The end of the road" },
        ],
    ),
]);

pub struct Ground {
    pub key: String,
    pub name: &'static str,
    /// Which part of how many.
    pub part: i32,
    pub parts: i32,
    pub width: i32,
    pub height: i32,
    /// In pixels of the picture: the player, and the left top corner of the console's picture.
    pub x: i32,
    pub y: i32,
    pub view_x: i32,
    pub view_y: i32,
}
say::fields!(Ground { key, name, part, parts, width, height, x, y, view_x, view_y });

/// The parts of the stage and the one the camera is in.
pub fn part_of(ram: &[u8]) -> Option<(&'static [Part], usize)> {
    let all = *PARTS.get(ram.u16(STAGE))?;
    let n = all.iter().rposition(|p| ram.u16(CAMERA_X) >= p.from)?;
    let p = &all[n];
    // The palace lies under the fortress on the same layout; between two stages the layout is empty.
    let there = ram.u16(CAMERA_Y) < p.bottom * 256 && ram.u8(LAYOUT + (p.bottom - 1) * 32 + p.left) != 0;
    there.then_some((all, n))
}

pub fn ground(ram: &[u8]) -> Option<Ground> {
    let (all, n) = part_of(ram)?;
    let p = &all[n];
    let (view_x, view_y) = (ram.u16(CAMERA_X) - p.left * 256, ram.u16(CAMERA_Y) - p.top * 256);
    let who = if ram.u8(ACTIVE) & 1 != 0 { 0xa400 } else { 0xa600 };
    let (width, height) = ((p.right - p.left) * 256, (p.bottom - p.top) * 256);
    Some(Ground {
        key: format!("gunstar {} {n}", ram.u16(STAGE)),
        name: p.name,
        part: n as i32 + 1,
        parts: all.len() as i32,
        width,
        height,
        x: (view_x + ram.u16(who + 0x10) - 128).clamp(0, width - 1),
        y: (view_y + ram.u16(who + 0x14) - 128).clamp(0, height - 1),
        view_x,
        view_y,
    })
}
