// SPDX-License-Identifier: GPL-3.0-only
//! Dune's camera jump: a tap on the map panel, the radar box or the wide margin moves the
//! battlefield's view there at once. It writes the game's memory, and only this way:
//!   - only when the player taps (on the picture or on the map);
//!   - everything the game keeps in step with the camera, as measured on the running game: the
//!     master $E3EC/$E3EE and its copy $E3BE/$E3C0, the four scroll words $E3B6, $E3B8 ((-x) & $3FF)
//!     and $E3BA, $E3BC (y & $3FF), and both planes' name tables (64 by 32 cells from (x >> 3) - 11,
//!     (y >> 3) - 1, each the cell `wideview::cell_row` gives, the same function widescreen's
//!     check holds equal to what the game draws). The target is held to the master's limits
//!     ($E3FC-$E402), one short of the greatest as the game itself stops;
//!   - only on the battlefield in play: the layout of play, the screen lit, both planes on the
//!     console's picture equal to the grid (so not a building's menu, a briefing, a map between
//!     missions or any other screen, which were not tested), the limits sane, and the
//!     processor between two passes of the game's work, so no scroll of the game's is half done:
//!     at a frame's end while it waits in the game's own wait loop ($0FDA-$0FDE), or, where the
//!     game's work runs past every frame's end (later missions) and so never waits, inside the
//!     frame when its main loop reaches the pacer that would call that wait ($4668). Otherwise it
//!     is refused (or, for the last, waits a few frames) and a line says why.
//! The vertical interrupt that begins a frame sends the scroll words to the chip itself; the planes
//! are drawn for the new place only once the scroll the chip shows will be the new one.

use crate::menuinput::Step;
use crate::panels::{CAMERA_X, CAMERA_Y};
use crate::wideview::{cell_row, holds, pictures_known, play_layout, shows_grid, SCREEN_HEIGHT, SCREEN_WIDTH};
use shared::touch::{Change, Moment};
use shared::Bytes;
use widescreen::{is_dark, Machine};

pub const MASTER_X: i32 = 0xe3ec;
pub const MASTER_Y: i32 = 0xe3ee;
pub const HSCROLL: [i32; 2] = [0xe3b6, 0xe3b8];
pub const VSCROLL: [i32; 2] = [0xe3ba, 0xe3bc];
/// The master's limits: least y, greatest y, least x, greatest x.
pub const LIMITS: i32 = 0xe3fc;
/// The game's wait for the next frame: `cmp.w ($FFE006).w,d0; beq.s` at $0FDA-$0FDE (the routine at $0FD4).
pub const WAIT_FIRST: i32 = 0x0fda;
pub const WAIT_LAST: i32 = 0x0fde;
/// The routine's bytes there, checked so another cartridge's code is never taken for the wait.
pub static WAIT_BYTES: &[i32] = &[0x30, 0x38, 0xe0, 0x06, 0xb0, 0x78, 0xe0, 0x06, 0x67, 0xfa];
pub const WAIT_AT: i32 = 0x0fd6;
/// The main loop's pacer (called once a pass, from $12562): it calls the wait at $0FD4 only when
/// the frame counter $E006 equals $E008, so on a busy mission it never
/// waits. Its entry is the same point in the program as the wait, without the waiting.
pub const PACER: i32 = 0x4668;
pub static PACER_BYTES: &[i32] = &[0x30, 0x38, 0xe0, 0x08, 0xb0, 0x78, 0xe0, 0x06, 0x66, 0x04, 0x4e, 0xb8, 0x0f, 0xd4];
/// The frame counter the vertical interrupt moves.
pub const FRAMES: i32 = 0xe006;
/// World pixels of the grid's side (64 squares of 32).
pub const GRID_PIXELS: i32 = 2048;
/// A jump asked for and not yet made gives up after this many frames of no safe moment.
pub const JUMP_PATIENCE: i32 = 30;
pub const OFF_BATTLEFIELD: &str = "Not now: only on the battlefield.";
pub const TOO_BUSY: &str = "Not now: the game is busy. Tap again.";

/// True when this cartridge has the wait loop and the pacer at these addresses.
fn has_wait(rom: &[u8]) -> bool {
    holds(rom, WAIT_AT, WAIT_BYTES) && holds(rom, PACER, PACER_BYTES)
}

#[derive(Clone, Copy)]
pub struct CameraLimits {
    pub min_x: i32,
    pub max_x: i32,
    pub min_y: i32,
    pub max_y: i32,
}

/// The master's limits, or None when they are not a battlefield's (not set, or outside the grid).
pub fn camera_limits(ram: &[u8]) -> Option<CameraLimits> {
    let [min_y, max_y, min_x, max_x] = [0, 2, 4, 6].map(|n| ram.u16(LIMITS + n));
    let sane = min_x <= max_x && min_y <= max_y && max_x <= GRID_PIXELS - SCREEN_WIDTH && max_y <= GRID_PIXELS - SCREEN_HEIGHT;
    (sane && (max_x, max_y) != (0, 0)).then_some(CameraLimits { min_x, max_x, min_y, max_y })
}

/// The camera (the world pixel of the screen's top left) that puts world pixel (x, y) in the
/// middle of the console's picture, held to the limits as the game holds it (one short of the
/// greatest).
fn camera_for(limits: CameraLimits, x: i32, y: i32) -> (i32, i32) {
    let hold = |v: i32, low: i32, high: i32| v.min(low.max(high - 1)).max(low);
    (hold(x - SCREEN_WIDTH / 2, limits.min_x, limits.max_x), hold(y - SCREEN_HEIGHT / 2, limits.min_y, limits.max_y))
}

/// True while the processor is in the game's wait for the next frame.
pub fn waiting_for_frame(now: &Moment) -> bool {
    (WAIT_FIRST..=WAIT_LAST).contains(&(now.cpu.pc as i32)) && has_wait(now.m.rom)
}

/// Why a jump may not be made now, or None when it may.
pub fn jump_refusal(m: &Machine) -> Option<&'static str> {
    if !pictures_known(m.rom) || !has_wait(m.rom) {
        return Some("Not on this cartridge.");
    }
    if is_dark(m.vdp) {
        return Some("Not now: the screen is dark.");
    }
    let battle = play_layout(m) && camera_limits(m.ram).is_some() && shows_grid(m, m.ram.u16(CAMERA_X), m.ram.u16(CAMERA_Y));
    (!battle).then_some(OFF_BATTLEFIELD)
}

/// Both planes' name tables for camera (x, y), each cell the game's own.
pub fn draw_planes(m: &Machine, x: i32, y: i32, changes: &mut Vec<Change>) {
    let (x0, y0) = ((x >> 3) - 11, (y >> 3) - 1);
    for plane in 0..2 {
        for y in y0..y0 + 32 {
            let mut row = [0; 64];
            cell_row(m.rom, m.ram, plane, x0, y, &mut row);
            changes.extend((x0..).zip(row).map(|(x, word)| Change::Cell { plane, x, y, word }));
        }
    }
}

/// Moves the camera at once so world pixel (x, y) is in the middle of the picture, with every
/// change listed at the top of this file. `frames` is None between two frames, while the game waits for the next. At the
/// pacer, inside a frame, it is what the frame counter was before that frame: the words change now, and the planes
/// too if this frame's vertical interrupt has not yet sent the scroll; else not until the frame has ended, so that
/// the rest of it shows the old place whole. True when the planes are still to draw.
pub fn jump(m: &Machine, x: i32, y: i32, frames: Option<i32>, changes: &mut Vec<Change>) -> bool {
    let Some(limits) = camera_limits(m.ram) else { return false };
    let (x, y) = camera_for(limits, x, y);
    let (h, v) = (-x & 0x3ff, y & 0x3ff);
    let camera = [(MASTER_X, x), (MASTER_Y, y), (CAMERA_X, x), (CAMERA_Y, y)];
    let scroll = [(HSCROLL[0], h), (HSCROLL[1], h), (VSCROLL[0], v), (VSCROLL[1], v)];
    changes.extend(camera.into_iter().chain(scroll).map(|(at, word)| Change::Work { at, word }));
    let later = frames.is_some_and(|before| m.ram.u16(FRAMES) != before);
    if !later {
        draw_planes(m, x, y, changes);
    }
    later
}

#[derive(Default)]
struct Jump {
    x: i32,
    y: i32,
    waited: i32,
    /// Set when it is to be made at the pacer: the frame counter before this frame.
    at_pass: Option<i32>,
    /// It was made inside the last frame, and the planes are still to draw.
    planes: bool,
}

/// The jump the player asked for, waiting for a safe moment.
#[derive(Default)]
pub struct CameraJumper(Option<Jump>);

impl CameraJumper {
    /// To world pixel (x, y). A newer one replaces one not yet made.
    pub fn ask(&mut self, x: i32, y: i32) {
        self.0 = Some(Jump { x, y, ..Jump::default() });
    }

    pub fn waiting(&self) -> bool {
        self.0.is_some()
    }

    pub fn cancel(&mut self) {
        self.0 = None;
    }

    /// Between two frames: makes the jump asked for when it may, says why not when it may not.
    pub fn frame(&mut self, now: &Moment, changes: &mut Vec<Change>) -> Step {
        let Some(mut p) = self.0.take() else { return Ok(0) };
        if p.planes {
            draw_planes(&now.m, now.m.ram.u16(CAMERA_X), now.m.ram.u16(CAMERA_Y), changes);
            return Ok(0);
        }
        if let Some(why) = jump_refusal(&now.m) {
            return Err(why.into());
        }
        if waiting_for_frame(now) {
            jump(&now.m, p.x, p.y, None, changes);
            return Ok(0);
        }
        p.waited += 1;
        if p.waited > JUMP_PATIENCE {
            return Err(TOO_BUSY.into());
        }
        p.at_pass = Some(now.m.ram.u16(FRAMES));
        self.0 = Some(p);
        Ok(0)
    }

    /// The game's main loop is at its pacer, inside a frame.
    pub fn at_pass(&mut self, now: &Moment, changes: &mut Vec<Change>) {
        let Some(p) = &mut self.0 else { return };
        let Some(frames) = p.at_pass.take().filter(|_| jump_refusal(&now.m).is_none()) else { return };
        p.planes = jump(&now.m, p.x, p.y, Some(frames), changes);
        if !p.planes {
            self.0 = None;
        }
    }
}
