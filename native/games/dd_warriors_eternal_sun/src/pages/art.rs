// SPDX-License-Identifier: GPL-3.0-only
//! The land above ground as one picture in the game's own art: the castle and the valley lie on one sheet of 768 by 768
//! cells that the cartridge holds whole. The tiles in video memory differ between the castle and the valley, so each gives
//! a picture of its own, true only on its own side of the castle's walls; the page lays the castle's over the valley's.

use crate::companion::{Seen, SheetView};
use crate::places::{LAND, LAND_SIDE, SQUARE};
use crate::wideview::{land_tile, overhead, SIDE};
use mdpages::artmap::{Builder, Facts, Pace, Picture};
use mdpages::map::{At, UNSEEN};
use mdpages::ui::{Land, Pen, Unseen};
use mdpages::Console;
use shared::Bytes;
use std::sync::Arc;

/// The land's side in pixels.
const LONG: i32 = SIDE * 8;
/// The castle inside its walls, in the land's pixels (left, top, right, bottom): its main block and the wing of the hall.
const WALLS: [[i32; 4]; 2] = [[2690, 3456, 3458, 4222], [2496, 3836, 2700, 4222]];
/// All the rest.
const OUTSIDE: [[i32; 4]; 5] =
    [[0, 0, LONG, 3456], [0, 4222, LONG, LONG], [3458, 3456, LONG, 4222], [0, 3456, 2690, 3836], [0, 3836, 2496, 4222]];
/// The sides of the walls, as `Views` names them.
const SIDES: [&str; 2] = ["castle", "valley"];

struct WholeLand;

impl Facts for WholeLand {
    fn key(&mut self, c: &Console) -> String {
        SIDES[usize::from(c.ram.u8(LAND) != 0)].into()
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        (overhead(c.ram) && c.ram.u8(LAND) < 2).then_some([LONG as usize; 2])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        overhead(c.ram) && c.ram.u8(LAND) < 2
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        land_tile(c.rom, layer, x, y) as u16
    }
}

/// Of the dots compared, the share that may differ while two pictures still count as the same land: the game builds a
/// picture after every fade, and the tiles that move (water, flames, banners) are caught at another moment each time.
const MOVING: usize = 8;
/// Pixels between two dots compared.
const APART: usize = 23;

fn is_same(a: &Land, b: &Land) -> bool {
    let long = LONG as usize;
    let dots = || (0..long).step_by(APART).flat_map(|y| (0..long).step_by(APART).map(move |x| (x, y)));
    let moved = dots().filter(|&(x, y)| a.pixel(x, y) != b.pixel(x, y)).count();
    moved * MOVING <= dots().count()
}

/// The land's pictures and the cover over what was not seen.
pub struct Art {
    builder: Builder<WholeLand>,
    /// The last picture made that was looked at.
    looked: String,
    castle: Option<Arc<Land>>,
    valley: Option<Arc<Land>>,
    cover: Option<(Seen, bool, Arc<Unseen>)>,
}

impl Art {
    pub fn new(run: u32) -> Art {
        // Some 6,000 cells a frame: about a hundred frames for the whole.
        let builder = Builder::new(WholeLand, Pace { rows: 8, ..Pace::default() }, run);
        Art { builder, looked: String::new(), castle: None, valley: None, cover: None }
    }

    /// After every frame; true when there is another picture to show.
    pub fn after_frame(&mut self, c: &Console) -> bool {
        self.builder.after_frame(c);
        let Some(Picture { key, land }) = self.builder.picture().filter(|p| p.key != self.looked) else { return false };
        self.looked.clone_from(key);
        let had = if key.starts_with(SIDES[0]) { &mut self.castle } else { &mut self.valley };
        if had.as_ref().is_some_and(|had| is_same(had, land)) {
            return false;
        }
        *had = Some(land.clone());
        true
    }

    /// To be called when a saved state was loaded.
    pub fn reset(&mut self) {
        self.builder.reset();
    }

    /// Makes the cover for this sheet, when it is of the land and has another.
    pub fn cover(&mut self, sheet: Option<&SheetView>) {
        let Some((sheet, land)) = sheet.and_then(|s| Some((s, s.land.as_ref()?))) else { return };
        if self.cover.as_ref().is_some_and(|c| Arc::ptr_eq(&c.0 .0, &land.seen.0) && c.1 == sheet.full) {
            return;
        }
        // The setting Full shows the castle whole while the party is in it; it is not counted as walked.
        let castle = |x: i32, y: i32| (0..sheet.w).contains(&(x - sheet.left)) && (0..sheet.h).contains(&(y - sheet.top));
        let seen = land.seen.0.iter().zip(0..).map(|(&seen, i)| seen || (sheet.full && castle(i % LAND_SIDE, i / LAND_SIDE)));
        self.cover = Unseen::new(LAND_SIDE as usize, seen).map(|cover| (land.seen.clone(), sheet.full, Arc::new(cover)));
    }

    /// What the page's map shows first, and its cover; none until the game has given a picture.
    pub fn land(&self) -> Option<(&Arc<Land>, &Arc<Unseen>)> {
        Some((self.valley.as_ref().or(self.castle.as_ref())?, &self.cover.as_ref()?.2))
    }

    /// Lays the other side of the castle's walls over it; plain where there is no picture yet.
    pub fn walls(&self, pen: &mut Pen, at: &At) {
        let part = |[left, top, right, bottom]: [i32; 4]| {
            let (a, b) = (at.to([left as f32, top as f32]), at.to([right as f32, bottom as f32]));
            [a[0], a[1], b[0] - a[0], b[1] - a[1]]
        };
        match (&self.castle, &self.cover) {
            (Some(castle), Some((.., cover))) if self.valley.is_some() => {
                for walls in WALLS {
                    pen.within(part(walls), |pen| pen.land(castle, Some(cover), part([0, 0, LONG, LONG]), UNSEEN));
                }
            }
            (castle, _) => {
                let plain: &[[i32; 4]] = if castle.is_some() { &OUTSIDE } else { &WALLS };
                for [x, y, w, h] in plain.iter().map(|&p| part(p)) {
                    pen.fill(x, y, w, h, UNSEEN);
                }
            }
        }
    }
}

/// The square of the land a place on it lies in.
pub fn square_at(place: [f32; 2]) -> [i32; 2] {
    place.map(|at| at as i32 / SQUARE)
}
