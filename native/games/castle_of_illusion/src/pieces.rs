// SPDX-License-Identifier: GPL-3.0-only
//! The sprites of the objects that the game keeps but leaves out of the chip's list: those beside the console's picture,
//! which its builder ($1AB6) clips up and down ($1C1E) and sideways ($1C34), and those on the lines behind the status bar,
//! where it hides every sprite.

use crate::wideview::{CAMERA_X, CAMERA_Y, FIELD_LINES, UPSIDE_DOWN};
use shared::Bytes;
use widescreen::Sprite;

/// Two lists of the objects to draw, each with the variable that holds its end.
const QUEUES: [(i32, i32); 2] = [(0xe800, 0xf28a), (0xe880, 0xf28e)];
pub const OBJECTS: i32 = 0xd000;
pub const OBJECTS_END: i32 = 0xe000;
/// At most so many extra sprites.
pub const MOST: usize = 240;

/// What the picture covers, counted from the top-left corner of the console's own.
#[derive(Clone, Copy)]
pub struct Reach {
    pub left: i32,
    pub right: i32,
    pub top: i32,
    pub bottom: i32,
}

/// `cut` makes a copy of a sprite with only its first lines: in the Library a pair of hiding sprites marks where the milk
/// begins, and ends every object listed after it there.
pub fn pieces(rom: &[u8], ram: &[u8], view: Reach, out: &mut Vec<Sprite>, mut cut: impl FnMut(Sprite, i32) -> Sprite) {
    let mut surface = i32::MAX;
    let turned = ram.u8(UPSIDE_DOWN) != 0;
    let camera = (ram.s16(CAMERA_X), ram.s16(CAMERA_Y));
    for (start, end) in QUEUES {
        let end = ram.u16(end);
        if end > start + 128 {
            continue;
        }
        for object in (start..end).step_by(2).map(|at| ram.u16(at)) {
            if !(OBJECTS..OBJECTS_END).contains(&object) || object & 63 != 0 || ram.u16(object) == 0 {
                continue;
            }
            // Counted from the picture's corner, not from the level's ($1AF2).
            let fixed = ram.u8(object + 2) & 8 != 0;
            let unclipped = ram.u8(object + 14) & 32 != 0;
            if fixed && unclipped && ram.u16(object + 16) == 0 {
                surface = surface.min(ram.u16(object + 20) - 128);
            }
            let table = ram.address(object + 6);
            // What is not clipped sideways is in the chip's list wherever it lies.
            if unclipped || !(1..rom.len() as i32).contains(&table) {
                continue;
            }
            let animation = table + rom.s16(table + ram.u8(object + 10));
            let frame = ram.u8(object + 11);
            // Objects with bit 1 choose their frame themselves (the leaves of Stage 1), past the count of the others.
            if animation < 0 || frame >= rom.u8(animation) && ram.u8(object + 2) & 2 == 0 {
                continue;
            }
            let offset = rom.u16(animation + 2 + frame * 2);
            let flip = offset & 0x8000 != 0;
            let data = animation + (offset & 0x7fff);
            if data >= rom.len() as i32 || rom.u8(data) >= 80 {
                continue;
            }
            let from = if fixed { (128, 128) } else { camera };
            let (cx, cy) = (ram.s16(object + 16) - from.0, ram.s16(object + 20) - from.1);
            let signed = |at: i32| rom.u8(at) as i8 as i32;
            for at in (0..=rom.u8(data)).map(|i| data + 6 + i * 5).take_while(|at| at + 4 < rom.len() as i32) {
                let mut s = Sprite { size: rom.u8(at + 1), ..Sprite::default() };
                let (dx, tall) = (signed(at + 4), s.height());
                s.x = cx + if flip { -dx - s.width() } else { dx };
                let top = cy + signed(at);
                s.y = if turned { FIELD_LINES - top - tall } else { top };
                if s.size > 15 || s.y + tall <= view.top || s.y >= view.bottom || s.x >= view.right || s.x + s.width() <= view.left {
                    continue;
                }
                if (-32..352).contains(&s.x) && (-32..256).contains(&top) && s.y + tall <= FIELD_LINES {
                    // In the chip's list.
                    continue;
                }
                if out.len() == MOST {
                    return;
                }
                let own = rom.u16(at + 2) ^ if flip { 0x800 } else { 0 };
                s.attr = (ram.u16(object + 4) + own) & 0xffff ^ if turned { 0x1000 } else { 0 };
                if s.y + tall > surface {
                    if s.y >= surface {
                        continue;
                    }
                    s = cut(s, surface - s.y);
                }
                out.push(s);
            }
        }
    }
}
