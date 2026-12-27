// SPDX-License-Identifier: GPL-3.0-only
//! The boxes in the top corners that show what the level asks for, moved to the corners of the bigger picture.
//!
//! A box is an object. The words at +$5C and +$60 of its record are its middle on the console's picture (ROM $99A62). Its
//! first sprite is the frame, 15 pixels to the left of the middle and 12 above, and the picture in it follows. The box of a
//! thing just found slides from the left corner to the right one.

use crate::level::{records, FLAGS, KIND};
use crate::tasks::BOX_KIND;
use shared::Bytes;
use widescreen::{Machine, Place, Round, Sprite};

const MIDDLE: [i32; 2] = [0x5c, 0x60];
const FRAME: [i32; 2] = [-15, -12];
const FRAME_SIZE: i32 = 15;
/// While a box slides, memory is this many pixels ahead of the video chip at most.
const AHEAD: i32 = 4;
/// The frame's inside, across and down, and how much wider the picture may be, by a few clear pixels.
const INSIDE: i32 = 32;
const CLEAR: i32 = 8;
/// Up to the first a box stands in the left corner, from the second on in the right one.
const LEFT_UNTIL: i32 = 134;
const RIGHT_FROM: i32 = 186;

/// A sprite of a box: its number in the chip's table, and the middle of its box as the chip shows it.
struct Piece {
    number: usize,
    sprite: Sprite,
    middle: i32,
}

fn pieces(ram: &[u8], vram: &[u8], table: i32) -> Vec<Piece> {
    let is_box = |at: &i32| ram.u8(at + KIND) == BOX_KIND && ram.u16(at + FLAGS) != 0;
    let boxes: Vec<[i32; 2]> = records(ram).into_iter().filter(is_box).map(|at| MIDDLE.map(|n| ram.u16(at + n))).collect();
    let mut out = Vec::new();
    if boxes.is_empty() {
        return out;
    }
    let mut frame: Option<Sprite> = None;
    let mut n = 0;
    for _ in 0..80 {
        let at = table + n * 8;
        let place = |at: i32| (vram.u16(at) & 511) - 128;
        let sprite = Sprite { x: place(at + 6), y: place(at), size: vram.u8(at + 2) & 15, attr: vram.u16(at + 4), bank: false };
        let begins = |[x, y]: &[i32; 2]| (sprite.x - x - FRAME[0]).abs() <= AHEAD && sprite.y == y + FRAME[1];
        if sprite.size == FRAME_SIZE && boxes.iter().any(begins) {
            frame = Some(sprite);
        }
        frame = frame.filter(|f| {
            let across = sprite.x >= f.x && sprite.x + sprite.width() <= f.x + INSIDE + CLEAR;
            across && sprite.y >= f.y && sprite.y + sprite.height() <= f.y + INSIDE
        });
        out.extend(frame.map(|f| Piece { number: n as usize, sprite, middle: f.x - FRAME[0] }));
        n = vram.u8(at + 3) & 127;
        if n == 0 || n >= 80 {
            break;
        }
    }
    out
}

/// How far to the right of its place a box moves in a picture `spare` pixels wider than the console's.
fn shift(middle: i32, spare: i32) -> i32 {
    let part = f64::from(middle - LEFT_UNTIL) / f64::from(RIGHT_FROM - LEFT_UNTIL);
    (part.clamp(0.0, 1.0) * f64::from(spare)).round() as i32
}

pub fn move_boxes(m: &Machine, round: &mut Round) {
    let margins = round.margins;
    for p in pieces(m.ram, &m.vdp.vram[..], (m.vdp.reg[5] as i32 & 0x7e) << 9) {
        let x = p.sprite.x - margins.left + shift(p.middle, margins.left + margins.right);
        // In front of the rocks that often fill the corner of a level.
        round.sprites[p.number] = Place::Moved(Sprite { x, y: p.sprite.y - margins.top, attr: p.sprite.attr | 0x8000, ..p.sprite });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_box_slides_from_corner_to_corner() {
        assert_eq!([20, 134, 160, 186, 300].map(|middle| shift(middle, 160)), [0, 0, 80, 160, 160]);
    }
}
