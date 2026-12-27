// SPDX-License-Identifier: GPL-3.0-only
//! Mega Drive bus and 68000 timing, from Motorola's M68000 User's Manual, Yacht.txt and Kabuto's Mega Drive hardware
//! notes.

/// Master clocks per 68000 clock and per scanline.
pub const MCLK_PER_68K: i64 = 7;
pub const MCLK_PER_LINE: i64 = 3420;

const E_CLOCK_PERIOD_68K: i64 = 10;
const VPA_MIN_WAIT_68K: i64 = 6;

/// 68000 clocks that the acknowledge cycle of an autovectored interrupt waits for the E clock, by the clock count at
/// its start (M68000 User's Manual, appendix B).
pub fn interrupt_wait(clock: i64) -> i64 {
    VPA_MIN_WAIT_68K + (-clock).rem_euclid(E_CLOCK_PERIOD_68K)
}

/// When the first instruction starts, from the first line of VBlank: the 68000's reset sequence of 40 clocks. The exact
/// phase has no public source.
pub const POWER_ON_MCLK: i64 = 40 * MCLK_PER_68K;

// Memory refresh: 2 clocks in every 128

pub const REFRESH_PERIOD_MCLK: i64 = REFRESH_PERIOD_68K * MCLK_PER_68K;
pub const REFRESH_PERIOD_68K: i64 = 128;
pub const REFRESH_STALL_68K: i64 = 2;

const PREFETCH_MCLK: i64 = 4 * MCLK_PER_68K;

/// Master clocks into an instruction at which it reads the VDP status: just before its last prefetch.
pub fn status_read_offset(instruction_mclk: i64) -> i64 {
    (instruction_mclk - PREFETCH_MCLK).max(0)
}
