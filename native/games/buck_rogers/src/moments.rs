// SPDX-License-Identifier: GPL-3.0-only
//! The moments of a stretch of play, as the record keeps them: nine letters for every change, two for the frames since
//! the one before, four for what happened, three for how the team came to stand where it waits.

const LETTERS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
pub const WIDE: usize = 9;
/// The most frames one entry can tell of.
const FAR: i64 = 4095;

fn value(letter: u8) -> i64 {
    LETTERS.iter().position(|&l| l == letter).unwrap_or(0) as i64
}

fn letters(n: u32, count: u32) -> String {
    (0..count).rev().map(|i| LETTERS[(n >> (6 * i) & 63) as usize] as char).collect()
}

fn short(text: &str, count: u32) -> String {
    let h = shared::fnv(text.bytes());
    letters(h ^ h >> 15, count)
}

fn base_36(mut n: u32) -> String {
    let mut out = Vec::new();
    while n > 0 || out.is_empty() {
        out.push(char::from_digit(n % 36, 36).unwrap_or('0'));
        n /= 36;
    }
    out.iter().rev().collect()
}

/// Which moment of play the machine is at: a sum over what changes with all that happens, and, while the game waits for
/// a step, one over how the team came there.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Moment {
    pub what: u32,
    pub how: Option<u32>,
}

impl Moment {
    /// Seven letters that stand for it.
    pub fn word(&self) -> String {
        let how = match self.how.map(|how| short(&base_36(how), 3)) {
            None => "AAA".into(),
            Some(how) if how == "AAA" => "AAB".into(),
            Some(how) => how,
        };
        short(&base_36(self.what), 4) + &how
    }
}

/// A word without its last part, which says how the team came to stand where it stands.
pub fn roughly(word: &str) -> &str {
    &word[..4]
}

/// An entry, and before it as many more as it takes to tell of a long time.
pub fn entry(mut frames: i64, word: &str, old: &str) -> String {
    let mut out = String::new();
    while frames > FAR {
        out += &letters(FAR as u32, 2);
        out += if old.is_empty() { word } else { old };
        frames -= FAR;
    }
    out + &letters(frames.max(0) as u32, 2) + word
}

/// Each entry with its frame, counted from `from`.
fn entries(moments: &str, from: i64) -> impl Iterator<Item = (i64, &str)> {
    let mut at = from;
    (0..moments.len() / WIDE).map(move |i| {
        let one = &moments[i * WIDE..][..WIDE];
        let gap = one.as_bytes();
        at += value(gap[0]) * 64 + value(gap[1]);
        (at, &one[2..])
    })
}

/// The frame of the last of them.
pub fn last_told(moments: &str, from: i64) -> i64 {
    entries(moments, from).last().map_or(from, |e| e.0)
}

/// The moment in a frame, the one before that frame, and the first change after it; none for what is not known.
#[derive(Default)]
pub struct Around<'a> {
    pub now: Option<&'a str>,
    pub before: Option<&'a str>,
    pub next: Option<(i64, &'a str)>,
}

pub fn around(moments: &str, from: i64, frame: i64) -> Around<'_> {
    let mut out = Around::default();
    for (at, word) in entries(moments, from) {
        if at > frame {
            out.next = Some((at, word));
            break;
        }
        out.now = Some(word);
        if at < frame {
            out.before = Some(word);
        }
    }
    out
}

/// Those after a frame, counted from that frame.
pub fn after(moments: &str, from: i64, frame: i64) -> String {
    let mut old = "";
    for (i, (at, word)) in entries(moments, from).enumerate() {
        if at > frame {
            return entry(at - frame, word, old) + &moments[(i + 1) * WIDE..];
        }
        old = word;
    }
    String::new()
}

/// Without the first `count` letters, and from when the rest counts. The moment that lasted until the first one left is
/// known still.
pub fn without(moments: &str, from: i64, count: usize) -> (i64, String) {
    (last_told(&moments[..count], from), letters(0, 2) + &moments[count - WIDE + 2..])
}

pub fn is_whole(moments: &str) -> bool {
    moments.len() % WIDE == 0 && moments.bytes().all(|b| LETTERS.contains(&b))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moments_are_found_by_their_frame() {
        let words = ["aaaaaaa", "bbbbbbb", "ccccccc"];
        let all = entry(5, words[0], "") + &entry(5000, words[1], words[0]) + &entry(1, words[2], words[1]);
        assert_eq!(all.len(), WIDE * 4);
        assert_eq!(last_told(&all, 100), 5106);
        let at = around(&all, 100, 5105);
        assert_eq!((at.now, at.before, at.next), (Some(words[1]), Some(words[0]), Some((5106, words[2]))));
        let rest = after(&all, 100, 300);
        assert_eq!((last_told(&rest, 300), around(&rest, 300, 5105).now), (5106, Some(words[1])));
        let (from, left) = without(&all, 100, WIDE * 3);
        assert_eq!((from, around(&left, from, 5105).now, last_told(&left, from)), (5105, Some(words[1]), 5106));
    }

    #[test]
    fn a_word_has_seven_letters() {
        let still = Moment { what: 123456789, how: None }.word();
        assert!(still.len() == 7 && still.ends_with("AAA"));
        assert_ne!(Moment { what: 123456789, how: Some(1) }.word(), still);
        assert_eq!(base_36(35 * 36 + 10), "za");
    }
}
