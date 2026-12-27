// SPDX-License-Identifier: GPL-3.0-only
//! The speeds of the game and the fast-forward button.

/// The speeds that presses step through when Fast forward mode is Steps.
pub const STEPS: [u32; 5] = [1, 2, 4, 8, 16];
/// On Steps, a press this long returns to normal speed.
pub const LONG_PRESS_MS: u64 = 600;

pub fn next_step(speed: u32) -> u32 {
    STEPS.iter().copied().find(|&s| s > speed).unwrap_or(1)
}

pub fn previous_step(speed: u32) -> u32 {
    STEPS.iter().copied().rev().find(|&s| s < speed).unwrap_or(1)
}

/// Sound plays only at normal speed: at any other its pitch would change or it would crackle.
pub fn sound_plays(speed: f64) -> bool {
    speed == 1.0
}

/// The requested speed, and the speed reached if the device falls well short of it.
pub fn label(asked: u32, reached: Option<f64>) -> String {
    match reached {
        Some(reached) if reached > 0.0 && reached < asked as f64 * 0.85 => {
            format!("{asked}x (this device keeps up at {}x)", (reached.round() as u32).max(1))
        }
        _ => format!("{asked}x"),
    }
}

/// State of the fast-forward button.
#[derive(Default)]
pub struct Fast {
    held: bool,
    /// Switched on by Shift with the key, until it is switched off.
    pub locked: bool,
    /// The current speed on Steps.
    step: u32,
    pressed_at: Option<u64>,
    /// Stopped by "slow down on danger" until the button is released.
    stopped: bool,
}

impl Fast {
    /// Call every frame, with whether the button is down. `steps` if Fast forward mode is Steps.
    pub fn button(&mut self, down: bool, steps: bool, now_ms: u64) {
        let was = std::mem::replace(&mut self.held, down);
        if !down {
            self.stopped = false;
        }
        if !steps {
            // The player may have changed the mode while sped up.
            (self.pressed_at, self.step) = (None, 1);
            return;
        }
        if down && !was {
            self.pressed_at = Some(now_ms);
        }
        if let Some(at) = self.pressed_at {
            if now_ms - at >= LONG_PRESS_MS {
                self.pressed_at = None;
                self.step = 1;
            } else if !down {
                self.pressed_at = None;
                self.step = next_step(self.step.max(1));
            }
        }
    }

    /// The rewind button on Steps, which goes one step slower. False if there is no slower step.
    pub fn step_down(&mut self) -> bool {
        let faster = self.step > 1;
        self.step = previous_step(self.step);
        faster
    }

    pub fn stop(&mut self) {
        self.stopped = true;
        self.locked = false;
        self.step = 1;
    }

    /// The current speed. `fast` and `game` are the settings Fast forward speed and Game speed.
    pub fn speed(&self, steps: bool, fast: f64, game: f64) -> f64 {
        if self.locked || (self.held && !steps && !self.stopped) {
            fast
        } else if self.step > 1 {
            self.step as f64
        } else {
            game
        }
    }
}
