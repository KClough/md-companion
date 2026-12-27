// SPDX-License-Identifier: GPL-3.0-only
//! The wider picture of a level: the ground from the game's own sheet of blocks, the far view from its plane, which holds
//! all of it, and the things that stand beside the console's picture. Black past the sheet and where the level's other part
//! begins, whose tiles are not loaded. The title, the stories and the shop keep the console's picture.

use crate::map::{entry, part_at, ACROSS, DOWN};
use crate::memory::{known_layout, under_way, CAMERA_X, CAMERA_Y, LEVEL, PART};
use crate::sprites::Sprites;
use mdengine::genesis::Mem;
use mdengine::game::Watches;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::{Change, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
const NEAR: i32 = 0xc000;
const FAR: i32 = 0xe000;
/// The game shows 192 lines and black under them.
const SHOWN: i32 = 192;
/// The lines where the pieces of the figures begin.
const FIGURES: std::ops::RangeInclusive<i32> = 16..=40;
/// A life lost and the level put up again take fewer frames than this; the picture keeps its size meanwhile.
const HELD: i32 = 120;
/// Of the cells in the picture so many may differ from the sheet: the last column can be a frame old.
const DIFFERENT: i32 = 40;

fn signed(v: i32, size: i32) -> i32 {
    ((v + size / 2) & (size - 1)) - size / 2
}

fn scroll(m: &Machine, layer: i32, line: i32) -> i32 {
    let by_line = if m.vdp.reg[11] & 3 != 0 { line * 4 } else { 0 };
    m.vdp.vram[..].u16((i32::from(m.vdp.reg[13] & 0x3f) << 10) + by_line + layer * 2)
}

fn ground(m: &Machine, x: i32, y: i32) -> i32 {
    if x < 0 || y < 0 || x >= ACROSS * 2 || y >= DOWN * 2 { 0 } else { entry(m.ram, x, y) }
}

/// The near plane shows the sheet from this place.
fn shows(m: &Machine, (x, y): (i32, i32)) -> bool {
    let across = -scroll(m, 0, 0);
    let down = i32::from(m.vdp.vsram[0]);
    let mut bad = 0;
    for line in (4..SHOWN).step_by(16) {
        for column in (4..WIDTH).step_by(16) {
            let shown = m.vdp.vram[..].u16(NEAR + (((down + line) >> 3) & 31) * 128 + (((across + column) >> 3) & 63) * 2);
            if (shown & 0x7ff) != (ground(m, (x + column) >> 3, (y + line) >> 3) & 0x7ff) {
                bad += 1;
                if bad > DIFFERENT {
                    return false;
                }
            }
        }
    }
    true
}

#[derive(Default)]
pub struct Stage {
    known: bool,
    sprites: Sprites,
    size: Change,
    /// The last frame was the one before this; not so after switching on or loading.
    steady: bool,
    /// Frames since the picture was last found on the sheet.
    held: i32,
    /// Where the picture stands on the sheet, and the scroll the chip had there.
    origin: (i32, i32),
    scroll: (i32, i32),
}

impl Stage {
    /// Where the picture stands on the sheet. The plane is begun anew with each part, so only its cells can tell. When a
    /// life is lost the camera is put back at once, and the picture stays where it was until it is dark.
    fn matches(&mut self, m: &Machine) -> bool {
        if !under_way(m.ram) {
            return false;
        }
        let across = -scroll(m, 0, 0);
        let down = i32::from(m.vdp.vsram[0]);
        let places = [
            (m.ram.u16(CAMERA_X), m.ram.u16(CAMERA_Y)),
            (self.origin.0 + signed(across + self.scroll.0, 512), self.origin.1 + signed(down - self.scroll.1, 256)),
        ];
        let Some(at) = places.into_iter().find(|&at| shows(m, at)) else { return false };
        self.origin = at;
        self.scroll = (-across, down);
        true
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if !round.asked.beyond(WIDTH, HEIGHT) || !self.known {
            return None;
        }
        let dark = m.vdp.cram.iter().all(|c| c & 0x0eee == 0);
        self.held = if self.matches(m) { 0 } else { self.held.saturating_add(1) };
        let wide = self.held == 0 || (self.held < HELD && self.size.on && under_way(m.ram));
        // A loaded state may begin in the middle of a level.
        let jumped = !std::mem::replace(&mut self.steady, true);
        let margins = self.size.step(wide, dark, jumped).then(|| round.asked.centred(WIDTH, HEIGHT));
        (self.sprites.left, self.sprites.right) = margins.map_or((0, 0), |m| (m.left, m.right));
        if margins.is_some() {
            self.sprites.step(m, round);
        }
        margins
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        let shown = self.matches(m);
        round.sprites.fill(Place::Game);
        if !shown {
            return false;
        }
        // The figures at the top left and at the top right go to the corners. The score and the sword's meter stay.
        if round.asked.displays_at_edges {
            let table = i32::from(m.vdp.reg[5] & 0x7e) << 9;
            let vram = &m.vdp.vram[..];
            for n in 0..80 {
                let at = table + n * 8;
                let x = (vram.u16(at + 6) & 511) - 128;
                let y = (vram.u16(at) & 1023) - 128;
                // Nothing else at the top stands in front of the ground.
                if vram.u8(at + 4) & 0x80 == 0 || !FIGURES.contains(&y) || (x > 100 && x < 220) {
                    continue;
                }
                let x = if x < 160 { x - round.margins.left } else { x + self.sprites.right };
                let sprite = Sprite { x, y, size: vram.u8(at + 2), attr: vram.u16(at + 4), bank: false };
                round.sprites[n as usize] = Place::Moved(sprite);
            }
        }
        let far = scroll(m, 1, 0);
        let down = i32::from(m.vdp.vsram[1]);
        let (sx, sy) = self.scroll;
        round.layers[0] = Layer { x: self.origin.0, y: self.origin.1, scroll_x: sx & 0x3ff, scroll_y: sy & 0x3ff };
        round.layers[1] = Layer { x: -far & 511, y: down & 255, scroll_x: far & 0x3ff, scroll_y: down & 0x3ff };
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = if layer == 0 { ground(m, x, y) } else { m.vdp.vram[..].u16(FAR + (y & 31) * 128 + (x & 63) * 2) };
        }
    }

    fn cover(&mut self, m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        let level = m.ram.u16(LEVEL);
        let part = m.ram.u8(PART) & 1;
        for (x, cell) in (x..).zip(row) {
            if x < 0 || y < 0 || x >= ACROSS * 2 || y >= DOWN * 2 || part_at(level, x >> 1, y >> 1) != part {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, _watches: &mut Watches) {
        self.known = known_layout(mem.rom());
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.steady = false;
        }
    }
}
