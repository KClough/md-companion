// SPDX-License-Identifier: GPL-3.0-only
//! Frame pacing: decides at each vsync how many frames to run. Times are nanoseconds of `CLOCK_MONOTONIC`, which stops
//! while the device sleeps.

use std::time::Duration;

/// The most frames run at once to catch up. Any more are dropped.
const MOST_AT_ONCE: u32 = 3;
/// How long before the system's deadline a frame should be done.
const MARGIN: i64 = 4_000_000;
/// A shorter wait is not worth a wake-up.
const LEAST_WAIT: i64 = 1_500_000;
const MOST_WAIT: i64 = 8_000_000;
/// How many frames after a late one run without waiting.
const CALM: i32 = 600;

pub struct Pace {
    /// The frames per second the program wants.
    rate: f64,
    /// The refresh period of the screen.
    period: f64,
    last: Option<i64>,
    due: f64,
    /// Above 0 once frames were on time for a while, so there is time to wait.
    calm: i32,
    longest: i64,
    pub late: u32,
}

impl Default for Pace {
    fn default() -> Pace {
        Pace { rate: 60.0, period: 1e9 / 60.0, last: None, due: 0.0, calm: -CALM, longest: 8_000_000, late: 0 }
    }
}

impl Pace {
    /// True if the rate is a new one.
    pub fn rate(&mut self, rate: f64) -> bool {
        let new = rate.is_finite() && rate > 1.0 && rate != self.rate;
        if new {
            self.rate = rate;
        }
        new
    }

    pub fn period(&mut self, nanos: i64) {
        if nanos > 1_000_000 {
            self.period = nanos as f64;
        }
    }

    /// Counting starts again with the next refresh.
    pub fn stop(&mut self) {
        self.last = None;
        self.due = 0.0;
        self.calm = -CALM;
    }

    /// A vsync at time `now`. Returns how many frames to run.
    pub fn tick(&mut self, now: i64) -> u32 {
        let Some(last) = self.last.replace(now) else { return 0 };
        // Frames are locked to vsync if the refresh rate is near the wanted rate or a multiple of it. Otherwise the clock
        // decides.
        let wanted = 1e9 / self.rate;
        let times = (wanted / self.period).round().max(1.0);
        let shown = self.period * times;
        let frame = if (wanted / shown - 1.0).abs() < 0.015 { shown } else { wanted };
        self.due += (now - last).max(0) as f64;
        let mut count = 0;
        while self.due >= frame - self.period / 2.0 {
            self.due -= frame;
            count += 1;
        }
        if count > 0 {
            self.late += count - 1;
            self.calm = if count > 1 { -CALM } else { (self.calm + 1).min(1) };
        }
        count.min(MOST_AT_ONCE)
    }

    /// How long to wait before the controllers are read: the later, the lower the input latency. `deadline` is when the
    /// system needs the picture, 0 if it does not say.
    pub fn wait(&self, now: i64, deadline: i64) -> Option<Duration> {
        let wait = deadline - MARGIN - self.longest - now;
        (self.calm > 0 && wait >= LEAST_WAIT).then(|| Duration::from_nanos(wait.min(MOST_WAIT) as u64))
    }

    /// Records how long the work took. The longest time counts, and decays slowly.
    pub fn worked(&mut self, nanos: i64) {
        self.longest = nanos.max(self.longest - self.longest / 512);
    }
}

/// The time now, on the clock of the vsync timestamps.
#[cfg(any(target_os = "linux", target_os = "android"))]
pub fn monotonic() -> i64 {
    #[repr(C)]
    struct Time {
        seconds: i64,
        nanos: i64,
    }
    extern "C" {
        fn clock_gettime(clock: i32, out: *mut Time) -> i32;
    }
    const MONOTONIC: i32 = 1;
    const _: () = assert!(size_of::<usize>() == 8);
    let mut time = Time { seconds: 0, nanos: 0 };
    // SAFETY: on 64-bit Android and Linux a timespec is two 64-bit numbers.
    unsafe { clock_gettime(MONOTONIC, &mut time) };
    time.seconds * 1_000_000_000 + time.nanos
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frames(rate: f64, hertz: f64, ticks: i64) -> (u32, u32) {
        let mut pace = Pace::default();
        pace.rate(rate);
        pace.period((1e9 / hertz) as i64);
        let run = (0..=ticks).map(|i| pace.tick((i as f64 * 1e9 / hertz) as i64)).sum();
        (run, pace.late)
    }

    #[test]
    fn a_screen_near_the_rate_sets_the_pace() {
        assert_eq!(frames(59.92, 60.0, 6000), (6000, 0));
        assert_eq!(frames(59.92, 120.0, 6000), (3000, 0));
        assert_eq!(frames(59.92, 59.5, 5950), (5950, 0));
    }

    #[test]
    fn at_any_other_rate_the_clock_does() {
        let (run, late) = frames(49.7, 60.0, 6000);
        assert!((4969..=4971).contains(&run) && late == 0, "{run} {late}");
        let (run, _) = frames(59.92, 90.0, 9000);
        assert!((5991..=5993).contains(&run), "{run}");
    }

    #[test]
    fn a_late_frame_is_caught_up_and_a_long_stop_is_not() {
        let mut pace = Pace::default();
        pace.rate(59.92);
        let step = 16_666_667;
        assert_eq!([0, 1, 3, 4, 100].map(|i| pace.tick(i * step)), [0, 1, 2, 1, 3]);
        assert_eq!(pace.tick(101 * step), 1);
        pace.stop();
        assert_eq!(pace.tick(500 * step), 0);
    }

    #[test]
    fn the_pads_wait_only_when_there_is_time() {
        let mut pace = Pace::default();
        for i in 0..=700 {
            pace.tick(i * 16_666_667);
            pace.worked(2_000_000);
        }
        let wait = pace.wait(0, 14_000_000).unwrap().as_nanos();
        assert!((5_000_000..=8_000_000).contains(&wait), "{wait}");
        assert_eq!(pace.wait(9_000_000, 14_000_000), None);
        assert_eq!(pace.wait(9_000_000, 0), None);
        pace.tick(703 * 16_666_667);
        assert_eq!(pace.wait(0, 14_000_000), None);
    }
}
