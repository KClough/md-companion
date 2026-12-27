// SPDX-License-Identifier: GPL-3.0-only
//! The widescreen of a stage: more of it on both sides, and above and below on a tall screen, from the stage's own map,
//! with what stands there. At an end of the stage the console's picture stands nearer that end, so that the whole width
//! shows the stage. The title, the story and the cards keep the console's picture.

use crate::map::{ground, ground_shown, same_code, word, Layers, CAMERA_X, CAMERA_Y, STAGE_HEIGHT};
use crate::sprites::{Sprites, LISTED, SENT};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::{is_dark, Layer, Machine, Margins, Place, Round, Scene, Sprite, BLACK};

const WIDTH: i32 = 320;
const HEIGHT: i32 = 224;
/// The status display: the score's digits, the heart, and the lives with their number.
const SCORE_END: usize = 8;
const STATUS_END: usize = 11;
/// Frames for which the picture may differ from the map.
const GRACE: u32 = 4;

#[derive(Default)]
pub struct Stage {
    /// The cartridge holds the code the addresses are of.
    known: bool,
    layers: Layers,
    sprites: Sprites,
    /// The stage on the screen has a map.
    wide: bool,
    misses: u32,
    /// Play has gone on from the last frame: no other moment was loaded.
    running: bool,
}

impl Stage {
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
            // The score stays in the middle of the top, the heart goes to the left corner, the lives to the right one.
            let across = if n < SCORE_END { (right - left) >> 1 } else if x < WIDTH / 2 { -left } else { right };
            round.sprites[n] = Place::Moved(own(n, x + across, y + if y < HEIGHT / 2 { -top } else { bottom }));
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
            self.layers = Layers::measure(m.ram, m.rom);
            let camera = [word(m.ram, CAMERA_X), word(m.ram, CAMERA_Y)];
            self.wide = self.layers.length > 0 && ground_shown(m.vdp, m.ram, m.rom, camera);
            self.misses = 0;
        }
        if !self.wide || !round.asked.beyond(WIDTH, HEIGHT) {
            return None;
        }
        // The picture about to be drawn: the list made ready, or once more the last one where the game is late.
        let shown = if self.sprites.pending { &self.sprites.next } else { &self.sprites.now };
        let (x, y, far) = (shown.camera_x, shown.camera_y, shown.far_x);
        round.layers = [Layer { x, y, scroll_x: -x, scroll_y: y }, Layer { x: far, y: 0, scroll_x: -far, scroll_y: 0 }];
        let (width, height) = (round.asked.width, round.asked.height);
        let left = widescreen::before(WIDTH, width - WIDTH, self.layers.length.max(x + WIDTH), x);
        let top = widescreen::before(HEIGHT, height - HEIGHT, STAGE_HEIGHT, y);
        Some(Margins { left, right: width - WIDTH - left, top, bottom: height - HEIGHT - top })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        let camera = [self.sprites.now.camera_x, self.sprites.now.camera_y];
        self.misses = if ground_shown(m.vdp, m.ram, m.rom, camera) { 0 } else { self.misses + 1 };
        if self.misses > GRACE {
            return false;
        }
        self.place_sprites(m, round);
        true
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = if layer == 0 { ground(m.ram, m.rom, x, y) } else { self.layers.far(m.ram, m.rom, x, y) };
        }
    }

    /// Black round a guardian's place, which is as large as the console's picture. After a stage's end the game itself
    /// shows a wall.
    fn cover(&mut self, _m: &Machine, _round: &Round, x: i32, y: i32, row: &mut [u8]) {
        for (x, cell) in (x..).zip(row) {
            if x < 0 || y < 0 || y * 8 >= STAGE_HEIGHT || (self.layers.length <= WIDTH && x * 8 >= self.layers.length) {
                *cell = BLACK;
            }
        }
    }

    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Stage { known: same_code(mem.rom()), ..Stage::default() };
        if self.known {
            watches.code(LISTED);
            watches.code(SENT);
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.sprites.reached(cpu.pc, board.mem.rom(), &board.mem.ram[..]);
    }

    fn keep(&mut self, s: &mut Stream) {
        if s.reading() {
            self.running = false;
        }
    }
}
