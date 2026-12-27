// SPDX-License-Identifier: GPL-3.0-only
//! The text the game shows, read from video memory.
//!
//! The routine at $014BE6 turns a character into a glyph number and adds a base that differs from screen to screen: '0' to
//! '9' are 1 to 10, 'A' to 'Z' 11 to 36, and others are looked up in two small tables just before it.

use shared::Bytes;

pub const COLUMNS: usize = 40;
pub const ROWS: usize = 28;
/// The planes are 64 cells wide.
const STRIDE: usize = 128;
pub const PLANE_BYTES: usize = ROWS * STRIDE;
/// The planes that carry text: in the starport, in flight.
pub const PLANES: [usize; 2] = [0x0000, 0x2000];
/// The bases seen in flight and in the starport: tried beside the one the game holds.
const KNOWN_BASES: [i32; 2] = [0x201, 0x556];
const ROUTINE: [u8; 12] = [0x02, 0x42, 0x00, 0xff, 0xb4, 0x7c, 0x00, 0x30, 0x6d, 0x00, 0x00, 0x12];

/// By glyph number, the character. Lower-case letters stand for the game's special signs.
pub struct Font([Option<u8>; 256]);

impl Font {
    pub fn find(rom: &[u8]) -> Option<Font> {
        let from = rom.get(0x200..)?;
        let at = from.windows(ROUTINE.len()).step_by(2).position(|w| w == ROUTINE)? * 2 + 0x200;
        // Before the routine: characters, $FF, glyphs, $FF.
        let end = at - 1;
        let mid = (at.saturating_sub(0x80)..end).rev().find(|&n| rom[n] == 0xff)?;
        let count = end - mid - 1;
        if rom[end] != 0xff || count < 4 {
            return None;
        }
        let mut glyphs = [None; 256];
        for (n, c) in (b'0'..=b'9').chain(b'A'..=b'Z').enumerate() {
            glyphs[n + 1] = Some(c);
        }
        for n in 0..count {
            let glyph = &mut glyphs[rom[mid + 1 + n] as usize];
            *glyph = glyph.or(Some(rom[mid - count + n]));
        }
        Some(Font(glyphs))
    }

    fn rows(&self, plane: &[u8], base: i32) -> Vec<String> {
        let char_of = |cell: usize| {
            let tile = plane.u16(cell as i32) & 0x7ff;
            let glyph = usize::try_from(tile - base).ok().filter(|_| tile != 0);
            let c = glyph.and_then(|g| self.0.get(g).copied().flatten()).unwrap_or(b' ');
            if (b' '..=b'Z').contains(&c) { c as char } else { ' ' }
        };
        (0..ROWS).map(|row| (0..COLUMNS).map(|column| char_of(row * STRIDE + column * 2)).collect()).collect()
    }

    /// The best reading of the screen: of each plane with each base the one with the most that looks like words.
    pub fn read(&self, planes: &[Option<Vec<u8>>; 2], live: i32) -> Vec<String> {
        let live = live & 0x7ff;
        let bases: Vec<i32> = [live].into_iter().chain(KNOWN_BASES.into_iter().filter(|&b| b != live)).collect();
        let mut best = (0, vec![" ".repeat(COLUMNS); ROWS]);
        for plane in planes.iter().flatten().filter(|p| p.len() >= PLANE_BYTES) {
            for &base in &bases {
                let rows = self.rows(plane, base);
                let score = rows.iter().map(|row| score(row)).sum();
                if score > best.0 {
                    best = (score, rows);
                }
            }
        }
        best.1
    }
}

/// Runs of letters and digits count, those of letters alone double. Stray graphics read as single characters.
fn score(row: &str) -> usize {
    let runs = |is_in: fn(char) -> bool, least: usize| -> usize {
        row.split(|c: char| !is_in(c)).map(str::len).filter(|&n| n >= least).sum()
    };
    runs(|c| c.is_ascii_uppercase() || c.is_ascii_digit(), 2) + runs(|c| c.is_ascii_uppercase(), 3)
}

pub struct Readout {
    pub label: String,
    pub values: Vec<String>,
}

fn has_label(row: &str, label: &str) -> bool {
    row.match_indices(label).any(|(at, _)| !row[..at].ends_with(|c: char| c.is_ascii_alphanumeric()))
}

/// The Science officer's readout is on the screen, perhaps with every line still "???".
pub fn readout_shown(rows: &[String]) -> bool {
    ["ATMOSPHERE:", "LITHOSPHERE:"].iter().all(|label| rows.iter().any(|row| has_label(row, label)))
}

fn is_text(c: char) -> bool {
    c.is_ascii_uppercase() || c.is_ascii_digit() || " ,.%+-?".contains(c)
}

/// Runs of other signs as one space each.
fn text_of(raw: &str) -> String {
    let mut out = String::new();
    let mut last = true;
    for c in raw.chars() {
        let text = is_text(c);
        if text || last {
            out.push(if text { c } else { ' ' });
        }
        last = text;
    }
    out
}

/// The first letter, the label and the text after its colon, with where that begins.
fn label_of(raw: &str) -> Option<(&str, &str, usize)> {
    let from = raw.find(|c: char| c.is_ascii_uppercase())?;
    let rest = &raw[from..];
    let length = rest.find(|c: char| !c.is_ascii_uppercase() && c != ' ')?;
    let value = rest[length..].strip_prefix(':').filter(|_| (3..=16).contains(&length))?;
    let after = value.trim_start();
    Some((&rest[..length], after, raw.len() - after.len()))
}

/// Finds "LABEL: value" lines, with the indented lines after them. What the game still hides ("???") is left out.
pub fn readouts(rows: &[String]) -> Vec<Readout> {
    let hidden = |text: &str| text.chars().all(|c| c == '?');
    let mut out: Vec<Readout> = Vec::new();
    // The column where the values of the open label stand.
    let mut open: Option<usize> = None;
    for raw in rows {
        if let Some((label, value, column)) = label_of(raw) {
            let value = text_of(value);
            let values = if hidden(value.trim()) { Vec::new() } else { vec![value.trim().to_string()] };
            out.push(Readout { label: label.trim().to_string(), values });
            open = Some(column);
            continue;
        }
        let text = text_of(raw);
        let (lead, text) = (text.len() - text.trim_start().len(), text.trim());
        if text.is_empty() {
            continue;
        }
        match out.last_mut().filter(|_| open.is_some_and(|column| lead.abs_diff(column) <= 1)) {
            Some(last) if !hidden(text) => last.values.push(text.to_string()),
            Some(_) => {}
            // Other text ends the block.
            None => open = None,
        }
    }
    out.retain(|r| !r.values.is_empty());
    out
}

/// A planet's map in cells; one is 2.8125 degrees.
pub const MAP: [i32; 2] = [128, 64];
pub const DEGREES: f64 = 360.0 / 128.0;

#[derive(Clone, Debug, PartialEq)]
pub struct SurfacePosition {
    /// Degrees as the game shows them.
    pub lat: i32,
    pub lat_hemisphere: &'static str,
    pub lon: i32,
    pub lon_hemisphere: &'static str,
    /// The same as a cell of the planet's map: from 180 W eastwards, from 90 N southwards.
    pub cell_x: f64,
    pub cell_y: f64,
}
say::fields!(SurfacePosition { lat, lat_hemisphere, lon, lon_hemisphere, cell_x, cell_y });

/// A number of up to `most` digits, perhaps a space, then one of two letters with no letter after it.
fn degrees(row: &str, most: usize, letters: [&'static str; 2]) -> Option<(i32, &'static str)> {
    let bytes = row.as_bytes();
    let at = (0..bytes.len()).find_map(|at| {
        let digits = bytes[at..].iter().take(most).take_while(|b| b.is_ascii_digit()).count();
        (1..=digits).rev().find_map(|digits| {
            let after = &row[at + digits..];
            let after = after.strip_prefix(' ').unwrap_or(after);
            let letter = letters.into_iter().find(|l| after.starts_with(l))?;
            let ends = !after[1..].starts_with(|c: char| c.is_ascii_uppercase());
            ends.then_some((row[at..at + digits].parse().ok()?, letter))
        })
    });
    at
}

/// The box at the top left in flight, while a landing site is chosen and on the surface. None when it is not shown.
pub fn surface_position(rows: &[String]) -> Option<SurfacePosition> {
    let boxes = || rows.iter().skip(3).take(6).map(|row| &row[..row.len().min(20)]);
    let (lat, lat_hemisphere) = boxes().find_map(|row| degrees(row, 2, ["N", "S"]))?;
    let (lon, lon_hemisphere) = boxes().find_map(|row| degrees(row, 3, ["E", "W"]))?;
    if lat > 90 || lon > 180 {
        return None;
    }
    let east = if lon_hemisphere == "E" { lon } else { -lon };
    let north = if lat_hemisphere == "N" { lat } else { -lat };
    let cell = |degrees: i32, most: i32| (degrees as f64 / DEGREES).clamp(0.0, (most - 1) as f64);
    let (cell_x, cell_y) = (cell(east + 180, MAP[0]), cell(90 - north, MAP[1]));
    Some(SurfacePosition { lat, lat_hemisphere, lon, lon_hemisphere, cell_x, cell_y })
}
