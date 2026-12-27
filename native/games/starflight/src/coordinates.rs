// SPDX-License-Identifier: GPL-3.0-only
//! Finds the places that a message names.
//!
//! A place on the galaxy's map is written "x,y". It stands alone, not inside a longer run of numbers, and is no amount: no unit
//! or currency in the three words after it, no word of a price in the three before it, unless a word for a place stands right
//! before it. A pair broken over two lines after its comma needs a strong word for a place, because a comma at the end of a
//! line mostly belongs to a list. A place on a planet is written "12N X 34E"; that and a planet's number go to the nearest pair
//! of the same sentence.

use crate::point::{at, Point};
use shared::hash_bytes;

/// Degrees, north and east positive.
#[derive(Clone, Debug, PartialEq)]
pub struct Site {
    pub lat: i32,
    pub lon: i32,
    /// As written.
    pub text: String,
}
say::fields!(Site { lat, lon, text });

impl Site {
    /// As a cell of the planet's map, in which landings are kept.
    pub fn cell(&self) -> (f64, f64) {
        ((self.lon + 180) as f64 / 360.0 * 128.0 - 0.5, (90 - self.lat) as f64 / 180.0 * 64.0 - 0.5)
    }

    /// Within three cells each way. The map goes round from east to west.
    pub fn is_near(&self, landed: Point) -> bool {
        let (x, y) = self.cell();
        let across = (x - landed.x as f64).abs();
        across.min(128.0 - across) <= 3.0 && (y - landed.y as f64).abs() <= 3.0
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Find {
    /// None for a place on a planet that no pair stands beside.
    pub system: Option<Point>,
    pub planet: Option<i32>,
    pub site: Option<Site>,
    pub text: String,
    /// The line it begins on, and its sentence.
    pub line: usize,
    pub sentence: String,
}

impl Find {
    /// What names a lead: the place, and the message that told of it.
    pub fn id(&self, message: &str) -> String {
        match (self.system, &self.site) {
            (Some(p), _) => format!("g:{}@{message}", p.key()),
            (None, Some(s)) => format!("s:{},{}@{message}", s.lat, s.lon),
            _ => message.into(),
        }
    }
}

pub fn hash(text: &str) -> String {
    hash_bytes(text.bytes())
}

/// The last word before a pair; the first ten are the strong ones.
const PLACE_WORDS: [&str; 14] = [
    "COORDINATES", "COORDINATE", "COORDS", "COORD", "SYSTEM", "STAR", "SECTOR", "LOCATION", "POSITION", "AT", "NEAR", "TO", "OF", "IN",
];
const STRONG: usize = 10;
const UNITS: &[&str] = &[
    "MU", "MUS", "MONETARY", "CREDIT", "CREDITS", "DOLLARS", "UNITS", "UNIT", "TONS", "TON", "TONNES", "KG", "KILOGRAMS", "GRAMS",
    "METERS", "METRES", "KILOMETERS", "KILOMETRES", "KM", "CUBIC", "M3", "LITERS", "LITRES", "PERCENT", "PCT", "YEARS", "YEAR", "DAYS",
    "DAY", "HOURS", "HOUR", "MINUTES", "SECONDS", "PIECES", "ITEMS", "PEOPLE", "CREW",
];
const PRICES: &[&str] = &[
    "PRICE", "PRICES", "PRICED", "COST", "COSTS", "PAY", "PAYS", "PAID", "FEE", "FEES", "SUM", "BALANCE", "TOTAL", "WORTH", "VALUE",
    "VALUED", "BUY", "BUYS", "SELL", "SELLS", "SOLD", "OFFER", "OFFERS", "BID", "CHARGE", "CHARGES", "REWARD", "BOUNTY", "FINE", "DEBT",
    "OWE", "OWES",
];
const ORDINALS: [&str; 10] = ["FIRST", "SECOND", "THIRD", "FOURTH", "FIFTH", "SIXTH", "SEVENTH", "EIGHTH", "NINTH", "TENTH"];
/// How far from a pair its words are looked for.
const NEAR: usize = 80;

pub fn tidy(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn bare(word: &str) -> String {
    word.chars().filter(char::is_ascii_alphanumeric).collect()
}

struct Text {
    /// In capitals, one byte a character.
    text: String,
    sentences: Vec<std::ops::Range<usize>>,
}

struct Pair {
    system: Point,
    from: usize,
}

impl Text {
    fn new(lines: &[&str]) -> Text {
        let text: String = lines.join("\n").chars().map(|c| if c.is_ascii() { c.to_ascii_uppercase() } else { ' ' }).collect();
        let mut sentences = Vec::new();
        let mut start = 0;
        for (n, c) in text.char_indices() {
            if ".!?".contains(c) && text[n + 1..].chars().next().is_none_or(char::is_whitespace) {
                sentences.push(start..n + 1);
                start = n + 1;
            }
        }
        if start < text.len() {
            sentences.push(start..text.len());
        }
        Text { text, sentences }
    }

    fn sentence(&self, at: usize) -> Option<usize> {
        self.sentences.iter().position(|s| s.contains(&at))
    }

    /// A blank outside the text.
    fn byte(&self, at: Option<usize>) -> u8 {
        at.and_then(|at| self.text.as_bytes().get(at).copied()).unwrap_or(b' ')
    }

    fn digits(&self, from: usize) -> usize {
        self.text.as_bytes()[from..].iter().take_while(|b| b.is_ascii_digit()).count()
    }

    fn blanks(&self, from: usize) -> usize {
        self.text.as_bytes()[from..].iter().take_while(|b| b.is_ascii_whitespace()).count()
    }

    fn pairs(&self) -> Vec<Pair> {
        let mut out = Vec::new();
        let mut from = 0;
        while from < self.text.len() {
            let comma = from + self.digits(from);
            if comma == from || self.byte(Some(comma)) != b',' {
                from = comma.max(from + 1);
                continue;
            }
            let broken = self.byte(Some(comma + 1)) == b'\n';
            let second = comma + 1 + broken as usize;
            let to = second + self.digits(second.min(self.text.len()));
            if to > second && self.is_place(from, to, broken) {
                let number = |digits: &str| -> Option<i32> {
                    digits.parse().ok().filter(|_| digits.len() <= 3 && (digits.len() == 1 || !digits.starts_with('0')))
                };
                let system = number(&self.text[from..comma]).zip(number(&self.text[second..to])).map(|(x, y)| at(x, y));
                out.extend(system.filter(|p| p.is_on_galaxy()).map(|system| Pair { system, from }));
            }
            from = to.max(comma + 1);
        }
        out
    }

    fn is_place(&self, from: usize, to: usize, broken: bool) -> bool {
        let (before, before2) = (self.byte(from.checked_sub(1)), self.byte(from.checked_sub(2)));
        let (after, after2) = (self.byte(Some(to)), self.byte(Some(to + 1)));
        let in_number = b",$#+-".contains(&before) || before == b'.' && before2.is_ascii_digit();
        let goes_on = b",.".contains(&after) && after2.is_ascii_digit();
        if in_number || goes_on || before.is_ascii_alphanumeric() || after.is_ascii_alphanumeric() {
            return false;
        }
        let words = |text: &str| -> Vec<String> { text.split_whitespace().map(bare).collect() };
        let ahead = words(&self.text[to..(to + NEAR).min(self.text.len())]);
        let back = words(&self.text[from.saturating_sub(NEAR)..from]);
        let back = &back[back.len().saturating_sub(3)..];
        let cue = back.last().and_then(|w| PLACE_WORDS.iter().position(|p| p == w));
        !ahead.iter().take(3).any(|w| UNITS.contains(&&**w))
            && (cue.is_some() || !back.iter().any(|w| PRICES.contains(&&**w)))
            && (!broken || cue.is_some_and(|n| n < STRONG))
    }

    /// Up to `most` digits, perhaps a blank, one of two letters: the number, below 0 for the second letter, and where it ends.
    fn degrees(&self, from: usize, most: usize, letters: [u8; 2]) -> Option<(i32, usize)> {
        let digits = Some(self.digits(from)).filter(|n| (1..=most).contains(n))?;
        let number: i32 = self.text[from..from + digits].parse().ok()?;
        let blank = self.byte(Some(from + digits)).is_ascii_whitespace() as usize;
        let letter = from + digits + blank;
        let sign = match letters.iter().position(|&l| self.text.as_bytes().get(letter) == Some(&l))? {
            0 => 1,
            _ => -1,
        };
        Some((number * sign, letter + 1))
    }

    fn sites(&self) -> Vec<(usize, Site)> {
        let mut out = Vec::new();
        let mut from = 0;
        while from < self.text.len() {
            let found = self.degrees(from, 2, *b"NS").and_then(|(lat, to)| {
                let to = to + self.blanks(to);
                let joined = ["X", "BY", "AND", ","].iter().find(|word| self.text[to..].starts_with(**word)).map(|word| to + word.len());
                let next = joined.map_or(to, |to| to + self.blanks(to));
                self.degrees(next, 3, *b"EW").map(|(lon, to)| (lat, lon, to))
            });
            let Some((lat, lon, to)) = found else {
                from += 1;
                continue;
            };
            let alone = !self.byte(from.checked_sub(1)).is_ascii_alphanumeric() && !self.byte(Some(to)).is_ascii_alphanumeric();
            if alone && lat.abs() <= 90 && lon.abs() <= 180 {
                out.push((from, Site { lat, lon, text: tidy(&self.text[from..to]) }));
            }
            from = to;
        }
        out
    }

    /// "Planet 3", "planet number 3", then "3rd planet", then "third planet": where each stands and its number.
    fn planets(&self) -> Vec<(usize, i32)> {
        const WORD: &str = "PLANET";
        let mut out: [Vec<(usize, i32)>; 3] = Default::default();
        for (from, _) in self.text.match_indices(WORD) {
            let to = from + WORD.len();
            let is_part = |b: u8| b.is_ascii_alphanumeric() || b == b'_';
            if is_part(self.byte(from.checked_sub(1))) {
                continue;
            }
            if self.blanks(to) > 0 {
                let mut next = to + self.blanks(to);
                let rest = &self.text[next..];
                if rest.starts_with("NUMBER") && self.blanks(next + 6) > 0 {
                    next += 6 + self.blanks(next + 6);
                } else if rest.starts_with("NO") {
                    next += 2 + rest[2..].starts_with('.') as usize;
                    next += self.blanks(next);
                }
                let digits = self.digits(next);
                let after = self.byte(Some(next + digits));
                if (1..=2).contains(&digits) && !is_part(after) && after != b',' {
                    out[0].extend(self.text[next..next + digits].parse().ok().map(|n| (from, n)));
                }
            }
            let before = self.text[..from].trim_end();
            if before.len() == from || is_part(self.byte(Some(to))) {
                continue;
            }
            let start = before.rfind(|c: char| !c.is_ascii_alphanumeric()).map_or(0, |n| n + 1);
            let word = &before[start..];
            let digits = self.digits(start);
            if (1..=2).contains(&digits) && ["ST", "ND", "RD", "TH"].contains(&&word[digits..]) {
                out[1].extend(word[..digits].parse().ok().map(|n| (start, n)));
            } else if let Some(n) = ORDINALS.iter().position(|o| *o == word) {
                out[2].push((start, n as i32 + 1));
            }
        }
        out.concat()
    }
}

pub fn find(lines: &[&str]) -> Vec<Find> {
    let text = Text::new(lines);
    let pairs = text.pairs();
    let nearest = |at: usize| {
        let same = pairs.iter().enumerate().filter(|(_, p)| text.sentence(p.from) == text.sentence(at));
        same.min_by_key(|(_, p)| p.from.abs_diff(at)).map(|(n, _)| n)
    };
    let find = |at: usize, words: String| Find {
        system: None,
        planet: None,
        site: None,
        text: words,
        line: text.text[..at].matches('\n').count(),
        sentence: text.sentence(at).map_or(String::new(), |n| tidy(&text.text[text.sentences[n].clone()])),
    };
    let mut out: Vec<(usize, Find)> =
        pairs.iter().map(|p| (p.from, Find { system: Some(p.system), ..find(p.from, p.system.key()) })).collect();
    for (at, site) in text.sites() {
        // A second one near the same pair is a find of its own.
        match nearest(at).filter(|&n| out[n].1.site.is_none()) {
            Some(n) => out[n].1.site = Some(site),
            None => out.push((at, Find { site: Some(site.clone()), ..find(at, site.text) })),
        }
    }
    for (at, planet) in text.planets() {
        if let Some(n) = nearest(at) {
            out[n].1.planet.get_or_insert(planet);
        }
    }
    out.sort_by_key(|f| f.0);
    out.into_iter().map(|f| f.1).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn places_are_told_from_amounts() {
        let found = |lines: &[&str]| find(lines).iter().map(|f| f.id("m")).collect::<Vec<_>>();
        assert_eq!(found(&["GO TO THE THIRD PLANET OF 123,45."]), ["g:123,45@m"]);
        assert_eq!(find(&["GO TO THE THIRD PLANET OF 123,45, LAND AT", "12N X 34W. PAY 12,150."]).len(), 1);
        let place = &find(&["GO TO THE THIRD PLANET OF 123,45, LAND AT", "12N X 34W."])[0];
        assert_eq!((place.planet, place.site.as_ref().map(|s| (s.lat, s.lon))), (Some(3), Some((12, -34))));
        assert!(found(&["12,500 MU", "1,234,567 OR 1,2,3", "A FEE OF $12,150", "THE COST 12,150 IS HIGH", "LISTS 12,", "150 ARE LONG"]).is_empty());
        assert_eq!(found(&["COORDINATES 12,", "150 AND THEN 5S X 170E"]), ["g:12,150@m"]);
        assert_eq!(found(&["COORDINATES 12,", "150. THEN 5S X 170E"]), ["g:12,150@m", "s:-5,170@m"]);
    }
}
