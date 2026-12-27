// SPDX-License-Identifier: GPL-3.0-only
//! Text in the cartridge, and the names of the districts and of the places behind their ways in. A district's number is that
//! of the area that is its street.

use shared::Bytes;

/// An address for each district, of a phrase such as "in the ...".
const DISTRICT_PHRASES: i32 = 0xf1e58;
pub const DISTRICTS: i32 = 7;
/// For each district the address of a table of addresses of place names, by the number of the way in.
const PLACE_TABLES: i32 = 0xf1f1a;
/// The last district has no such table.
const PLACE_DISTRICTS: i32 = 6;
/// Ways in to a district's street.
pub const WAYS_IN: i32 = 0x1f;

/// The text at `at` up to $FF, of at most `most` bytes, in its parts, which $80 divides; None when it is not plain text.
pub fn parts(rom: &[u8], at: i32, most: usize) -> Option<Vec<String>> {
    let text = rom.get(at as usize..)?;
    let end = text.iter().take(most).position(|&c| c == 0xff)?;
    let part = |part: &[u8]| part.iter().all(|c| (0x20..0x7f).contains(c)).then(|| part.iter().map(|&c| c as char).collect());
    text[..end].split(|&c| c == 0x80).map(part).collect()
}

/// `parts` with single spaces.
pub fn trimmed(rom: &[u8], at: i32, most: usize) -> Option<Vec<String>> {
    let trim = |part: String| part.split_whitespace().collect::<Vec<_>>().join(" ");
    Some(parts(rom, at, most)?.into_iter().map(trim).collect())
}

/// All parts of a text in one line; empty when it is not text.
pub fn words(rom: &[u8], at: i32, most: usize) -> String {
    let mut parts = trimmed(rom, at, most).unwrap_or_default();
    parts.retain(|part| !part.is_empty());
    parts.join(" ")
}

fn name(rom: &[u8], at: i32) -> String {
    match parts(rom, at, 48).as_deref() {
        Some([name]) => name.clone(),
        _ => String::new(),
    }
}

fn without<'a>(text: &'a str, starts: &[&str]) -> &'a str {
    starts.iter().find_map(|start| text.strip_prefix(start)).unwrap_or(text)
}

/// The district whose street is this area, as the game names it; empty for any other area.
pub fn district(rom: &[u8], area: i32) -> String {
    if !(0..DISTRICTS).contains(&area) {
        return String::new();
    }
    let phrase = name(rom, rom.address(DISTRICT_PHRASES + area * 4));
    let name = without(&phrase, &["in the ", "in ", "on "]);
    name.strip_suffix('.').unwrap_or(name).trim().into()
}

/// The place behind way in `n` of a district; empty when the game gives it no name.
pub fn place(rom: &[u8], district: i32, n: i32) -> String {
    if !(0..PLACE_DISTRICTS).contains(&district) || !(0..WAYS_IN).contains(&n) {
        return String::new();
    }
    let table = rom.address(PLACE_TABLES + district * 4);
    let name = name(rom, rom.address(table + n * 4));
    // The game has a shared name in capitals for those without one.
    if !name.contains(|c: char| c.is_ascii_lowercase()) {
        return String::new();
    }
    without(&name, &["see the ", "see ", "the "]).trim().into()
}

/// The same, never empty.
pub fn place_or_number(rom: &[u8], district: i32, n: i32) -> String {
    Some(place(rom, district, n)).filter(|name| !name.is_empty()).unwrap_or_else(|| format!("place {n}"))
}

pub fn district_or_number(rom: &[u8], area: i32) -> String {
    Some(district(rom, area)).filter(|name| !name.is_empty()).unwrap_or_else(|| format!("district {area}"))
}
