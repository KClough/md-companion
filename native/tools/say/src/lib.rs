// SPDX-License-Identifier: GPL-3.0-only
//! Writes a value as lines of text, the same for equal values in any language, so that what the native program reads
//! from a game can be compared with what the TypeScript app reads.
//!
//! ```
//! struct Hero { name: &'static str, health: u8, harm: Vec<u8>, note: Option<String> }
//! say::fields!(Hero { name, health, harm, note });
//! let hero = Hero { name: "Player 1", health: 3, harm: vec![0, 4], note: None };
//! assert_eq!(say::lines(&hero), ".harm = [0 4]\n.health = 3\n.name = \"Player 1\"\n");
//! ```

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fmt::{Display, Write};
use std::rc::Rc;

/// Numbers of a list on one line.
const ROW: usize = 64;

pub trait Say {
    /// Appends this value's lines; `at` is its path, empty for the whole.
    fn say(&self, at: &str, out: &mut String);
    /// True for a missing value: a field without one is left out.
    fn none(&self) -> bool {
        false
    }
    /// The digits, for a number: a list of only numbers is written in rows.
    fn number(&self) -> Option<String> {
        None
    }
}

/// The value's lines, each ended by a line feed.
pub fn lines(value: &(impl Say + ?Sized)) -> String {
    let mut out = String::new();
    value.say("", &mut out);
    out
}

/// Writes one line: a path and its value.
pub fn put(at: &str, what: impl Display, out: &mut String) {
    let _ = writeln!(out, "{} = {what}", if at.is_empty() { "." } else { at });
}

/// Text in quotes, with `"`, `\` and control characters escaped.
pub fn quoted(text: &str) -> String {
    let mut out = String::from("\"");
    for c in text.chars() {
        match c {
            '"' | '\\' => out.extend(['\\', c]),
            '\n' => out.push_str("\\n"),
            '\0'..='\x1f' | '\x7f' => {
                let _ = write!(out, "\\x{:02x}", c as u32);
            }
            _ => out.push(c),
        }
    }
    out.push('"');
    out
}

/// A field's name as it is written: `healthWord` is `health_word`. For the keys of a map.
pub fn name(key: &str) -> String {
    let field = key.starts_with(|c: char| c.is_ascii_lowercase()) && key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
    let mut out = String::new();
    for c in key.chars() {
        if field && c.is_ascii_uppercase() {
            out.push('_');
            out.push(c.to_ascii_lowercase());
        } else {
            out.push(c);
        }
    }
    out
}

/// Writes named values, sorted by the bytes of their names, without the missing ones.
pub fn named(mut all: Vec<(String, &dyn Say)>, at: &str, out: &mut String) {
    all.retain(|(_, v)| !v.none());
    if all.is_empty() {
        put(at, "{}", out);
    }
    all.sort_by(|a, b| a.0.cmp(&b.0));
    for (key, v) in all {
        let field = key.starts_with(|c: char| c.is_ascii_lowercase())
            && key.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_');
        let step = if field { format!("{at}.{key}") } else { format!("{at}[{}]", quoted(&key)) };
        v.say(&step, out);
    }
}

fn list<'a>(items: impl ExactSizeIterator<Item = &'a dyn Say> + Clone, at: &str, out: &mut String) {
    let count = items.len();
    if count == 0 {
        return put(at, "[]", out);
    }
    match items.clone().map(|v| v.number()).collect::<Option<Vec<_>>>() {
        Some(digits) if count <= ROW => put(at, format_args!("[{}]", digits.join(" ")), out),
        Some(digits) => {
            for (n, row) in digits.chunks(ROW).enumerate() {
                put(&format!("{at}[{}..]", n * ROW), format_args!("[{}]", row.join(" ")), out);
            }
        }
        None => {
            for (i, v) in items.enumerate() {
                v.say(&format!("{at}[{i}]"), out);
            }
        }
    }
}

macro_rules! whole {
    ($($t:ty)*) => {$(impl Say for $t {
        fn say(&self, at: &str, out: &mut String) { put(at, self, out) }
        fn number(&self) -> Option<String> { Some(self.to_string()) }
    })*};
}
whole!(u8 i8 u16 i16 u32 i32 u64 i64 usize isize);

impl Say for f64 {
    fn say(&self, at: &str, out: &mut String) {
        put(at, self.number().unwrap_or_default(), out)
    }
    fn number(&self) -> Option<String> {
        Some(if self.is_nan() { "nan".into() } else if *self == 0.0 { "0".into() } else { self.to_string() })
    }
}
impl Say for bool {
    fn say(&self, at: &str, out: &mut String) {
        put(at, self, out)
    }
}
/// The type of a value that is always missing, such as the entries of a list that is always empty.
impl Say for () {
    fn say(&self, at: &str, out: &mut String) {
        put(at, "none", out)
    }
    fn none(&self) -> bool {
        true
    }
}
impl Say for str {
    fn say(&self, at: &str, out: &mut String) {
        put(at, quoted(self), out)
    }
}
impl Say for String {
    fn say(&self, at: &str, out: &mut String) {
        self.as_str().say(at, out)
    }
}
impl<T: Say + ?Sized> Say for &T {
    fn say(&self, at: &str, out: &mut String) {
        (**self).say(at, out)
    }
    fn none(&self) -> bool {
        (**self).none()
    }
    fn number(&self) -> Option<String> {
        (**self).number()
    }
}
impl<T: Say + ?Sized> Say for Box<T> {
    fn say(&self, at: &str, out: &mut String) {
        (**self).say(at, out)
    }
    fn none(&self) -> bool {
        (**self).none()
    }
    fn number(&self) -> Option<String> {
        (**self).number()
    }
}
impl<T: Say + ?Sized> Say for Rc<T> {
    fn say(&self, at: &str, out: &mut String) {
        (**self).say(at, out)
    }
    fn none(&self) -> bool {
        (**self).none()
    }
    fn number(&self) -> Option<String> {
        (**self).number()
    }
}
impl<T: Say> Say for Option<T> {
    fn say(&self, at: &str, out: &mut String) {
        match self {
            Some(v) => v.say(at, out),
            None => put(at, "none", out),
        }
    }
    fn none(&self) -> bool {
        self.as_ref().is_none_or(Say::none)
    }
    fn number(&self) -> Option<String> {
        self.as_ref().and_then(Say::number)
    }
}
impl<T: Say> Say for [T] {
    fn say(&self, at: &str, out: &mut String) {
        list(self.iter().map(|v| v as &dyn Say), at, out)
    }
}
impl<T: Say, const N: usize> Say for [T; N] {
    fn say(&self, at: &str, out: &mut String) {
        self.as_slice().say(at, out)
    }
}
macro_rules! tuple {
    ($($t:ident $n:tt)*) => {impl<$($t: Say),*> Say for ($($t,)*) {
        fn say(&self, at: &str, out: &mut String) { list([$(&self.$n as &dyn Say),*].into_iter(), at, out) }
    }};
}
tuple!(A 0 B 1);
tuple!(A 0 B 1 C 2);
tuple!(A 0 B 1 C 2 D 3);
tuple!(A 0 B 1 C 2 D 3 E 4);
tuple!(A 0 B 1 C 2 D 3 E 4 F 5);
tuple!(A 0 B 1 C 2 D 3 E 4 F 5 G 6);
tuple!(A 0 B 1 C 2 D 3 E 4 F 5 G 6 H 7);

impl<T: Say> Say for Vec<T> {
    fn say(&self, at: &str, out: &mut String) {
        self.as_slice().say(at, out)
    }
}
impl<T: Say> Say for BTreeSet<T> {
    fn say(&self, at: &str, out: &mut String) {
        list(self.iter().map(|v| v as &dyn Say), at, out)
    }
}
impl<K: Display, V: Say> Say for BTreeMap<K, V> {
    fn say(&self, at: &str, out: &mut String) {
        named(self.iter().map(|(k, v)| (name(&k.to_string()), v as &dyn Say)).collect(), at, out)
    }
}
impl<K: Display, V: Say> Say for HashMap<K, V> {
    fn say(&self, at: &str, out: &mut String) {
        named(self.iter().map(|(k, v)| (name(&k.to_string()), v as &dyn Say)).collect(), at, out)
    }
}

/// Implements `Say` for a struct with the fields named here. The names must be the TypeScript ones in snake case
/// (`r#type` for a Rust keyword).
#[macro_export]
macro_rules! fields {
    ($t:ty { $($field:ident),* $(,)? }) => {
        impl $crate::Say for $t {
            fn say(&self, at: &str, out: &mut String) {
                $crate::named(vec![$((stringify!($field).trim_start_matches("r#").to_string(), &self.$field as &dyn $crate::Say)),*], at, out)
            }
        }
    };
}

/// CRC-32, as in a ZIP file, for work RAM and pictures.
pub fn crc32(bytes: &[u8]) -> u32 {
    !bytes.iter().fold(!0, |sum, &b| CRC[(sum as u8 ^ b) as usize] ^ sum >> 8)
}

static CRC: [u32; 256] = {
    let mut table = [0; 256];
    let mut n = 0;
    while n < 256 * 8 {
        let sum = if n % 8 == 0 { n as u32 / 8 } else { table[n / 8] };
        table[n / 8] = sum >> 1 ^ (0xedb8_8320 & (sum & 1).wrapping_neg());
        n += 1;
    }
    table
};

#[cfg(test)]
mod tests {
    use super::*;

    struct View {
        r#type: u8,
        stage_name: &'static str,
        none: Option<u8>,
        foes: Vec<bool>,
        bars: [f64; 2],
        mixed: Vec<Option<bool>>,
        keys: BTreeMap<&'static str, i32>,
    }
    fields!(View { r#type, stage_name, none, foes, bars, mixed, keys });

    #[test]
    fn a_view_is_written_as_the_judge_writes_it() {
        let view = View {
            r#type: 2,
            stage_name: "a\"\\\n\u{1}é",
            none: None,
            foes: vec![],
            bars: [1.0, 2.5],
            mixed: vec![None, Some(true)],
            keys: BTreeMap::from([("US-1", 1), ("superHero", -2)]),
        };
        assert_eq!(
            lines(&view),
            concat!(
                ".bars = [1 2.5]\n.foes = []\n.keys[\"US-1\"] = 1\n.keys.super_hero = -2\n",
                ".mixed[0] = none\n.mixed[1] = true\n.stage_name = \"a\\\"\\\\\\n\\x01é\"\n.type = 2\n"
            )
        );
        assert_eq!(lines(&None::<u8>), ". = none\n");
        assert!(lines(&vec![0u8; 65]).ends_with("[64..] = [0]\n"));
        assert_eq!([1e21, 1.5e-7, -0.0, f64::INFINITY].map(|n| n.number().unwrap()), ["1000000000000000000000", "0.00000015", "0", "inf"]);
        assert_eq!(crc32(b"123456789"), 0xcbf4_3926);
    }
}
