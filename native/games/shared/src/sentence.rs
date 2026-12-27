// SPDX-License-Identifier: GPL-3.0-only
//! Sentence case for the text of a game whose font has capitals only.
//!
//! The first letter of each sentence is a capital and the rest is lower case, except for: "I"; names the caller knows;
//! anything with a digit in it ("123,45", "4X"), but ordinal endings go lower ("12th"); Roman numerals of two letters or
//! more; a compass letter before a number ("N 12"); initials with points ("M.U."), which do not end a sentence either. A
//! number at the start of a sentence leaves the capital to the word after it. Text that holds a lower-case letter already
//! comes back unchanged.

/// Abbreviations that do not end a sentence.
const ABBREVIATIONS: [(&str, &str); 12] = [
    ("MR", "Mr"),
    ("MRS", "Mrs"),
    ("DR", "Dr"),
    ("ST", "St"),
    ("MT", "Mt"),
    ("VS", "vs"),
    ("CAPT", "Capt"),
    ("LT", "Lt"),
    ("CMDR", "Cmdr"),
    ("SGT", "Sgt"),
    ("E.G", "e.g"),
    ("I.E", "i.e"),
];
const OPEN_QUOTES: &str = "\"“‘«";
const CLOSE_QUOTES: &str = "\"”’'»)";

fn is_apostrophe(c: char) -> bool {
    c == '\'' || c == '’'
}

/// II to XXXIX.
fn is_roman(word: &str) -> bool {
    let tens = word.trim_start_matches('X');
    let units = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];
    word.len() >= 2 && word.len() - tens.len() <= 3 && units.contains(&tens)
}

fn capital(word: &str) -> String {
    let mut chars = word.chars();
    chars.next().map_or(String::new(), |c| c.to_uppercase().chain(chars).collect())
}

/// Letters with points between them, as in "M.U.": the word without the last point.
fn is_initials(word: &str) -> bool {
    word.contains('.') && word.split('.').all(|part| part.len() == 1 && part.chars().all(|c| c.is_ascii_alphabetic()))
}

fn abbreviation(word: &str) -> Option<&'static str> {
    ABBREVIATIONS.iter().find(|a| a.0.eq_ignore_ascii_case(word)).map(|a| a.1)
}

/// The words of a text, each a range of its bytes: letters and digits, with apostrophes and inner points inside.
fn words(text: &str) -> Vec<std::ops::Range<usize>> {
    let mut out: Vec<std::ops::Range<usize>> = Vec::new();
    // The end of the last word and the one mark after it that may belong inside.
    let mut open: Option<(usize, bool)> = None;
    for (at, c) in text.char_indices() {
        if c.is_ascii_alphanumeric() {
            match (open, out.last_mut()) {
                (Some(_), Some(last)) => last.end = at + 1,
                _ => out.push(at..at + 1),
            }
            open = Some((at + 1, false));
        } else {
            open = open.filter(|o| !o.1 && (is_apostrophe(c) || c == '.')).map(|o| (o.0, true));
        }
    }
    out
}

/// A name in capitals with a capital to each word: "STAR RIDER" as "Star Rider", "NOVA II" as "Nova II".
pub fn title_case(name: &str) -> String {
    let lower: Vec<char> = name.to_lowercase().chars().collect();
    let mut out = String::new();
    let mut at = 0;
    while at < lower.len() {
        let c = lower[at];
        let starts = at == 0 || lower[at - 1].is_whitespace() || matches!(lower[at - 1], '-' | '.');
        if !(starts && c.is_ascii_lowercase()) {
            out.push(c);
            at += 1;
            continue;
        }
        let end = (at..lower.len()).find(|&n| !lower[n].is_ascii_lowercase()).unwrap_or(lower.len());
        let word: String = lower[at..end].iter().collect();
        let upper = word.to_ascii_uppercase();
        out += &if is_roman(&upper) { upper } else { capital(&word) };
        at = end;
        // A capital after an apostrophe where one letter other than I stands before it: "O'Brien", not "Kirk's".
        if word.len() == 1 && word != "i" && lower.get(at).is_some_and(|&c| is_apostrophe(c)) {
            if let Some(next) = lower.get(at + 1).filter(|c| c.is_ascii_lowercase()) {
                out.push(lower[at]);
                out.push(next.to_ascii_uppercase());
                at += 2;
            }
        }
    }
    out
}

struct Name {
    /// In capitals, with what lies between them, and the words as they are to be shown.
    words: Vec<String>,
    gaps: Vec<String>,
    form: Vec<String>,
}

/// The longest first.
fn names_of<S: AsRef<str>>(names: &[S]) -> Vec<Name> {
    let mut seen: Vec<(String, String)> = Vec::new();
    for raw in names {
        let name = raw.as_ref().split_whitespace().collect::<Vec<_>>().join(" ");
        if !name.contains(|c: char| c.is_ascii_alphabetic()) {
            continue;
        }
        let (key, own) = (name.to_uppercase(), name.contains(|c: char| c.is_ascii_lowercase()));
        let form = if own { name } else { title_case(&name) };
        match seen.iter_mut().find(|s| s.0 == key) {
            Some(known) if own => known.1 = form,
            Some(_) => {}
            None => seen.push((key, form)),
        }
    }
    let split = |text: &str| -> Vec<String> { words(text).into_iter().map(|w| text[w].to_string()).collect() };
    let mut out: Vec<Name> = seen
        .iter()
        .map(|(key, form)| {
            let at = words(key);
            let gaps = at.windows(2).map(|w| key[w[0].end..w[1].start].to_string()).collect();
            Name { words: split(key), gaps, form: split(form) }
        })
        .filter(|n| !n.words.is_empty() && n.words.len() == n.form.len())
        .collect();
    out.sort_by_key(|n| std::cmp::Reverse(n.words.len()));
    out
}

/// Whether the text between two words ends a sentence: a stop, any closing quotes, then white space.
fn ends_sentence(between: &str, before: &str) -> bool {
    let t = between.trim_end();
    if t.len() == between.len() {
        return false;
    }
    let t = t.trim_end_matches(|c| CLOSE_QUOTES.contains(c));
    match t.chars().next_back() {
        Some('.') => !t.ends_with("..") && !(t.len() == 1 && (abbreviation(before).is_some() || is_initials(before))),
        Some('!' | '?') => true,
        _ => false,
    }
}

/// The text in sentence case. `names` are the proper nouns to keep, each in the form to show, or in capitals to be shown with
/// a capital first letter.
pub fn sentence_case<S: AsRef<str>>(text: &str, names: &[S]) -> String {
    if text.contains(|c: char| c.is_ascii_lowercase()) || !text.contains(|c: char| c.is_ascii_uppercase()) {
        return text.to_string();
    }
    let names = names_of(names);
    let all = words(text);
    let mut out = String::new();
    let (mut pos, mut start, mut i) = (0, true, 0);
    while i < all.len() {
        let between = &text[pos..all[i].start];
        start |= i > 0 && ends_sentence(between, &text[all[i - 1].clone()]);
        let mut before = between.chars().rev();
        if before.next().is_some_and(|c| OPEN_QUOTES.contains(c)) {
            start |= i == 0 || before.next().is_none_or(|c| c.is_whitespace() || c == '(');
        }
        out += between;
        if let Some((name, count)) = names.iter().find_map(|n| fits(n, text, &all[i..]).then_some((n, n.words.len()))) {
            for (n, at) in all[i..i + count].iter().enumerate() {
                if n > 0 {
                    out += &name.gaps[n - 1];
                }
                out += &name.form[n];
                out += &text[at.clone()][name.words[n].len()..].to_lowercase();
            }
            i += count;
            pos = all[i - 1].end;
            start = false;
            continue;
        }
        let word = &text[all[i].clone()];
        let next = all.get(i + 1).filter(|next| &text[all[i].end..next.start] == " ").map_or("", |next| &text[next.clone()]);
        out += &case_word(word, start, next);
        pos = all[i].end;
        let is_number = word.chars().all(|c| c.is_ascii_digit() || c == '.');
        let is_date = word.chars().all(|c| c.is_ascii_digit()) && text[pos..].starts_with('-');
        start &= is_number || is_date;
        i += 1;
    }
    out + &text[pos..]
}

/// Whether the words at `at` are this name, with the same marks between them. The last may end in 's.
fn fits(name: &Name, text: &str, at: &[std::ops::Range<usize>]) -> bool {
    let count = name.words.len();
    at.len() >= count
        && (0..count).all(|n| {
            let word = text[at[n].clone()].to_uppercase();
            let bare = word.strip_suffix('S').unwrap_or(&word);
            let bare = if bare.ends_with(is_apostrophe) { bare.trim_end_matches(is_apostrophe) } else { &word };
            let same = word == name.words[n] || n == count - 1 && bare == name.words[n];
            same && (n == 0 || text[at[n - 1].end..at[n].start] == name.gaps[n - 1])
        })
}

/// A word that is not a known name.
fn case_word(word: &str, start: bool, next: &str) -> String {
    let (upper, lower) = (word.to_uppercase(), word.to_lowercase());
    let after_i = upper.strip_prefix('I').map(|rest| rest.trim_start_matches(is_apostrophe));
    if after_i.is_some_and(|rest| upper.len() == 1 || rest.len() < upper.len() - 1 && ["M", "LL", "VE", "D"].contains(&rest)) {
        return "I".to_string() + &lower[1..];
    }
    let digits = upper.trim_start_matches(|c: char| c.is_ascii_digit());
    if digits.len() < upper.len() && ["ST", "ND", "RD", "TH"].contains(&digits) {
        return lower;
    }
    if word.contains(|c: char| c.is_ascii_digit()) {
        return word.to_string();
    }
    let known = abbreviation(word);
    if is_initials(word) && known.is_none() || is_roman(&upper) {
        return upper;
    }
    if ["N", "S", "E", "W"].contains(&&upper[..]) && next.starts_with(|c: char| c.is_ascii_digit()) {
        return upper;
    }
    let lower = known.map_or(lower, String::from);
    if start { capital(&lower) } else { lower }
}

/// Opens an item of a numbered list: "1. ", "2) ".
fn is_item(line: &str) -> bool {
    let line = line.trim_start();
    let rest = line.trim_start_matches(|c: char| c.is_ascii_digit());
    let after = rest.strip_prefix(['.', ')']).unwrap_or("");
    (1..=2).contains(&(line.len() - rest.len())) && after.starts_with(char::is_whitespace) && !after.trim().is_empty()
}

/// The lines of one message joined into paragraphs: each item of a numbered list begins a new one.
pub fn paragraphs<S: AsRef<str>>(lines: &[S]) -> Vec<String> {
    let lines: Vec<&str> = lines.iter().map(AsRef::as_ref).collect();
    if lines.iter().filter(|l| is_item(l)).count() < 2 {
        return vec![lines.join(" ")];
    }
    let mut out: Vec<Vec<&str>> = Vec::new();
    for line in lines {
        match out.last_mut().filter(|_| !is_item(line)) {
            Some(now) => now.push(line.trim()),
            None => out.push(vec![line.trim()]),
        }
    }
    out.into_iter().map(|part| part.join(" ")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn capitals_become_sentences() {
        let case = |text| sentence_case(text, &["KIRK", "Star Rider", "INTERSTEL"]);
        assert_eq!(case("I'LL MEET KIRK'S CREW AT 123,45. BRING 12TH M.U. NOTES."), "I'll meet Kirk's crew at 123,45. Bring 12th M.U. notes.");
        assert_eq!(case("12 MEN OF THE STAR RIDER. N 12 X 3 E... GO ON, MR. SMITH"), "12 Men of the Star Rider. N 12 x 3 e... go on, Mr. smith");
        assert_eq!(case("HE SAID \"COME IN.\" THEN II LEFT"), "He said \"Come in.\" Then II left");
        assert_eq!(case("Left as it is"), "Left as it is");
        assert_eq!(["O'BRIEN DON'T", "U.S.S. KIRK'S", "NOVA-II"].map(title_case), ["O'Brien Don't", "U.S.S. Kirk's", "Nova-II"]);
        assert_eq!(paragraphs(&["TO DO:", "1. LAND", " NOW", "2. GO"]), ["TO DO:", "1. LAND NOW", "2. GO"]);
        assert_eq!(paragraphs(&["1. LAND", "NOW"]), ["1. LAND NOW"]);
    }
}
