// SPDX-License-Identifier: GPL-3.0-only
//! Decides when the picture changes its size, so that a single odd frame does not make it flicker.

/// How many frames a lit screen waits before the picture changes its size.
pub const HOLD_FRAMES: i32 = 45;

/// Shrinks at once. Grows at once on a dark screen, or after more than `AFTER` frames that would allow it.
#[derive(Default)]
pub struct Grow<const AFTER: i32 = HOLD_FRAMES> {
    pub on: bool,
    waited: i32,
}

impl<const AFTER: i32> Grow<AFTER> {
    /// Advances one frame. `stays`: the bigger picture may be shown. `starts`, called only while it is not shown: it
    /// may begin now.
    pub fn step(&mut self, stays: bool, dark: bool, starts: impl FnOnce() -> bool) -> bool {
        if !stays {
            *self = Grow::default();
        } else if !self.on && starts() {
            self.waited += !dark as i32;
            if dark || self.waited > AFTER {
                *self = Grow { on: true, waited: 0 };
            }
        }
        self.on
    }
}

/// Switches either way at once on a dark screen or when told to; on a lit one after more than `HOLD_FRAMES` frames in
/// a row that all want it, so that one odd frame changes nothing.
#[derive(Default)]
pub struct Change {
    pub on: bool,
    waited: i32,
}

impl Change {
    pub fn step(&mut self, want: bool, dark: bool, at_once: bool) -> bool {
        self.waited = if want == self.on { 0 } else { self.waited + 1 };
        if want != self.on && (at_once || dark || self.waited > HOLD_FRAMES) {
            *self = Change { on: want, waited: 0 };
        }
        self.on
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_size_waits_on_a_lit_screen() {
        let mut grow = <Grow>::default();
        assert!((0..HOLD_FRAMES).all(|_| !grow.step(true, false, || true)));
        assert!(grow.step(true, false, || true) && !grow.step(false, false, || true));
        assert!(!grow.step(true, true, || false) && grow.step(true, true, || true));

        let mut change = Change::default();
        assert!((0..HOLD_FRAMES).all(|_| !change.step(true, false, false)));
        assert!(!change.step(false, false, false) && !change.step(true, false, false));
        assert!(change.step(true, true, false) && !change.step(false, false, true));
    }
}
