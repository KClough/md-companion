// SPDX-License-Identifier: GPL-3.0-only
//! A bigger picture of the race on all four sides: both layers from the game's own map of the track in work RAM, and the
//! cars, shots and shadows the game puts away because they lie outside the console's picture. It keeps the art of all
//! four cars in video memory wherever they are, so only their places are worked out here, as its own drawing does
//! ($6462, $61F6). The split screen of two players, the garage, the shops and the story keep the console's picture.

use crate::memory::{known_layout, screen, PLAYERS, RACE_SCREENS};
use crate::track::{tile_at, TILES_ACROSS, TILES_DOWN};
use mdengine::game::Watches;
use mdengine::genesis::Mem;
use mdengine::renderer::sprite_table;
use mdengine::state::Stream;
use shared::Bytes;
use widescreen::*;

const WIDTH: i32 = 320;
const LINES: i32 = 224;
/// The camera of the next picture.
const CAMERA_X: i32 = 0xba94;
const CAMERA_Y: i32 = 0xba9c;
/// Everything is placed from the first car, which stands here on the screen.
const FROM_X: i32 = 0xcdde;
const FROM_Y: i32 = 0xcde2;
/// The last step of a turn of the race's loop: the next picture's places stand, and wait for the screen.
const TURN_DONE: i32 = 0x1e;
/// The planes show the track when no more of the cells on screen differ from it.
const MISMATCH_LIMIT: i32 = 24;

const CARS: i32 = 4;
const CAR_X: i32 = 0xc224;
const CAR_Y: i32 = 0xc23c;
const CAR_HEIGHT: i32 = 0xcd46;
const GROUND: i32 = 0xcd4c;
const SWAY: i32 = 0xce34;
const ARMOUR: i32 = 0xd19e;
const FLYING: i32 = 0xcf52;
const FALLING: i32 = 0xcf5a;
const WRECK: i32 = 0xcf94;
const LOST: i32 = 0xcf56;
/// Each car's place among the four, in fours of sprites.
const CAR_SLOT: i32 = 0xce24;
const FLIPPED: i32 = 0xce20;
const CAR_SPRITES: i32 = 47;
const SHADOW_SPRITES: i32 = 63;

const THINGS: i32 = 24;
const THING_ALIVE: i32 = 0xe5aa;
const THING_X: i32 = 0xe63a;
const THING_Y: i32 = 0xe69a;
const THING_HEIGHT: i32 = 0xe6fa;
const THING_SPRITES: i32 = 23;

/// The displays: the small map with the charges beside it, and the laps with the armour.
const TOP_LEFT: core::ops::RangeInclusive<usize> = 4..=17;
const BOTTOM_RIGHT: core::ops::RangeInclusive<usize> = 18..=22;

/// Where everything outside the console's picture stands in one picture of the game.
struct Places {
    camera: [i32; 2],
    /// By sprite number: x and y, for those the game puts away.
    away: [Option<[i32; 2]>; 80],
}

/// How far a place is from the first car's, in whole units: the game takes the fractions along before it drops them.
fn apart(ram: &[u8], at: i32, own: i32) -> i32 {
    (ram.u32(at) as i32).wrapping_sub(ram.u32(own) as i32) >> 16
}
fn outside(x: i32, y: i32, up: i32) -> bool {
    !(-64..WIDTH).contains(&x) || y < up || y >= LINES
}

fn places_of(ram: &[u8]) -> Places {
    let mut away = [None; 80];
    let mut put = |at: i32, place: [i32; 2]| {
        if let Some(slot) = away.get_mut(at as usize) {
            *slot = Some(place);
        }
    };
    let (from_x, from_y) = (ram.s16(FROM_X), ram.s16(FROM_Y));
    for p in 0..CARS {
        // One that is gone or falling is left as it was.
        if ram.u8(FALLING + p) != 0 || (ram.u8(ARMOUR + p) == 0 && ram.u8(WRECK + p) == 0) {
            continue;
        }
        let height = i32::from(ram.u8(CAR_HEIGHT + p) as u8 as i8);
        let x = apart(ram, CAR_X + p * 4, CAR_X) * 2 + from_x;
        let y = apart(ram, CAR_Y + p * 4, CAR_Y) - height + from_y;
        if !outside(x, y, -47) {
            continue;
        }
        let at = CAR_SPRITES + ram.u8(CAR_SLOT + p);
        let (near, far) = if ram.u8(FLIPPED + p) != 0 { (24, 0) } else { (0, 24) };
        let left = x + ram.u8(SWAY + p);
        put(at, [left + near, y]);
        put(at + 1, [left + far, y]);
        put(at + 2, [left + near, y + 24]);
        put(at + 3, [left + far, y + 24]);
        if ram.u8(FLYING + p) != 0 && ram.u8(LOST + p) == 0 {
            put(SHADOW_SPRITES + p, [x + 8, y + ram.u8(CAR_HEIGHT + p) + 30 - ram.u8(GROUND + p)]);
        }
    }
    for i in 0..THINGS {
        if ram.u16(THING_ALIVE + i * 2) == 0 {
            continue;
        }
        let x = apart(ram, THING_X + i * 4, CAR_X) * 2 + from_x;
        let y = apart(ram, THING_Y + i * 4, CAR_Y) - ram.s16(THING_HEIGHT + i * 2) + from_y;
        if outside(x, y, -15) {
            put(THING_SPRITES + i, [x, y]);
        }
    }
    Places { camera: [ram.u16(CAMERA_X), ram.u16(CAMERA_Y)], away }
}

#[derive(Default)]
pub struct Race {
    is_known: bool,
    change: Change,
    /// Where both layers stand.
    origin: [i32; 2],
    /// The places of the picture on the screen, and those of the one being made.
    shown: Option<Places>,
    coming: Option<Places>,
    /// The next frame does not follow the one before: a state was loaded.
    jumped: bool,
}

impl Race {
    /// Both layers stand where the chip scrolls them: the game writes the camera there whole.
    fn place(&mut self, m: &Machine) -> bool {
        let table = (i32::from(m.vdp.reg[13]) & 0x3f) << 10;
        let across = m.vdp.vram.s16(table);
        if m.vdp.vram.s16(table + 2) != across || m.vdp.vsram[0] != m.vdp.vsram[1] {
            return false;
        }
        self.origin = [-across, i32::from(m.vdp.vsram[0])];
        true
    }

    /// The planes hold the track where the camera is.
    fn matches(&mut self, m: &Machine) -> bool {
        let reg = &m.vdp.reg;
        if reg[12] & 0x81 != 0x81 || reg[11] & 7 != 0 || !self.place(m) {
            return false;
        }
        // Past the ends of the track the game's bare ground can differ from `tile_at`'s.
        let [x, y] = self.origin;
        let past = 0.max(-x).max(x + WIDTH - TILES_ACROSS * 8) * LINES + 0.max(-y).max(y + LINES - TILES_DOWN * 8) * WIDTH;
        let limit = MISMATCH_LIMIT + (past >> 6);
        let first = (x + 7) >> 3;
        let mut plane = [0; 40];
        let plane = &mut plane[..((x + WIDTH) >> 3) as usize - first as usize];
        let mut wrong = 0;
        for y in (y + 7) >> 3..(y + LINES) >> 3 {
            plane_row(m.vdp, 0, first, y, plane);
            wrong += plane.iter().zip(first..).filter(|&(&cell, x)| cell != tile_at(m.rom, m.ram, 0, x, y)).count() as i32;
            if wrong > limit {
                return false;
            }
        }
        true
    }
}

impl Scene for Race {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let jumped = std::mem::take(&mut self.jumped);
        let at = screen(m.ram);
        // Between two races the loop's last word can be 2 or 0 while the picture still stands.
        let racing = m.ram.u8(PLAYERS) != 2 && (RACE_SCREENS.contains(&at) || at == 2);
        let wide = self.is_known && racing && self.matches(m);
        let shown = self.change.step(wide, is_dark(m.vdp), jumped) && round.asked.beyond(WIDTH, LINES);
        if jumped {
            self.shown = None;
        }
        if at == TURN_DONE || jumped {
            self.coming = Some(places_of(m.ram));
        }
        shown.then(|| round.asked.centred(WIDTH, LINES))
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        if !self.place(m) {
            return false;
        }
        if self.coming.as_ref().is_some_and(|c| c.camera == self.origin) {
            self.shown = self.coming.take();
        }
        let list = sprite_table(m.vdp, true);
        let sprite = |i: usize, x: i32, y: i32| {
            let at = list + i as i32 * 8;
            let size = i32::from(m.vdp.vram[(at + 2) as usize & 0xffff]);
            Sprite { x, y, size, attr: m.vdp.vram.u16(at + 4), bank: false }
        };
        round.sprites = [Place::Game; 80];
        for (i, place) in self.shown.iter().flat_map(|p| p.away.iter().enumerate()) {
            if let Some([x, y]) = *place {
                round.sprites[i] = Place::Round(sprite(i, x, y));
            }
        }
        if round.asked.displays_at_edges {
            let Margins { left, right, top, bottom } = round.margins;
            for (sprites, dx, dy) in [(TOP_LEFT, -left, -top), (BOTTOM_RIGHT, right, bottom)] {
                for i in sprites {
                    let at = list + i as i32 * 8;
                    let (x, y) = (m.vdp.vram.u16(at + 6) & 0x1ff, m.vdp.vram.u16(at) & 0x3ff);
                    if x > 1 && y > 1 {
                        round.sprites[i] = Place::Moved(sprite(i, x - 128 + dx, y - 128 + dy));
                    }
                }
            }
        }
        let [x, y] = self.origin;
        round.layers = [0, 1].map(|layer| Layer { x, y, scroll_x: h_scroll(m.vdp, layer, 0), scroll_y: v_scroll(m.vdp, layer) });
        true
    }

    /// Past the ends of the track lies bare ground, as in the game's own picture there.
    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        for (x, cell) in (x..).zip(row) {
            *cell = tile_at(m.rom, m.ram, layer, x, y);
        }
    }

    fn power_on(&mut self, mem: &Mem, _watches: &mut Watches) {
        self.is_known = known_layout(mem.rom());
    }

    fn keep(&mut self, s: &mut Stream) {
        self.jumped |= s.reading();
    }
}
