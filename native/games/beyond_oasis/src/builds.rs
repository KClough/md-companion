// SPDX-License-Identifier: GPL-3.0-only
//! The game (The Story of Thor outside North America) was released in six builds. They keep the same work RAM; the code is
//! the same but lies at other addresses, and the four European ones draw 240 lines.
//!
//! The US addresses are from the public disassembly at github.com/tylerphotos/beyondoasis-disasm; the others were found by
//! matching its routines instruction by instruction. A build is known by what its own code says at those addresses, so a
//! Tweak does not hide it.

use shared::Bytes;

/// The button that chooses in the menus and on the name screen. Where it is A, C does the same and B goes back; where it is
/// B, the other two go back. In play the buttons are the same.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Confirm {
    A,
    B,
}

pub struct Build {
    pub version: &'static str,
    pub confirm: Confirm,
    /// Lines the game draws.
    pub lines: i32,
    /// The routine that builds a frame's sprite list.
    pub sprites: i32,
    /// The item names: the operand that names the table, and the table.
    pub names: [i32; 2],
    /// The packed letters, likewise, and the routine that unpacks them.
    pub font: [i32; 2],
    pub unpack: i32,
    /// Palette line 0 as the game sets it in play.
    pub palette: i32,
    /// The pause menu's weapon loop, its item loop, and where that ends.
    pub weapon_menu: i32,
    pub item_menu: i32,
    pub item_menu_end: i32,
    /// The recovery of health and spirit points.
    pub recover: i32,
    /// On the name screen: the return address on the stack, and what A2 holds.
    pub name_wait: i32,
    pub name_text: i32,
}

/// The US build is the first.
pub static BUILDS: &[Build] = &[
    Build {
        version: "US",
        confirm: Confirm::B,
        lines: 224,
        sprites: 0xa196,
        names: [0x41a8, 0x5cc16],
        font: [0x194a, 0x16943c],
        unpack: 0x3820,
        palette: 0x474,
        weapon_menu: 0x4416,
        item_menu: 0x4708,
        item_menu_end: 0x494c,
        recover: 0x53a2,
        name_wait: 0x1432,
        name_text: 0xff6f0a,
    },
    Build {
        version: "Europe",
        confirm: Confirm::B,
        lines: 240,
        sprites: 0xa3dc,
        names: [0x433c, 0x5cc16],
        font: [0x194a, 0x16943c],
        unpack: 0x39b4,
        palette: 0x474,
        weapon_menu: 0x45aa,
        item_menu: 0x489c,
        item_menu_end: 0x4ae0,
        recover: 0x5536,
        name_wait: 0x1432,
        name_text: 0xff6f0a,
    },
    Build {
        version: "France",
        confirm: Confirm::B,
        lines: 240,
        sprites: 0xa336,
        names: [0x4348, 0x5cc1a],
        font: [0x1944, 0x169994],
        unpack: 0x39c0,
        palette: 0x474,
        weapon_menu: 0x45b6,
        item_menu: 0x48a8,
        item_menu_end: 0x4aec,
        recover: 0x5542,
        name_wait: 0x142c,
        name_text: 0xff6e6a,
    },
    Build {
        version: "Germany",
        confirm: Confirm::B,
        lines: 240,
        sprites: 0xa322,
        names: [0x4334, 0x5cc18],
        font: [0x1942, 0x1693fe],
        unpack: 0x39ac,
        palette: 0x474,
        weapon_menu: 0x45a2,
        item_menu: 0x4894,
        item_menu_end: 0x4ad8,
        recover: 0x552e,
        name_wait: 0x142a,
        name_text: 0xff6e0a,
    },
    Build {
        version: "Spain",
        confirm: Confirm::B,
        lines: 240,
        sprites: 0xa32a,
        names: [0x433c, 0x5cc16],
        font: [0x194a, 0x169db2],
        unpack: 0x39b4,
        palette: 0x474,
        weapon_menu: 0x45aa,
        item_menu: 0x489c,
        item_menu_end: 0x4ae0,
        recover: 0x5536,
        name_wait: 0x1432,
        name_text: 0xff6f0a,
    },
    Build {
        version: "Japan",
        confirm: Confirm::A,
        lines: 224,
        sprites: 0xa1c8,
        names: [0x42e2, 0x5cc16],
        font: [0x1938, 0x16cc3c],
        unpack: 0x39c4,
        palette: 0x46a,
        weapon_menu: 0x4550,
        item_menu: 0x47f0,
        item_menu_end: 0x49e8,
        recover: 0x53cc,
        name_wait: 0x1420,
        name_text: 0xff6f0a,
    },
];

impl Build {
    pub fn of(rom: &[u8]) -> Option<&'static Build> {
        BUILDS.iter().find(|b| rom.len() as i32 >= b.font[1] && b.fits(rom))
    }

    fn fits(&self, rom: &[u8]) -> bool {
        let long = |at: i32, value: u32| rom.u32(at) == value;
        let word = |at: i32, value: i32| rom.u16(at) == value;
        let tables = [self.names, self.font].iter().all(|&[at, table]| long(at, table as u32));
        // The cursors of the two menus.
        let menus = long(self.weapon_menu + 0x6c, 0xff0e50) && long(self.item_menu + 0x48, 0xff0e51);
        // The shifts that make a quarter and a half, and the call that fills a bar.
        let recover = [(0x06, 0xe448), (0x76, 0xe248), (0x7a, 0xe248), (0xb0, 0x6100)];
        long(self.sprites, 0x51f9_00ff)
            && word(self.sprites + 4, 0x1651)
            && tables
            && menus
            && recover.iter().all(|&(at, value)| word(self.recover + at, value))
    }
}
