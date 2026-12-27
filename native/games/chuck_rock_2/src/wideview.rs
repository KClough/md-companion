// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen of a stage: more of it on both sides, and above and below on a tall screen, from the stage's own map,
//! with what stands there. At an end of the stage the console's picture stands nearer that end, so that the whole width
//! shows the stage. The title, the cards and the stages whose picture rocks keep the console's picture.

use crate::map::{same_code, signed, word, Far, Ground, CAMERA_X, CAMERA_Y, DARK, FAR_SHIFT};
use crate::sprites::{Sprites, WATCHED};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::{is_dark, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
/// Not zero where the ground rocks: every column then has a height of its own. So it is with the rule TRUNK for the far
/// layer.
const ROCKS: i32 = 0x025e;
const TRUNK: i32 = -2;
const DARK_HEIGHT: i32 = 480;
/// The camera's lowest place, and what is added to how far the far layer goes down with it.
const LOWEST: i32 = 0x0b1c;
const FAR_MORE: i32 = 0x0b38;
/// The status display: the score's digits, the face, the lives and the bottle.
const STATUS_END: usize = 11;
/// Frames for which the picture may differ from the map.
const GRACE: u32 = 4;

#[derive(Default)]
pub struct Stage {
    /// The cartridge holds the code the addresses are of.
    known: bool,
    ground: Ground,
    far: Far,
    sprites: Sprites,
    /// The stage on the screen has a map.
    wide: bool,
    misses: u32,
    /// Play has gone on from the last frame: no other moment was loaded.
    running: bool,
}

impl Stage {
    /// Compares the ground in the console's picture with the map.
    fn matches(&self, m: &Machine, [camera_x, camera_y]: [i32; 2]) -> bool {
        let reg = &m.vdp.reg;
        if reg[12] & 0x81 != 0x81 || reg[16] != 1 || reg[11] & 3 != 3 {
            return false;
        }
        // The chip knows the camera only as far as its plane goes round.
        let near = |value: i32, to: i32, size: i32| to + (value - to + size / 2).rem_euclid(size) - size / 2;
        let table = (i32::from(reg[13]) & 0x3f) << 10;
        let x = near(-m.vdp.vram[..].u16(table), camera_x, 512);
        let y = near(i32::from(m.vdp.vsram[0]), camera_y, 256);
        self.ground.shown(m.vdp, m.ram, m.rom, [x, y])
    }

    fn place_sprites(&self, m: &Machine, round: &mut Round) {
        let vram = &m.vdp.vram[..];
        let table = (i32::from(m.vdp.reg[5]) & 0x7e) << 9;
        let own = |n: usize, x: i32, y: i32| {
            let at = table + n as i32 * 8;
            Sprite { x, y, size: vram.u8(at + 2), attr: vram.u16(at + 4), bank: false }
        };
        round.extras.clear();
        for extra in &self.sprites.now.extra {
            let mut sprite = extra.sprite;
            if let Some((from, count)) = extra.tiles {
                let load = || m.rom.get(from as usize..)?.get(..count as usize * 32).map(<[u8]>::to_vec);
                let Some(first) = round.bank.place(from, load) else { continue };
                sprite.attr = sprite.attr & 0xf800 | ((sprite.attr & 0x7ff) + first) & 0x7ff;
            }
            round.extras.push(sprite);
        }
        round.sprites.fill(Place::Game);
        for n in STATUS_END..80 {
            if let Some((x, y)) = self.sprites.now.place[n] {
                round.sprites[n] = Place::Round(own(n, x, y));
            }
        }
        if !round.asked.displays_at_edges {
            return;
        }
        let Margins { left, right, top, bottom } = round.margins;
        for n in 0..STATUS_END {
            let at = table + n as i32 * 8;
            let (x, y) = ((vram.u16(at + 6) & 511) - 128, (vram.u16(at) & 511) - 128);
            // The score stays in the middle of the top, the face goes to the left corner, the bottle to the right one.
            let high = y < HEIGHT / 2;
            let across = if high { (right - left) >> 1 } else if x < WIDTH / 2 { -left } else { right };
            round.sprites[n] = Place::Moved(own(n, x + across, y + if high { -top } else { bottom }));
        }
    }
}

impl Scene for Stage {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        if !self.known {
            return None;
        }
        let running = std::mem::replace(&mut self.running, true);
        if !running {
            self.sprites.reread(m.rom, m.ram);
        }
        // Every stage comes up from black: the size changes only there. A loaded state may begin in the middle of one.
        if !running || is_dark(m.vdp) {
            let shift = signed(m.ram, FAR_SHIFT);
            let ground = Ground::read(m.ram).filter(|g| g.width > WIDTH && word(m.ram, ROCKS) == 0 && shift != TRUNK);
            self.ground = ground.unwrap_or_default();
            if ground.is_some() {
                let more = if shift >= 0 { (word(m.ram, LOWEST) >> shift) + word(m.ram, FAR_MORE) } else { 0 };
                let pixels = if shift == DARK { DARK_HEIGHT } else { HEIGHT + more };
                self.far = Far::read(m.ram, pixels, shift >= 0);
            }
            let camera = [word(m.ram, CAMERA_X), signed(m.ram, CAMERA_Y)];
            self.wide = ground.is_some() && self.matches(m, camera);
            self.misses = 0;
        }
        if !self.wide || !round.asked.beyond(WIDTH, HEIGHT) {
            return None;
        }
        // The picture about to be drawn: the list made ready, or once more the last one where the game is late.
        let shown = if self.sprites.pending { &self.sprites.next } else { &self.sprites.now };
        let (x, y, far) = (shown.camera_x, shown.camera_y, shown.far_y);
        // The far layer has a place of its own for every line, which is taken from the chip.
        round.layers = [Layer { x, y, scroll_x: -x, scroll_y: y }, Layer { x: 0, y: far, scroll_x: 0, scroll_y: far }];
        let (width, height) = (round.asked.width, round.asked.height);
        let left = widescreen::before(WIDTH, width - WIDTH, self.ground.width.max(x + WIDTH), x);
        let top = widescreen::before(HEIGHT, height - HEIGHT, self.ground.height.max(y + HEIGHT), y);
        Some(Margins { left, right: width - WIDTH - left, top, bottom: height - HEIGHT - top })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        let camera = [self.sprites.now.camera_x, self.sprites.now.camera_y];
        self.misses = if self.matches(m, camera) { 0 } else { self.misses + 1 };
        if self.misses > GRACE {
            return false;
        }
        self.place_sprites(m, round);
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = match layer {
                0 => self.ground.entry(m.ram, m.rom, x, y),
                _ => self.far.entry(&self.ground, m.ram, m.rom, x, y),
            };
        }
    }

    /// Black past the ends of a stage that is smaller than the picture.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if x < 0 || y < 0 || x * 8 >= self.ground.width || y * 8 >= self.ground.height {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Stage { known: same_code(mem.rom()), ..Stage::default() };
        if self.known {
            WATCHED.iter().for_each(|&at| watches.code(at));
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.sprites.reached(cpu, board.mem.rom(), &board.mem.ram[..]);
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.running = false;
        }
    }
}
