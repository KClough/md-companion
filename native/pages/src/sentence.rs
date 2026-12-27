// SPDX-License-Identifier: GPL-3.0-only
//! Text from a game whose letters are all capitals, put in sentence case. Kept as they are: a word with a digit, a Roman
//! numeral of two letters or more, a compass letter before a number, initials with points, and "I". A number at the start
//! of a sentence leaves the capital to the word after it.

/// Abbreviations, which do not end a sentence, as they are shown.
const SHORT: &[&str] = &["Mr", "Mrs", "Dr", "St", "Mt", "vs", "Capt", "Lt", "Cmdr", "Sgt", "e.g", "i.e"];

fn is_mark(c: char) -> bool {
    matches!(c, '\'' | '’' | '.')
}

/// The byte ranges of the words: letters and digits, with single apostrophes and points inside them.
fn words(text: &str) -> Vec<(usize, usize)> {
    let mut out: Vec<(usize, usize)> = Vec::new();
    let mut last = ' ';
    for (at, c) in text.char_indices() {
        if c.is_ascii_alphanumeric() {
            match out.last_mut().filter(|w| w.1 == at || is_mark(last) && w.1 + last.len_utf8() == at) {
                Some(word) => word.1 = at + 1,
                None => out.push((at, at + 1)),
            }
        }
        last = c;
    }
    out
}

/// Letters with points between them, such as "U.S".
fn is_initials(word: &str) -> bool {
    word.len() > 2 && word.split('.').all(|w| w.len() == 1 && w.as_bytes()[0].is_ascii_alphabetic())
}

fn is_roman(word: &str) -> bool {
    let tens = word.len() - word.trim_start_matches('X').len();
    let ones = &word[tens.min(3)..];
    word.len() > 1 && matches!(ones, "" | "I" | "II" | "III" | "IV" | "V" | "VI" | "VII" | "VIII" | "IX")
}

/// Whether what stands between two words ends a sentence: a stop, closing quotes, then a space.
fn ends(between: &str, before: &str) -> bool {
    let body = between.trim_end();
    if body.len() == between.len() {
        return false;
    }
    let body = body.trim_end_matches(['"', '”', '’', '\'', '»', ')']);
    match body.chars().last() {
        Some('!' | '?') => true,
        Some('.') if body.ends_with("..") => false,
        Some('.') => body.len() > 1 || !(SHORT.iter().any(|s| s.eq_ignore_ascii_case(before)) || is_initials(before)),
        _ => false,
    }
}

fn word_case(word: &str, start: bool, next: &str) -> String {
    let first = |on: bool, word: &str| if on { word[..1].to_ascii_uppercase() + &word[1..] } else { word.into() };
    let lower = word.to_ascii_lowercase();
    let digits = word.len() - word.trim_start_matches(|c: char| c.is_ascii_digit()).len();
    let short = SHORT.iter().find(|s| s.eq_ignore_ascii_case(word));
    if matches!(&lower.replace('’', "'")[..], "i" | "i'm" | "i'll" | "i've" | "i'd") {
        return first(true, &lower);
    }
    if digits > 0 && matches!(&word[digits..], "ST" | "ND" | "RD" | "TH") {
        return lower;
    }
    let compass = matches!(word, "N" | "S" | "E" | "W") && next.starts_with(|c: char| c.is_ascii_digit());
    if word.bytes().any(|b| b.is_ascii_digit()) || short.is_none() && is_initials(word) || is_roman(word) || compass {
        return word.into();
    }
    first(start, short.unwrap_or(&&lower[..]))
}

/// The text in sentence case; one with a small letter in it stays as it is.
pub fn case(text: &str) -> String {
    if text.bytes().any(|b| b.is_ascii_lowercase()) {
        return text.into();
    }
    let all = words(text);
    let mut out = String::with_capacity(text.len());
    let (mut done, mut start) = (0, true);
    for (i, &(from, to)) in all.iter().enumerate() {
        let (word, between) = (&text[from..to], &text[done..from]);
        start |= i > 0 && ends(between, &text[all[i - 1].0..all[i - 1].1]);
        // An opening quote before the word begins a sentence too.
        let quote = between.strip_suffix(['"', '“', '‘', '«']);
        start |= quote.is_some_and(|before| i == 0 || before.is_empty() || before.ends_with([' ', '\n', '(']));
        out += between;
        let next = all.get(i + 1).filter(|n| &text[to..n.0] == " ").map_or("", |n| &text[n.0..n.1]);
        out += &word_case(word, start, next);
        start &= word.bytes().all(|b| b.is_ascii_digit() || b == b'.');
        done = to;
    }
    out + &text[done..]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn capitals_become_sentences() {
        let cases = [
            ("GO TO THE U.N. BASE. I'LL WAIT... THERE.", "Go to the U.N. base. I'll wait... there."),
            ("1. FIND MR. KIRK II ON THE 12TH, N 12.", "1. Find Mr. kirk II on the 12th, N 12."),
            ("HE SAID, \"COME IN.\" THEN HE LEFT", "He said, \"Come in.\" Then he left"),
            ("XIX MIX VI 123,45 M3!", "XIX mix VI 123,45 M3!"),
            ("Mixed STAYS", "Mixed STAYS"),
        ];
        for (from, to) in cases {
            assert_eq!(case(from), to);
        }
    }
}
