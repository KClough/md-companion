// SPDX-License-Identifier: GPL-3.0-only
//! The room on screen: which of the areas it is, and where it lies under the game's opening.

use crate::wideview::AREAS;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::Machine;

/// The area on screen, when more of it can be shown.
pub fn room(m: &Machine) -> Option<i32> {
    let (ram, rom, reg) = (m.ram, m.rom, &m.vdp.reg);
    let id = ram.u16(0xe236);
    if id >= 140 || ram.u32(0xe22e) != rom.u32(AREAS + 36 * id) {
        return None;
    }
    // Bit 4 keeps the picture from scrolling sideways: a house, a cell or a scene of one screen. With bit 0 of the
    // other the things on screen are not placed by the scroll.
    if ram.u8(0xe239) & 16 != 0 || ram.u8(0xe1f3) & 1 != 0 || ram.u16(0xe242) < ram.u16(0xe246) + 16 {
        return None;
    }
    (reg[11] & 4 == 0 && reg[11] & 3 != 1 && reg[16] == 0x11).then_some(id)
}

/// Video address of one line's two sideways scroll words.
pub fn scroll_at(vdp: &Vdp, y: i32) -> i32 {
    let line = match vdp.reg[11] & 3 {
        3 => y,
        2 => y & !7,
        _ => 0,
    };
    0xbc00 + 4 * line
}

#[derive(Clone, Copy, Default)]
pub struct Place {
    /// Room pixel at the left of the opening when each plane's scroll is zero.
    pub ground: i32,
    pub distance: i32,
    /// Room pixel people are placed from.
    pub x: i32,
    pub y: i32,
}

/// The routine at $FD08 places people by eight times the camera column plus the scroll's last three bits. The loader at
/// $19C4 clears the scroll and keeps the column, and $41EC, $42AA, $43B0 and $4420 step the two together, so what is
/// left after taking the whole scroll away is the column the room was entered (or redrawn) at.
pub fn at(ram: &[u8]) -> Place {
    let entry = |column: i32, scrolled: i32| 8 * ram.u16(column) + (ram.u16(scrolled) & 7) - ram.s16(scrolled);
    Place { ground: entry(0xe23a, 0xd8c4), distance: entry(0xe23e, 0xd8c6), x: 0, y: 0 }
}

/// The picture trails the scroll by a few pixels. Further apart, a new room has not reached the screen yet and its
/// place is not known.
pub fn settled(m: &Machine) -> bool {
    let shown = 32 - m.vdp.vram[..].s16(scroll_at(m.vdp, 32));
    i32::from((m.ram.s16(0xd8c4) - shown) as i16).abs() <= 16
}

/// In the caves without a light the game leaves the ground out of the picture.
pub fn unlit(ram: &[u8]) -> bool {
    ram.u8(0xe1f3) & 128 != 0
}

/// A cell of the room's ground. Bits 9 and 10 of the room word are the game's own marks, not part of the tile number.
pub fn foreground(ram: &[u8], x: i32, y: i32, shift: i32) -> i32 {
    ram.u16(y.wrapping_mul(2 << (shift & 15)).wrapping_add(x * 2)) & 0xf9ff
}

/// Is it this area's ground that is on screen? A talk covers part of it, another picture all of it.
pub fn ground_shown(m: &Machine, at: &Place) -> bool {
    let (ram, vram) = (m.ram, &m.vdp.vram[..]);
    if unlit(ram) {
        return true;
    }
    let left = 32 - vram.s16(scroll_at(m.vdp, 32));
    let top = ram.u16(0xdc48) >> 3;
    let shift = ram.u16(0xe27a);
    let same = (0..60).filter(|i| {
        let x = left + 8 + 8 * ((i * 7) % 30);
        let y = top + ((i * 5) % 15);
        let cell = vram.u16(0xc000 + (y & 63) * 128 + ((x >> 3) & 63) * 2);
        (cell ^ foreground(ram, (x + at.ground) >> 3, y, shift)) & 0xf8ff == 0
    });
    same.count() >= 24
}
