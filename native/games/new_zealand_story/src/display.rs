// SPDX-License-Identifier: GPL-3.0-only
//! The status display round a bigger picture: the score at the top, lives and air in the lower left corner, the letters the
//! player has at the right edge. The game writes all of it into plane A, which never scrolls and holds nothing else in a
//! round; only the mark on the air bar is a sprite. Each cell gets a fixed place in the whole picture, whatever part of it
//! is the console's.

use crate::level::{HEIGHT, WIDTH};
use shared::Bytes;
use widescreen::{Moves, Place, Round, Sprite};

const PLANE: i32 = 0xc000;
const ROW: i32 = 256;
/// The chip's sprite list.
const LIST: i32 = 0xbc00;
/// The mark on the air bar, an 8 x 8 sprite ($AAA0).
const AIR_MARK: i32 = 0x8079;
/// The letters: two columns from the seventh row on, two rows each ($A804).
const LETTERS_COLUMN: i32 = 29;
const LETTERS_ROW: i32 = 6;
/// Below this row the lives ($9E74) and the air bar ($AA5A).
const FOOT: i32 = 22;
const NOWHERE: i32 = -0x4000;
const MOST: usize = 128;

/// Takes plane A out of the console's picture, and lays its cells out in the whole one.
pub fn place(vram: &[u8], round: &mut Round) {
    let (cut_x, cut_y) = round.cut;
    let margins = round.margins;
    let (spare_x, spare_y) = (margins.left + margins.right, margins.top + margins.bottom);
    let put = |out: &mut Vec<Sprite>, x: i32, y: i32, attr: i32| {
        let (column, row) = (x >> 3, y >> 3);
        let letter = column >= LETTERS_COLUMN && (LETTERS_ROW..LETTERS_ROW + 12).contains(&row);
        let foot = row >= FOOT && column < 16;
        let right = if letter { spare_x - cut_x } else if foot { cut_x } else { spare_x >> 1 };
        let down = if foot { spare_y - cut_y } else if row < LETTERS_ROW { cut_y } else { spare_y >> 1 };
        if out.len() < MOST {
            out.push(Sprite { x: x + right - margins.left, y: y + down - margins.top, size: 0, attr, bank: false });
        }
    };
    let mut index = 0;
    for _ in 0..64 {
        let at = LIST + index * 8;
        if vram.u16(at + 4) == AIR_MARK {
            put(&mut round.overlay, (vram.u16(at + 6) & 0x1ff) - 128, (vram.u16(at) & 0x1ff) - 128, AIR_MARK);
            round.sprites[index as usize] = Place::Moved(Sprite { x: NOWHERE, y: NOWHERE, ..Sprite::default() });
        }
        index = vram.u8(at + 3) & 0x7f;
        if index == 0 || index >= 64 {
            break;
        }
    }
    for y in 0..HEIGHT / 8 {
        for x in 0..WIDTH / 8 {
            let entry = vram.u16(PLANE + y * ROW + x * 2);
            if entry != 0 {
                put(&mut round.overlay, x * 8, y * 8, entry);
            }
        }
    }
    // A window moved to no row of the picture: plane A shows the empty map there.
    round.boxes.push(Moves { x: 0, y: 0, width: WIDTH, height: HEIGHT, to: (0, -HEIGHT) });
}
