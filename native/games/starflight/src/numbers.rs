// SPDX-License-Identifier: GPL-3.0-only
//! Numbers as the pages write them.

/// 12,345.
pub fn mu(n: i32) -> String {
    let digits = mdpages::ui::thousands(n.unsigned_abs());
    if n < 0 { format!("-{digits}") } else { digits }
}

/// Tenths of a cubic metre: "12.5".
pub fn cubic(tenths: i32) -> String {
    format!("{:.1}", tenths as f64 / 10.0)
}

/// To the nearest whole number, a half upwards.
pub fn round(n: f64) -> i32 {
    (n + 0.5).floor() as i32
}

pub fn capital(text: &str) -> String {
    let mut chars = text.chars();
    chars.next().map_or(String::new(), |c| c.to_uppercase().chain(chars).collect())
}

/// "Lead, Iron and Tin".
pub fn list<S: AsRef<str>>(names: &[S]) -> String {
    let names: Vec<&str> = names.iter().map(AsRef::as_ref).collect();
    match names.split_last() {
        Some((last, before)) if !before.is_empty() => format!("{} and {last}", before.join(", ")),
        _ => names.concat(),
    }
}

/// Milliseconds since 1970 as "2026-01-31T10:20:30.400Z".
pub fn iso(ms: u64) -> String {
    let (days, rest) = (ms / 86_400_000, ms % 86_400_000);
    // Years counted from March, so that the leap day is the last of one.
    let days = days as i64 + 719_468;
    let (era, day) = (days / 146_097, days % 146_097);
    let year = (day - day / 1460 + day / 36_524 - day / 146_096) / 365;
    let day = day - (365 * year + year / 4 - year / 100);
    let from_march = (5 * day + 2) / 153;
    let (day, month) = (day - (153 * from_march + 2) / 5 + 1, (from_march + 2) % 12 + 1);
    let year = era * 400 + year + (month <= 2) as i64;
    let (hour, minute, second, ms) = (rest / 3_600_000, rest / 60_000 % 60, rest / 1000 % 60, rest % 1000);
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}.{ms:03}Z")
}

pub fn from_iso(text: &str) -> Option<f64> {
    let (date, time) = text.strip_suffix('Z')?.split_once('T')?;
    let [year, month, day] = date.split('-').map(|n| n.parse::<i64>().ok()).collect::<Option<Vec<_>>>()?.try_into().ok()?;
    let [hour, minute, second] = time.split(':').map(|n| n.parse::<f64>().ok()).collect::<Option<Vec<_>>>()?.try_into().ok()?;
    let (year, month) = if month > 2 { (year, month - 3) } else { (year - 1, month + 9) };
    let days = year * 365 + year.div_euclid(4) - year.div_euclid(100) + year.div_euclid(400) + (153 * month + 2) / 5 + day - 719_469;
    Some((((days * 24) as f64 + hour) * 60.0 + minute) * 60_000.0 + (second * 1000.0).round())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_go_both_ways() {
        for (ms, text) in [(1_600_000_000_066, "2020-09-13T12:26:40.066Z"), (951_782_400_000, "2000-02-29T00:00:00.000Z")] {
            assert_eq!(iso(ms), text);
            assert_eq!(from_iso(text), Some(ms as f64));
        }
        assert_eq!(list(&["Lead", "Iron", "Tin"]), "Lead, Iron and Tin");
        assert_eq!([mu(12345), mu(-1200)], ["12,345", "-1,200"]);
    }
}
