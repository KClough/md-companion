// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen picture of a stage: more of it on every side, from the ground the game keeps whole in work RAM, with
//! the creatures, the things to pick up and Van Helsing where they are. The background is what its plane holds, going
//! round as the chip shows it. At an end of the stage the console's picture stands nearer that end. The title, the book
//! and the story keep the console's picture.

use crate::sprites::Beside;
use crate::stage::{camera, ground, in_play, part, same_code, stage_number, COLUMNS, ROWS};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{before, Change, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

pub const SCREEN_WIDTH: i32 = 320;
pub const SCREEN_HEIGHT: i32 = 224;
/// Where the game keeps the plane with the ground, the background, the scrolls and the sprites in video memory.
pub const NEAR: i32 = 0xc000;
pub const FAR: i32 = 0xe000;
pub const SCROLL: i32 = 0xf800;
pub const SPRITES: i32 = 0xf000;
/// Cells of the picture that may differ from the ground: the game draws the ends of the plane a little late.
pub const DIFFERENT: i32 = 80;

/// The plane that shows the ground: 0 is A. Some stages have it behind the other one.
fn ground_plane(vdp: &Vdp) -> usize {
    usize::from(i32::from(vdp.reg[2] & 0x38) << 10 != NEAR)
}

/// The console's picture is the stage's ground.
pub fn shows_stage(rom: &[u8], ram: &[u8], vdp: &Vdp) -> bool {
    let reg = &vdp.reg;
    let planes = if ground_plane(vdp) == 0 { reg[2] == 0x30 && reg[4] == 7 } else { reg[2] == 0x38 && reg[4] == 6 };
    if !planes || stage_number(ram) < 0 || reg[12] & 0x81 != 0x81 || i32::from(reg[13]) != SCROLL >> 10 || reg[16] != 1 {
        return false;
    }
    let [x0, y0] = camera(ram).map(|at| at >> 3);
    let (mut different, mut drawn) = (0, 0);
    for y in y0..y0 + 28 {
        for x in x0..x0 + 40 {
            let entry = ground(rom, ram, x, y);
            if entry & 0x7ff != 0 {
                drawn += 1;
            }
            if entry != vdp.vram[..].u16(NEAR + (y & 31) * 128 + (x & 63) * 2) {
                different += 1;
                if different > DIFFERENT {
                    return false;
                }
            }
        }
    }
    drawn > 0
}

/// Tiles of the status display.
fn is_display(tile: i32) -> bool {
    matches!(tile, 0x598 | 0x59c | 0x7f0 | 0x7a0..=0x7ae)
}

#[derive(Default)]
pub struct View {
    beside: Beside,
    size: Change,
    /// The last frame was the one before this; not so after switching on or loading.
    steady: bool,
    /// A cartridge with the code this was read from.
    known: bool,
}

/// The status display goes to the corners, the hand that points the way to the middle of the upper edge.
fn place_display(m: &Machine, round: &mut Round) {
    round.sprites.fill(Place::Game);
    if !round.asked.displays_at_edges {
        return;
    }
    let Margins { left, right, top, bottom } = round.margins;
    let vram = &m.vdp.vram[..];
    for n in 0..80 {
        let at = SPRITES + n * 8;
        let attr = vram.u16(at + 4);
        if !is_display(attr & 0x7ff) {
            continue;
        }
        let x = (vram.u16(at + 6) & 511) - 128;
        let y = (vram.u16(at) & 511) - 128;
        let over = if (136..168).contains(&x) {
            ((left + right) >> 1) - left
        } else if x < 160 {
            -left
        } else {
            right
        };
        let sprite = Sprite { x: x + over, y: y + if y < 112 { -top } else { bottom }, size: vram.u8(at + 2), attr, bank: false };
        round.sprites[n as usize] = Place::Moved(sprite);
    }
}

impl Scene for View {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if !round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) {
            return None;
        }
        // A loaded state may begin in the middle of a stage.
        let jumped = !std::mem::replace(&mut self.steady, true);
        let dark = m.vdp.reg[1] & 0x40 == 0 || m.vdp.cram.iter().all(|c| c & 0x0eee == 0);
        // The book's page opens into the first picture of a stage; the sides follow when the stage is all there.
        let opens = !self.size.on && in_play(m.ram);
        let stage = self.known && shows_stage(m.rom, m.ram, m.vdp) && (opens || self.size.on);
        if jumped && stage {
            self.beside.read(m.rom, m.ram);
        }
        if !self.size.step(stage, dark, jumped || opens) {
            return None;
        }
        let spare = round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT);
        // Past the part of the stage that is played in lies filling: the picture leans away from it.
        let [x, y, width, height] = part(stage_number(m.ram).max(0));
        let [camera_x, camera_y] = camera(m.ram);
        let (across, down) = (spare.left + spare.right, spare.top + spare.bottom);
        let left = before(SCREEN_WIDTH, across, width, camera_x - x);
        let top = before(SCREEN_HEIGHT, down, height, camera_y - y);
        Some(Margins { left, right: across - left, top, bottom: down - top })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.parked = None;
        round.panel = None;
        round.sprites.fill(Place::Game);
        self.beside.show(&mut round.extras, &mut round.bank);
        if !shows_stage(m.rom, m.ram, m.vdp) {
            return false;
        }
        round.primary = ground_plane(m.vdp);
        for (plane, layer) in round.layers.iter_mut().enumerate() {
            let across = m.vdp.vram[..].u16(SCROLL + plane as i32 * 2);
            let down = i32::from(m.vdp.vsram[plane]);
            let ground = plane == round.primary;
            let x = -across & if ground { 0xffff } else { 511 };
            let y = if ground { down } else { down & 255 };
            *layer = Layer { x, y, scroll_x: across & 0x3ff, scroll_y: down & 0x3ff };
        }
        place_display(m, round);
        true
    }

    fn cells(&mut self, m: &Machine, round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        // A still background is as high as the console's picture; its first and last rows go on past it.
        let still = round.layers[layer].y == 0;
        for (x, cell) in (x..).zip(row) {
            *cell = if layer == round.primary {
                ground(m.rom, m.ram, x, y)
            } else {
                let line = if still { y.clamp(0, 27) } else { y & 31 };
                m.vdp.vram[..].u16(FAR + line * 128 + (x & 63) * 2)
            };
        }
    }

    /// Black past the stage's ends.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if x < 0 || y < 0 || x >= COLUMNS || y >= ROWS {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.known = same_code(mem.rom());
        Beside::watch(mem.rom(), watches);
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.beside.reached(cpu, board);
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.steady = false;
        }
    }
}
