// SPDX-License-Identifier: GPL-3.0-only
//! The level in memory: its blocks, the figures of the status display, and what is still to be found.
//!
//! The loader at $D316 stores the block counts and $D3AE the two pointers. The columns at $1AD2 and the rows at $1D10 use
//! the same grid.

use shared::Bytes;

/// What lies elsewhere in the two revisions. Every other place the features read is the same in both.
#[derive(Debug)]
pub struct Revision {
    /// Work RAM: the end of the actors, the front blocks, their flags, the back blocks and the frames' base tiles.
    pub actors_end: i32,
    pub blocks: i32,
    pub flags: i32,
    pub back: i32,
    pub tiles: i32,
    /// ROM: the frame table, and the touch routines of a prisoner, a pick-up and a door.
    pub frames: i32,
    prisoner: u32,
    pickup: u32,
    door: u32,
}

static REV01: Revision = Revision {
    actors_end: 0x4db8,
    blocks: 0x5fb8,
    flags: 0x9138,
    back: 0xc2b8,
    tiles: 0xdc80,
    frames: 0x46342,
    prisoner: 0x1b80c,
    pickup: 0x1b0c6,
    door: 0x15b3e,
};
/// Twelve fewer actors, so what follows them in work RAM is $6C0 lower; the code is the same, a little earlier.
static REV00: Revision = Revision {
    actors_end: 0x46f8,
    blocks: 0x58f8,
    flags: 0x8a78,
    back: 0xbbf8,
    tiles: 0xd5c0,
    frames: 0x46248,
    prisoner: 0x1b7c0,
    pickup: 0x1b07a,
    door: 0x15b2a,
};

/// The column writer at $1A96 names the front blocks: lea ($FF5FB8).l,a0, or $FF58F8 in revision 00.
fn revision_of(rom: &[u8]) -> &'static Revision {
    if rom.u32(0x1a96) == 0x41f9_00ff && rom.u16(0x1a9a) == REV00.blocks { &REV00 } else { &REV01 }
}

#[derive(Clone, Copy, Debug)]
pub struct Level {
    pub at: &'static Revision,
    pub number: i32,
    /// In blocks of 16 pixels, the front's and the back's.
    pub width: i32,
    pub height: i32,
    back_width: i32,
    back_height: i32,
    /// 32 inside a passage: the blocks with that flag are shown then, else those without it.
    pub layer: i32,
    /// The blocks' four cells each, in ROM.
    pub front: i32,
    pub back: i32,
    base: i32,
}

/// The camera's x and y.
pub const CAMERA: [i32; 2] = [0x81c, 0x820];
/// Ripley's x and y.
pub const RIPLEY: [i32; 2] = [0x334c, 0x3350];

impl Level {
    pub fn read(rom: &[u8], r: &[u8]) -> Option<Level> {
        let at = revision_of(rom);
        let l = Level {
            at,
            number: r.u16(0x812),
            width: r.u16(0x834),
            height: r.u16(0x836),
            back_width: r.u16(0x838),
            back_height: r.u16(0x83a),
            // $3DA requests a layer before the fade. $504 commits it only after the plane writers finish, while the
            // palette is black.
            layer: r.u16(0x898),
            front: r.address(0x83c),
            back: r.address(0x840),
            base: r.u16(0x89c),
        };
        let good = r.u16(0x7f8) == 1
            && r.u16(0x85c) == 1
            && (1..=20).contains(&l.number)
            && (l.layer == 0 || l.layer == 32)
            && l.width >= 20
            && l.height >= 14
            && l.width * l.height <= at.flags - at.blocks
            && l.back_width >= 20
            && l.back_height >= 14
            && l.back_width * l.back_height <= at.tiles - at.back;
        good.then_some(l)
    }

    /// The opening sky is as wide as the plane.
    pub fn is_sky(&self) -> bool {
        self.back_width == 32
    }

    pub fn flag(&self, r: &[u8], n: i32) -> i32 {
        r.u8(self.at.flags + n)
    }

    /// The front's block, by its place in memory: the columns one after another.
    pub fn block(&self, r: &[u8], n: i32) -> i32 {
        if self.flag(r, n) & 32 == self.layer { r.u8(self.at.blocks + n) } else { 1 }
    }

    /// The name-table entry of a cell of 8 pixels.
    pub fn cell(&self, rom: &[u8], r: &[u8], plane: usize, x: i32, y: i32) -> i32 {
        let within = (y & 1) * 4 + (x & 1) * 2;
        if plane == 0 {
            if x < 0 || y < 0 || x >= self.width * 2 || y >= self.height * 2 {
                return 0;
            }
            return rom.u16(self.front + 8 * self.block(r, (x >> 1) * self.height + (y >> 1)) + within);
        }
        // The outdoor background. In a passage the chip's own plane is read instead. The sky spans a whole plane in the
        // opening levels and scrolls by lines. The last visible half block in the first guardian's room uses the next
        // column's head.
        let (bx, by) = ((x >> 1).rem_euclid(self.back_width), (y >> 1).clamp(0, self.back_height));
        let block = r.u8(self.at.back + bx * self.back_height + by);
        (rom.u16(self.back + 8 * block + within) + self.base) & 0xffff
    }
}

fn decimal(byte: i32) -> Option<i32> {
    (byte & 15 <= 9 && byte >> 4 <= 9).then_some((byte >> 4) * 10 + (byte & 15))
}

pub const WEAPONS: [&str; 4] = ["Pulse rifle", "Flame thrower", "Grenade launcher", "Hand grenades"];
pub const ENERGY_FULL: i32 = 63;

#[derive(Clone)]
pub struct Status {
    pub level: i32,
    /// Prisoners still to free.
    pub left: i32,
    pub time: String,
    pub lives: i32,
    pub energy: i32,
    pub weapon: i32,
    pub ammo: [i32; 4],
    pub x: i32,
    pub y: i32,
}
say::fields!(Status { level, left, time, lives, energy, weapon, ammo, x, y });

pub fn status(l: &Level, r: &[u8]) -> Option<Status> {
    let seconds = decimal(r.u8(0x867)).filter(|&s| s <= 59)?;
    Some(Status {
        level: l.number,
        left: decimal(r.u8(0x811))?,
        time: format!("{}:{seconds:02}", decimal(r.u8(0x866))?),
        lives: r.u16(0x90a),
        // $1B1A0 caps it at 63.
        energy: r.u16(0x880).min(ENERGY_FULL),
        weapon: r.u16(0x888) & 3,
        // $FF0844 to $FF084B: the weapons' packed-decimal counts, in the order A steps through.
        ammo: [0, 2, 4, 6].map(|n| decimal(r.u8(0x844 + n)).unwrap_or(0) * 100 + decimal(r.u8(0x845 + n)).unwrap_or(0)),
        // Ripley's two 32-pixel pieces start at the object's position.
        x: r.u16(RIPLEY[0]) + 16,
        y: r.u16(RIPLEY[1]) + 32,
    })
}

/// What the Map marks, in the Key's order. A pick-up's type is its placement code less 12 ($CED0 to $CF48 pass it to
/// $1203E, which keeps it in +$56); the table at $1B114 gives what each one adds: the four weapons' counts ($1B120, $1B13E,
/// $1B15C, $1B17A), energy ($1B198) and the motion tracker's charge ($1B1C2, $FF0884, which $0B9C runs down).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Prisoner,
    Exit,
    Rifle,
    Flame,
    Launcher,
    Grenades,
    Aid,
    Battery,
}

pub const KINDS: [Kind; 8] = [Kind::Prisoner, Kind::Exit, Kind::Rifle, Kind::Flame, Kind::Launcher, Kind::Grenades, Kind::Aid, Kind::Battery];

impl Kind {
    pub fn id(self) -> &'static str {
        ["prisoner", "exit", "rifle", "flame", "launcher", "grenades", "aid", "battery"][self as usize]
    }
}

/// Its middle, in pixels of the level.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Mark {
    pub kind: Kind,
    pub x: i32,
    pub y: i32,
}

const ACTORS: i32 = 0x918;
const ACTOR: usize = 0x90;

/// Every place of the game's actors.
pub fn actors(l: &Level) -> impl Iterator<Item = i32> {
    (ACTORS..l.at.actors_end).step_by(ACTOR)
}

/// Prisoners still to free, pick-ups still to take and the level's exit.
///
/// A prisoner or pick-up waits as its code in the block flags until $CDEA turns it into an actor near the screen and clears
/// the code: a prisoner 52 pixels above its block, a pick-up 8 ($1AFB0). $1B830 clears bit 8 of a prisoner's flags when
/// freed, $1B0DE bit 10 of a pick-up's when taken. A door of type 7 (the low five bits of +$56, $14F9C) is the one $153F8
/// holds shut until no prisoner is left. Each actor's box (+$78 to +$7E) gives its middle.
pub fn marks(l: &Level, r: &[u8]) -> Vec<Mark> {
    let mut out = Vec::new();
    for n in 0..l.width * l.height {
        let code = l.flag(r, n) & 31;
        let (x, y) = (n / l.height * 16, n % l.height * 16);
        match code {
            11 => out.push(Mark { kind: Kind::Prisoner, x: x + 12, y: y - 30 }),
            12..=17 => out.push(Mark { kind: KINDS[code as usize - 10], x: x + 8, y }),
            _ => {}
        }
    }
    for a in actors(l).filter(|a| r.u8(a + 3) & 1 != 0) {
        let (touch, flags, r#type) = (r.u32(a + 0x44), r.u16(a + 2), r.u16(a + 0x56));
        let middle = |at: i32, side: i32| r.s16(a + at) + ((r.s16(a + side) + r.s16(a + side + 4)) >> 1);
        let kind = if touch == l.at.prisoner && flags & 0x100 != 0 {
            Kind::Prisoner
        } else if touch == l.at.pickup && flags & 0x400 != 0 && r#type & 15 < 6 {
            KINDS[(r#type & 15) as usize + 2]
        } else if touch == l.at.door && r#type & 31 == 7 {
            Kind::Exit
        } else {
            continue;
        };
        out.push(Mark { kind, x: middle(4, 0x78), y: middle(8, 0x7a) });
    }
    out
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// Work RAM with a level of 40 by 30 blocks.
    pub fn level() -> (Vec<u8>, Level) {
        let mut ram = vec![0; 0x10000];
        for (at, word) in [(0x7f8, 1), (0x85c, 1), (0x812, 3), (0x834, 40), (0x836, 30), (0x838, 32), (0x83a, 16)] {
            ram[at + 1] = word;
        }
        let level = Level::read(&[], &ram).unwrap();
        (ram, level)
    }

    #[test]
    fn what_waits_in_the_flags_is_marked() {
        let (mut ram, level) = level();
        ram[REV01.flags as usize + 5 * 30 + 7] = 11;
        ram[REV01.flags as usize + 6 * 30 + 7] = 16;
        let marks = marks(&level, &ram);
        assert_eq!(marks, [Mark { kind: Kind::Prisoner, x: 92, y: 82 }, Mark { kind: Kind::Aid, x: 104, y: 112 }]);
    }

    #[test]
    fn a_passage_shows_only_its_own_blocks() {
        let (mut ram, level) = level();
        ram[REV01.blocks as usize + 4] = 9;
        assert_eq!(level.block(&ram, 4), 9);
        assert_eq!(Level { layer: 32, ..level }.block(&ram, 4), 1);
    }
}
