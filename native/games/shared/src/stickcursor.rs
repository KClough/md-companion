// SPDX-License-Identifier: GPL-3.0-only
//! An analogue stick for a cursor that the game moves with the D-pad: slow for a small push, at the game's own full speed
//! for a whole one. The direction is released for some frames to slow the cursor down.

/// A stick pushed no further than this is at rest, and from `FULL` on it is pushed all the way.
const REST: f32 = 0.15;
const FULL: f32 = 0.95;
/// The console's direction buttons, as `Genesis::set_buttons` takes them: left and right, up and down.
const WAYS: [[u32; 2]; 2] = [[4, 8], [1, 2]];

/// The pixels the cursor is still to move, across and down.
#[derive(Default)]
pub struct StickCursor([f32; 2]);

impl StickCursor {
    /// The directions to hold in the next frame, or None for a stick at rest. `fastest` is the game's full speed in pixels a
    /// frame. `step(axis, back)` says how far the cursor would move in the next frame along an axis, 0 across or 1 down, and
    /// to the left or up with `back`. With `slant` the faster axis waits for the slower, so that the cursor keeps the stick's
    /// angle.
    pub fn ways(&mut self, stick: [f32; 2], fastest: f32, slant: bool, step: impl Fn(usize, bool) -> i32) -> Option<u32> {
        let push = ((stick[0].hypot(stick[1]) - REST) / (FULL - REST)).min(1.0);
        if push <= 0.0 {
            self.0 = [0.0; 2];
            return None;
        }
        let long = usize::from(stick[1].abs() > stick[0].abs());
        // The square makes small pushes slower, for precise aiming.
        let mut speed = fastest * push * push;
        if slant {
            speed = speed.min(step(long, stick[long] < 0.0) as f32);
        }
        let mut out = 0;
        for axis in 0..2 {
            let owed = &mut self.0[axis];
            *owed = (*owed + stick[axis] / stick[long].abs() * speed).clamp(-fastest, fastest);
            let by = step(axis, *owed < 0.0) as f32;
            if owed.abs() >= by {
                out |= WAYS[axis][usize::from(*owed > 0.0)];
                *owed -= by.copysign(*owed);
            }
        }
        Some(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_cursor_goes_as_fast_as_the_stick_is_pushed() {
        let held = |stick| {
            let mut cursor = StickCursor::default();
            (0..100).filter(|_| cursor.ways(stick, 4.0, false, |_, _| 4).is_some_and(|ways| ways == 8)).count()
        };
        assert_eq!([held([0.1, 0.0]), held([1.0, 0.0])], [0, 100]);
        assert!((20..30).contains(&held([0.55, 0.0])), "{}", held([0.55, 0.0]));
        assert_eq!(StickCursor::default().ways([-0.7, -0.7], 4.0, true, |_, _| 1), Some(4 | 1));
    }
}
