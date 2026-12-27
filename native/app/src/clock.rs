// SPDX-License-Identifier: GPL-3.0-only
//! Local time for the menus, and dates for file names.

use mdmenus::Local;

/// Unix time in milliseconds as local time.
pub fn local(ms: u64) -> Local {
    let shared::clock::Local { year, month, day, hour, minute } = shared::clock::local(ms);
    Local { year, month: 1 + month as u32, day: day as u32, hour: hour as u32, minute: minute as u32 }
}

/// The local date as `2026-01-31`, for file names.
pub fn date(ms: u64) -> String {
    let Local { year, month, day, .. } = local(ms);
    format!("{year:04}-{month:02}-{day:02}")
}

/// UTC as `2026-01-31T09:05:00Z`, for files that go to other devices.
pub fn iso(ms: u64) -> String {
    let (days, seconds) = ((ms / 86_400_000) as i64, ms / 1000 % 86_400);
    // Days counted from 1 March of the year 0, so that a leap day is the last of its year.
    let days = days + 719_468;
    let era = days / 146_097;
    let of_era = days % 146_097;
    let year = (of_era - of_era / 1460 + of_era / 36_524 - of_era / 146_096) / 365;
    let of_year = of_era - (365 * year + year / 4 - year / 100);
    let from_march = (5 * of_year + 2) / 153;
    let day = of_year - (153 * from_march + 2) / 5 + 1;
    let month = if from_march < 10 { from_march + 3 } else { from_march - 9 };
    let year = era * 400 + year + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z", seconds / 3600, seconds / 60 % 60, seconds % 60)
}

#[cfg(test)]
mod tests {
    #[test]
    fn days_are_counted_right() {
        assert_eq!(super::iso(0), "1970-01-01T00:00:00Z");
        assert_eq!(super::iso(951_827_696_000), "2000-02-29T12:34:56Z");
        assert_eq!(super::iso(1_798_209_000_000), "2026-12-25T14:30:00Z");
    }
}
