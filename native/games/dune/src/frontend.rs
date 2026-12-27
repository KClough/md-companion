// SPDX-License-Identifier: GPL-3.0-only
//! Dune's screens before the battlefield, by touch: the title's list, the choice of house, the
//! mentat's talk and his two-button questions (YES / NO, PROCEED / ADVICE). A tap becomes the pad
//! presses a player would make: the direction buttons until the game's own highlight is on the
//! thing tapped, then A.
//!
//! Each screen is known by the sprites the VDP shows (its sprite table, followed by the links from
//! sprite 0), measured on the US cartridge from power-on:
//!   - the title: one sprite, the arrow (tile $4BE), at x 120 and y 160, 168 or 176 for START GAME,
//!     OPTIONS and TUTORIAL. Its list wraps; it reads the pad every second frame.
//!   - the houses: sprites 0-2 the frame on a house's name (tiles $7BC, $7C0, $7BC) at y 136 and
//!     x 32, 120 or 208; each house's picture and name fill x 32 + 88 n to 116 + 88 n, y 60 to 152.
//!   - a question: sprites 0-2 the highlight (tiles $589, $591, $599), 3-5 the upper button ($59D),
//!     6-8 the lower ($5B1), each button 80 by 16 pixels; the highlight sits on one of them.
//!   - the mentat talking: the same nine sprites, the buttons off the picture (x below 0).
//!   - the options (Start in play, or OPTIONS on the title): the arrow (tile $7BC) at x 12 and y 36,
//!     52, 68, 84, 100 (MUSIC, SOUNDS, RADAR, MUSIC TEST, SOUND TEST), 132 (ENTER PASSWORD), and in
//!     play 148, 164 (RESTART MISSION, PICK ANOTHER HOUSE); its row is also $DBFD. A on a setting
//!     changes it, as Right does.
//!   - ARE YOU SURE? (after RESTART MISSION or PICK ANOTHER HOUSE): the frame, two sprites of tile
//!     $7BC at y 131, x 112 and 128 on YES or 180 and 196 on NO (also $DBF1); YES at x 104-159, NO at
//!     168-223, y 124-145.

use crate::build::{A, DOWN, LEFT, RIGHT, UP};
use crate::menuinput::Step;
use mdengine::renderer::sprite_table;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::Machine;

/// The options' rows: the arrow's y for each.
pub static OPTION_ROWS: &[i32] = &[36, 52, 68, 84, 100, 132, 148, 164];
/// Frames a press is held (the title reads the pad every second frame), then let go before the next look.
pub const FRONT_PRESS: i32 = 4;
pub const FRONT_GAP: i32 = 30;
/// Presses for one tap at most (a list that wraps short of the row tapped).
pub const FRONT_PRESSES: i32 = 10;
/// Frames without the highlight moving before a choice is given up.
pub const FRONT_STUCK: i32 = 120;

#[derive(Clone, Copy, Default, PartialEq)]
struct Shown {
    x: i32,
    y: i32,
    /// The tile number (the attribute word's low 11 bits).
    tile: i32,
}

/// The first sprites the chip shows, in link order from sprite 0, in screen pixels.
fn chip_sprites(vdp: &Vdp) -> Vec<Shown> {
    let vram = &vdp.vram[..];
    let base = sprite_table(vdp, vdp.h40());
    let mut out = Vec::new();
    let mut n = 0;
    while out.len() < 24 {
        let at = base + n * 8;
        out.push(Shown { x: (vram.u16(at + 6) & 0x1ff) - 128, y: (vram.u16(at) & 0x3ff) - 128, tile: vram.u16(at + 4) & 0x7ff });
        n = vram.u8(at + 3) & 0x7f;
        if n == 0 {
            break;
        }
    }
    out
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Title,
    House,
    Question,
    Talk,
    Options,
    Sure,
}

struct FrontScreen {
    kind: Kind,
    /// The highlighted entry (0 for the talk).
    at: i32,
    /// The two buttons of a question.
    buttons: [Shown; 2],
}

/// Which of these screens is shown now, if any.
fn front_screen(m: &Machine) -> Option<FrontScreen> {
    let s = chip_sprites(m.vdp);
    let screen = |kind, at| Some(FrontScreen { kind, at, buttons: [Shown::default(); 2] });
    let tile = |n: usize| s.get(n).map_or(-1, |s| s.tile);
    let t = s[0];
    if s.len() == 1 && t.tile == 0x4be && t.x == 120 && [160, 168, 176].contains(&t.y) {
        return screen(Kind::Title, (t.y - 160) / 8);
    }
    if [tile(0), tile(1), tile(2)] == [0x7bc, 0x7c0, 0x7bc] && t.y == 136 && [32, 120, 208].contains(&t.x) {
        return screen(Kind::House, (t.x - 32) / 88);
    }
    let row = |s: &Shown| OPTION_ROWS.iter().position(|&y| s.tile == 0x7bc && s.x == 12 && s.y == y);
    if let Some(row) = s.iter().find_map(row) {
        return screen(Kind::Options, row as i32);
    }
    if let Some(n) = s.iter().position(|s| s.tile == 0x7bc && s.y == 131 && [112, 180].contains(&s.x)) {
        if tile(n + 1) == 0x7bc && s[n + 1].x == s[n].x + 16 {
            return screen(Kind::Sure, (s[n].x == 180) as i32);
        }
    }
    if s.len() >= 9 && [tile(0), tile(1), tile(3), tile(6)] == [0x589, 0x591, 0x59d, 0x5b1] {
        let buttons = [s[3], s[6]];
        return if buttons[0].x < 0 {
            screen(Kind::Talk, 0)
        } else {
            Some(FrontScreen { kind: Kind::Question, at: (t.y != buttons[0].y) as i32, buttons })
        };
    }
    None
}

/// True on the title with its list. False on the screens before it and on the choice of house, too.
pub fn at_title(m: &Machine) -> bool {
    front_screen(m).is_some_and(|screen| screen.kind == Kind::Title)
}

impl FrontScreen {
    /// The entry at pixel (x, y) of the console's picture (any place is entry 0 in the talk).
    fn entry_at(&self, x: i32, y: i32) -> Option<i32> {
        let within = |x0: i32, x1: i32, y0: i32, y1: i32| (x0..x1).contains(&x) && (y0..y1).contains(&y);
        match self.kind {
            Kind::Title => within(112, 216, 158, 184).then(|| ((y - 158) / 8).min(2)),
            Kind::House => (0..3).find(|n| within(32 + 88 * n, 116 + 88 * n, 56, 156)),
            Kind::Options => OPTION_ROWS.iter().position(|r| (r - 4..r + 12).contains(&y)).map(|n| n as i32),
            Kind::Sure => (0..2).find(|n| within(104 + 64 * n, 160 + 64 * n, 124, 146)),
            Kind::Question => self.buttons.iter().position(|b| within(b.x, b.x + 80, b.y - 2, b.y + 18)).map(|n| n as i32),
            Kind::Talk => Some(0),
        }
    }

    /// The buttons that move the highlight back and on.
    fn moves(&self) -> (u32, u32) {
        if matches!(self.kind, Kind::House | Kind::Sure) { (LEFT, RIGHT) } else { (UP, DOWN) }
    }
}

/// Chooses an entry of the screen shown with the pad. Gives way at once to any button the player holds.
#[derive(Default)]
pub struct FrontChooser {
    target: Option<(Kind, i32)>,
    presses: i32,
    hold: i32,
    button: u32,
    wait: i32,
    still: i32,
    /// The entry last seen highlighted.
    last: Option<i32>,
}

impl FrontChooser {
    pub fn busy(&self) -> bool {
        self.target.is_some() || self.hold > 0
    }

    /// Takes a tap on an entry of these screens. An error says what to tap instead; None: another screen is shown.
    pub fn tap(&mut self, m: &Machine, x: i32, y: i32) -> Option<Result<(), &'static str>> {
        let screen = front_screen(m)?;
        let Some(entry) = screen.entry_at(x, y) else {
            return Some(Err(match screen.kind {
                Kind::House => "Tap a house.",
                Kind::Title => "Tap one of the title's lines.",
                Kind::Options => "Tap one of the rows.",
                _ => "Tap one of the two buttons.",
            }));
        };
        let (hold, button) = (self.hold, self.button);
        *self = FrontChooser { target: Some((screen.kind, entry)), hold, button, ..FrontChooser::default() };
        Some(Ok(()))
    }

    pub fn cancel(&mut self) {
        *self = FrontChooser::default();
    }

    /// Once a frame while busy: the buttons to press, or why it was given up.
    pub fn frame(&mut self, m: &Machine, held: u32) -> Step {
        let step = self.step(m, held);
        if step.is_err() {
            self.cancel();
        }
        step
    }

    fn step(&mut self, m: &Machine, held: u32) -> Step {
        if held != 0 {
            return Err("Stopped: you pressed a button.".into());
        }
        if self.hold > 0 {
            self.hold -= 1;
            return Ok(self.button);
        }
        let Some((kind, entry)) = self.target else { return Ok(0) };
        if self.wait > 0 {
            self.wait -= 1;
            return Ok(0);
        }
        let Some(screen) = front_screen(m).filter(|s| s.kind == kind) else {
            return Err("Stopped: the screen changed.".into());
        };
        let (back, on) = screen.moves();
        // Stepped past the list's end (it wraps): the entry tapped is not on this screen.
        if self.last.is_some_and(|last| self.button == on && screen.at < last || self.button == back && screen.at > last) {
            return Err("That row is not on this screen.".into());
        }
        self.still = if self.last == Some(screen.at) { self.still + 1 } else { 0 };
        self.last = Some(screen.at);
        self.presses += 1;
        if self.still > FRONT_STUCK / FRONT_GAP || self.presses > FRONT_PRESSES {
            return Err("Could not move the highlight there.".into());
        }
        self.button = if screen.at == entry { A } else if entry < screen.at { back } else { on };
        if self.button == A {
            self.target = None;
        }
        self.hold = FRONT_PRESS - 1;
        self.wait = FRONT_GAP;
        Ok(self.button)
    }
}
