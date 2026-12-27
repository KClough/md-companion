// SPDX-License-Identifier: GPL-3.0-only
//! The local time, from the system's C library, for the times shown on pages.

/// C's `struct tm`. `more` is room for the extra fields that some systems add.
#[repr(C)]
#[derive(Default)]
struct Parts {
    second: i32,
    minute: i32,
    hour: i32,
    day: i32,
    /// From 0.
    month: i32,
    /// From 1900.
    year: i32,
    weekday: i32,
    day_of_year: i32,
    summer: i32,
    more: [u64; 4],
}

#[cfg(unix)]
unsafe fn fill(seconds: &i64, parts: &mut Parts) -> bool {
    extern "C" {
        fn localtime_r(seconds: *const i64, parts: *mut Parts) -> *mut Parts;
    }
    !localtime_r(seconds, parts).is_null()
}

#[cfg(windows)]
unsafe fn fill(seconds: &i64, parts: &mut Parts) -> bool {
    extern "C" {
        fn _localtime64_s(parts: *mut Parts, seconds: *const i64) -> i32;
    }
    _localtime64_s(parts, seconds) == 0
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Local {
    pub year: i32,
    /// 0 for January.
    pub month: usize,
    pub day: i32,
    pub hour: i32,
    pub minute: i32,
}

/// `ms`: Unix time in milliseconds.
pub fn local(ms: u64) -> Local {
    let mut parts = Parts::default();
    // SAFETY: both pointers are valid for the call, and `Parts` is at least as large as the system's `struct tm`.
    if !unsafe { fill(&((ms / 1000) as i64), &mut parts) } {
        return Local::default();
    }
    Local { year: 1900 + parts.year, month: parts.month.max(0) as usize, day: parts.day, hour: parts.hour, minute: parts.minute }
}
