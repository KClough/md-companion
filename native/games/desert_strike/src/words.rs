// SPDX-License-Identifier: GPL-3.0-only
//! The games' capitals put in plain case, which is easier to read and takes less room.

const INITIALS: &[&str] = &["AAA", "VDA", "ZSU", "ATV", "M48", "U.N.", "HQ", "MLRS"];
/// Those that may have an "S" or "'S" after them.
const MANY: &[&str] = &["MIA", "POW", "DL"];

fn is_initials(word: &str) -> bool {
    let one = word.strip_suffix('S').unwrap_or(word);
    let one = one.strip_suffix('\'').unwrap_or(one);
    INITIALS.contains(&word) || MANY.contains(&one)
}

pub fn capital(words: &str) -> String {
    let mut letters = words.chars();
    letters.next().map_or(String::new(), |first| first.to_ascii_uppercase().to_string() + letters.as_str())
}

fn has_small(words: &str) -> bool {
    words.bytes().any(|b| b.is_ascii_lowercase())
}

/// A name: "RADAR SITES" becomes "Radar sites". Initials, words with a digit and names in mixed case stay.
pub fn plain_name(name: &str) -> String {
    if has_small(name) {
        return name.into();
    }
    // Letters spaced out ("H A R V") are initials too.
    if name.len() > 2 && name.split(' ').all(|w| w.len() == 1 && w.as_bytes()[0].is_ascii_alphanumeric()) {
        return name.replace(' ', "");
    }
    let word = |w: &str| {
        if is_initials(w) {
            w.strip_suffix("'S").map_or(w.into(), |one| format!("{one}'s"))
        } else if w.bytes().any(|b| b.is_ascii_digit()) {
            w.into()
        } else {
            w.to_ascii_lowercase()
        }
    };
    capital(&name.split(' ').map(word).collect::<Vec<_>>().join(" "))
}

/// A word or two: "IN DANGER" becomes "In danger".
pub fn plain_words(words: &str) -> String {
    if has_small(words) { words.into() } else { capital(&words.to_ascii_lowercase()) }
}

/// A briefing in sentence case, without its number at the start. The cartridge has some in capitals, some in mixed case and
/// some with no capital where a sentence starts.
pub fn brief(words: &str) -> String {
    let digits = words.len() - words.trim_start_matches(|c: char| c.is_ascii_digit()).len();
    let body = words[digits..].strip_prefix('.').filter(|_| digits > 0).map_or(words, str::trim_start);
    let cased = if has_small(body) { body.into() } else { mdpages::sentence::case(body) };
    // Whether the next letter begins a sentence, and whether one has just ended.
    let (mut begins, mut ended) = (true, false);
    let capital = |c: char| {
        let shown = if begins { c.to_ascii_uppercase() } else { c };
        begins = c.is_whitespace() && (ended || begins);
        ended = matches!(c, '.' | '!' | '?');
        shown
    };
    cased.chars().map(capital).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_and_briefings() {
        let names = ["RADAR SITES", "H A R V", "MIA'S", "F-15 PARTS", "VDA", "Oil pipe"].map(plain_name);
        assert_eq!(names, ["Radar sites", "HARV", "MIA's", "F-15 parts", "VDA", "Oil pipe"]);
        assert_eq!(brief("4. FIND HIM! LAND.  THEN GO."), "Find him! Land.  Then go.");
        assert_eq!(brief("Find him! he is IN HQ."), "Find him! He is IN HQ.");
    }
}
