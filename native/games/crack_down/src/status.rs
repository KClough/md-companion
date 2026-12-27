// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: the act, the player's figures, and the places on the map.

use crate::things::{single, sites, Site};
use crate::wideview::{ACT_SIZE, CAMERA_X, CAMERA_Y};
use shared::{Bytes, View};

/// The number of the act, from 0.
pub const ACT: i32 = 0xe012;

/// A rectangle of the act that leads out of it.
pub struct Exit {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}
say::fields!(Exit { x, y, w, h });

/// The act's exits, up to two, as the game tests them ($D34E): corners in tiles, from a table by act ($D470).
fn exits(rom: &[u8], act: i32) -> Vec<Exit> {
    let at = if act < 16 { rom.address(0xd470 + act * 4) } else { 0 };
    if at == 0 || at as usize + 8 > rom.len() {
        return Vec::new();
    }
    let corners = |at| [0, 1, 2, 3].map(|k| rom.u8(at + k) * 8);
    let both = [at, at + 4].into_iter().take_while(|&at| rom.u8(at) != 255).map(corners);
    let inside = both.filter(|&[x, y, right, bottom]| right >= x && bottom >= y && right < ACT_SIZE[0] && bottom < ACT_SIZE[1]);
    inside.map(|[x, y, right, bottom]| Exit { x, y, w: right - x + 16, h: bottom - y + 16 }).collect()
}

pub struct Status {
    pub act: i32,
    /// Marks still to be reached.
    pub remaining: i32,
    /// The places still there.
    pub marks: Vec<Site>,
    /// Once no mark remains.
    pub exits: Vec<Exit>,
    pub x: i32,
    pub y: i32,
    pub camera_x: i32,
    pub camera_y: i32,
    pub time: String,
    pub lives: i32,
    pub credits: i32,
    pub ammo: i32,
    pub reserve: i32,
    pub special: i32,
}
say::fields!(Status { act, remaining, marks, exits, x, y, camera_x, camera_y, time, lives, credits, ammo, reserve, special });

fn status(rom: &[u8], ram: &[u8]) -> Option<Status> {
    let (act, seconds, remaining) = (ram.u16(ACT), ram.u16(0xe01a), ram.u16(0xe1c2));
    let (x, y) = (ram.u16(0x3006), ram.u16(0x3008));
    if !single(ram) || x >= ACT_SIZE[0] || y >= ACT_SIZE[1] || remaining > 32 || seconds == 0 {
        return None;
    }
    Some(Status {
        act: act + 1,
        remaining,
        marks: sites(ram).filter(|s| s.state == 0).collect(),
        exits: if remaining == 0 { exits(rom, act) } else { Vec::new() },
        x: x + 8,
        y: y + 8,
        camera_x: ram.u16(CAMERA_X),
        camera_y: ram.u16(CAMERA_Y),
        time: format!("{}:{:02}", seconds / 60, seconds % 60),
        lives: ram.u16(0xe050),
        credits: ram.u16(0xe160),
        ammo: ram.u16(0xe056),
        reserve: ram.u16(0xe058),
        special: ram.u16(0xe05a),
    })
}

pub struct Seen {
    pub status: Option<Status>,
}
say::fields!(Seen { status });

#[derive(Default)]
pub struct Reader {
    /// The act is on the screen.
    pub playing: bool,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        Seen { status: if self.playing { status(rom, ram) } else { None } }
    }
}
