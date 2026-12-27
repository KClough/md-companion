// SPDX-License-Identifier: GPL-3.0-only
//! The SN76489 tone generator built into the VDP: three square waves and a noise channel.
//! It is run from one change of its output to the next, not tick by tick.

use crate::sound::tables::LEVEL;

/// Master clocks per tick of the counters: the input clock is master / 15, divided by 16 inside the chip.
pub const PSG_MCLK_PER_TICK: i64 = 15 * 16;
/// The counters are brought up to date after this many ticks even when nothing audible has changed.
const LONGEST_RUN: i32 = 1 << 20;

pub struct Psg {
    /// Tone periods of channels 0-2 (10 bits).
    period: [i32; 3],
    /// Attenuation of channels 0-3 (3 is noise).
    atten: [i32; 4],
    /// Current output, 0 to 4 (the four channels added, each 0 to 1).
    pub out: f64,
    /// Ticks until each channel's next flip, counted from `passed` ticks ago.
    counter: [i32; 4],
    passed: i32,
    /// The output cannot change before `passed` reaches this. Inaudible channels are ignored here; `settle` catches
    /// up on their flips.
    next_change: i32,
    /// Whether each tone's (and the noise clock's) square wave is in its high half.
    high: [bool; 4],
    lfsr: i32,
    noise_ctl: i32,
    latch: i32,
}

impl Psg {
    pub const fn new() -> Self {
        Psg {
            period: [0; 3],
            atten: [15; 4],
            out: 0.0,
            counter: [0; 4],
            passed: 0,
            next_change: LONGEST_RUN,
            high: [false; 4],
            lfsr: 0x8000,
            noise_ctl: 0,
            latch: 0,
        }
    }

    /// One byte from the bus. With bit 7 set it selects a register (bits 6-5 channel, bit 4:
    /// 1 = attenuation, 0 = tone or noise) and gives its low 4 bits; with bit 7 clear it gives
    /// the upper 6 bits of the tone period last selected (or rewrites a 4-bit register).
    pub fn write(&mut self, v: i32) {
        // Flips up to now still use the old period.
        self.settle();
        if v & 0x80 != 0 {
            self.latch = (v >> 4) & 7;
        }
        let channel = (self.latch >> 1) as usize;
        if self.latch & 1 != 0 {
            self.atten[channel] = v & 0x0f;
        } else if channel == 3 {
            self.noise_ctl = v & 7;
            self.lfsr = 0x8000;
        } else if v & 0x80 != 0 {
            self.period[channel] = (self.period[channel] & 0x3f0) | (v & 0x0f);
        } else {
            self.period[channel] = (self.period[channel] & 0x00f) | ((v & 0x3f) << 4);
        }
        self.mix();
    }

    /// False while all four channels are fully attenuated: the output is then 0 whatever the counters do.
    pub fn audible(&self) -> bool {
        self.atten != [15; 4]
    }

    /// Ticks until the output may change: at least 1.
    pub fn until_change(&self) -> i32 {
        (self.next_change - self.passed).max(1)
    }

    /// Advances by `ticks`, at most `until_change()`.
    pub fn run(&mut self, ticks: i32) {
        self.passed += ticks;
        if self.passed >= self.next_change {
            self.settle();
            self.mix();
        }
    }

    /// Whether the values are ones the chip can hold.
    pub(crate) fn fits(&self) -> bool {
        self.period.iter().all(|period| (0..0x400).contains(period))
            && self.counter.iter().all(|counter| (0..=0x400).contains(counter))
            && (0..=LONGEST_RUN).contains(&self.passed)
            && (0..=LONGEST_RUN).contains(&self.next_change)
            && (0..8).contains(&self.latch)
            && self.out.is_finite()
    }

    /// Ticks between two flips of a channel. On this variant a period of 0 acts as 1.
    fn reload(&self, ch: usize) -> i32 {
        match (ch, self.noise_ctl & 3) {
            (3, 3) => self.period[2].max(1),
            (3, rate) => 0x10 << rate,
            _ => self.period[ch].max(1),
        }
    }

    /// Brings all counters up to the current tick, across any number of flips.
    fn settle(&mut self) {
        let passed = self.passed;
        self.passed = 0;
        if passed == 0 {
            return;
        }
        for ch in 0..4 {
            // A counter still at 0 from the reset flips on the first tick.
            let first = self.counter[ch].max(1);
            if passed < first {
                self.counter[ch] -= passed;
                continue;
            }
            let reload = self.reload(ch);
            let after = passed - first;
            let flips = 1 + after / reload;
            self.counter[ch] = reload - after % reload;
            if ch == 3 {
                // The shift register moves on each rising edge of the noise clock.
                for _ in 0..(flips + !self.high[3] as i32) / 2 {
                    let lfsr = self.lfsr;
                    let feedback = if self.noise_ctl & 4 != 0 { (lfsr ^ (lfsr >> 3)) & 1 } else { lfsr & 1 };
                    self.lfsr = (lfsr >> 1) | (feedback << 15);
                }
            }
            self.high[ch] ^= flips & 1 != 0;
        }
    }

    /// Computes the output and when it changes next. The counters must be settled.
    fn mix(&mut self) {
        let mut out = 0.0;
        let mut next = LONGEST_RUN;
        for ch in 0..3 {
            let level = LEVEL[(self.atten[ch] & 15) as usize];
            if self.period[ch] <= 1 {
                // Ultrasonic: its average level.
                out += level * 0.5;
                continue;
            }
            if self.high[ch] {
                out += level;
            }
            if self.atten[ch] != 15 {
                next = next.min(self.counter[ch]);
            }
        }
        if self.lfsr & 1 != 0 {
            out += LEVEL[(self.atten[3] & 15) as usize];
        }
        if self.atten[3] != 15 {
            // Only a rising edge can change the noise.
            let falling = if self.high[3] { self.reload(3) } else { 0 };
            next = next.min(self.counter[3].max(1) + falling);
        }
        self.out = out;
        self.next_change = next;
    }
}

crate::state::keep!(Psg:
    period, atten, out, counter, passed, next_change, high, lfsr, noise_ctl, latch
);
