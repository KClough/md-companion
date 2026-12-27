// SPDX-License-Identifier: GPL-3.0-only
//! Which of the game's screens takes a tap, and where its choices are. Positions were measured with the pad in the first
//! UK park; on the menu screens they are half the two words at `$CDAE`. Each hit box stays local to its screen, so an
//! entry that is not offered never selects its neighbour.

use crate::park::{has_park, Point, SCREEN, TOOL};
use crate::wideview::layout;
use shared::Bytes;
use widescreen::Machine;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Screen {
    Park,
    /// The icons along the bottom.
    Icons,
    /// The quick choices of one icon.
    Quick(i32),
    Tune,
    /// One of the buying screens, by its number.
    Buy(i32),
    Question,
    Offer,
    Guest,
    Bank,
    Main,
}

pub fn screen(m: &Machine) -> Option<Screen> {
    let (ram, vram) = (m.ram, &m.vdp.vram[..]);
    let id = ram.u16(SCREEN);
    if id != 0 {
        if ram.u8(0xcda5) == 0 || vram.u16(0xf004) != 0xa6ec || !has_park(ram) {
            return None;
        }
        return match id {
            0x36 | 0x3a | 0x3c | 0x3e => Some(Screen::Buy(id)),
            0x4a => Some(Screen::Question),
            0x56 if ram.u16(0xcdb6) == 0x100 => Some(Screen::Offer),
            0x42 if ram.u16(0xcdb4) == 18 => Some(Screen::Guest),
            0x38 => Some(Screen::Bank),
            0x50 if ram.u16(0xcdb4) == 10 => Some(Screen::Main),
            _ => None,
        };
    }
    if !layout(m) || ram.u8(0xcda5) != 0 || vram.u16(0xf004) & 0x9fff != 0x86ec {
        return None;
    }
    match ram.u8(0xcda4) {
        1 if vram.u16(0xc318) == 0xc680 => Some(if ram.u16(0xcdb4) == 18 { Screen::Tune } else { Screen::Icons }),
        1 => {
            let icon = ram.u16(0xcdb4);
            (matches!(icon, 4 | 6..=9) && ram.u8(0xcdb6) == 3).then_some(Screen::Quick(icon))
        }
        0 if vram.u16(0xf006) == 280 && vram.u16(0xf000) == 232 => Some(Screen::Park),
        _ => None,
    }
}

/// The tool in the hand.
pub fn tool(ram: &[u8]) -> i32 {
    ram.u16(TOOL)
}

/// The menu pointer.
pub fn pointer(ram: &[u8]) -> Point {
    Point { x: ram.u16(0xcdae) / 2, y: ram.u16(0xcdb0) / 2 }
}

/// The choice of a menu screen that the picture's dot `x`, `y` is on.
pub fn entry(screen: Screen, x: i32, y: i32) -> Option<Point> {
    let hit = |cx: i32, cy: i32, dx: i32, dy: i32| {
        ((cx - dx..cx + dx).contains(&x) && (cy - dy..cy + dy).contains(&y)).then_some(Point { x: cx, y: cy })
    };
    let first = |xs: &[i32], cy: i32, dx: i32, dy: i32| xs.iter().find_map(|&cx| hit(cx, cy, dx, dy));
    let square = |cx: i32, cy: i32| hit(cx, cy, 12, 12);
    match screen {
        Screen::Park => None,
        Screen::Icons => [69, 93]
            .iter()
            .find_map(|&cy| first(&[120, 144, 168, 192], cy, 12, 12))
            .or_else(|| ((156..200).contains(&x) && (105..129).contains(&y)).then_some(Point { x: 168, y: 117 })),
        Screen::Quick(icon) => {
            let across: &[i32] = if icon == 4 { &[124, 148, 172] } else { &[124, 148, 172, 196] };
            let feature = icon == 8;
            let found = first(across, if feature { 124 } else { 132 }, 12, 12);
            found.or_else(|| square(124, 148).filter(|_| feature))
        }
        Screen::Tune => square(148, 141),
        Screen::Guest => hit(296, 204, 14, 12),
        Screen::Question | Screen::Offer => hit(84, 135, 16, 14).or_else(|| hit(240, 135, 16, 14)),
        Screen::Buy(_) => first(&[28, 84, 156, 228, 284], 92, 19, 17)
            .or_else(|| hit(244, 116, 14, 7))
            .or_else(|| hit(274, 116, 14, 7))
            .or_else(|| hit(300, 188, 12, 8))
            .or_else(|| hit(300, 204, 12, 8)),
        Screen::Main => (84..=164).step_by(16).find_map(|cy| hit(166, cy, 52, 8)),
        Screen::Bank => hit(296, 200, 14, 14).or_else(|| [172, 188, 204].iter().find_map(|&cy| first(&[240, 264], cy, 12, 8))),
    }
}
