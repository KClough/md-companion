// SPDX-License-Identifier: GPL-3.0-only
//! Writing in capitals. The game's letters are capitals with nothing below the line, so lines stand closer together, and
//! there is no full stop: the last one of a sentence goes, and none is used inside.

use mdpages::ui::{Colour, Pen};
use shared::writer::{Letters, Para, Writer};

/// A line's height in ems, and that of the letters themselves.
const LINE: f32 = 0.92;
const TALL: f32 = 0.7;

pub struct Caps<'w, 'p, 'a>(pub &'w mut Writer<'p, 'a>);

impl Caps<'_, '_, '_> {
    pub fn body(&self) -> f32 {
        self.0.body()
    }

    pub fn head(&self) -> f32 {
        self.0.head()
    }

    pub fn line(&self) -> f32 {
        self.0.line()
    }

    pub fn width(&self) -> f32 {
        self.0.width()
    }

    pub fn height(&self) -> f32 {
        self.0.height()
    }

    pub fn y(&self) -> f32 {
        self.0.y
    }

    pub fn down(&mut self, by: f32) {
        self.0.y += by;
    }

    pub fn measure(&mut self, words: &str) -> f32 {
        self.0.measure(&words.to_uppercase())
    }

    /// The widest of these.
    pub fn widest(&mut self, all: impl IntoIterator<Item = impl AsRef<str>>) -> f32 {
        all.into_iter().fold(0.0, |most, words| self.measure(words.as_ref()).max(most))
    }

    pub fn text(&mut self, words: &str, x: f32, y: f32, colour: Option<Colour>) -> f32 {
        self.0.text(&words.to_uppercase(), x, y, colour)
    }

    /// In the size of headings.
    pub fn heading(&mut self, words: &str, x: f32, y: f32, colour: Option<Colour>) -> f32 {
        self.0.sized(&words.to_uppercase(), x, y, colour, self.head())
    }

    pub fn right(&mut self, words: &str, x: f32, y: f32, colour: Option<Colour>) {
        self.0.right(&words.to_uppercase(), x, y, colour);
    }

    pub fn fill(&mut self, x: f32, y: f32, w: f32, h: f32, colour: Colour) {
        self.0.fill(x, y, w, h, colour);
    }

    pub fn lines(&mut self, words: &str, width: f32) -> Vec<String> {
        let size = self.body();
        self.0.lines(&plain(words), width, size)
    }

    pub fn para(&mut self, words: &str, o: Para) -> bool {
        let size = if o.head { self.head() } else { self.body() };
        // The writer allows for the tail of a letter under the last line; here there is none.
        let floor = o.floor.unwrap_or(self.height()) - size * (0.3 + TALL - LINE);
        self.0.para(&plain(words), Para { floor: Some(floor), ..o })
    }

    pub fn say(&mut self, words: &str, colour: Option<Colour>) -> bool {
        self.para(words, Para { colour, ..Para::default() })
    }

    pub fn gap(&mut self, share: f32) {
        self.0.gap(share);
    }

    /// The foot of the page is not passed by more than a little.
    pub fn is_inside(&self) -> bool {
        self.y() <= self.height() + self.body() * 0.3
    }
}

/// Without the last full stop, and with a square, as in "(11, 18)", on one line.
fn plain(words: &str) -> String {
    let mut out = String::new();
    let mut open = false;
    for c in words.strip_suffix('.').unwrap_or(words).to_uppercase().chars() {
        match c {
            '(' => open = true,
            ' ' if open && out.ends_with(',') => continue,
            '0'..='9' | ',' => {}
            _ => open = false,
        }
        out.push(c);
    }
    out
}

/// Writes a page a size larger where all of it fits, else in the usual letters, leaving out what matters least first in
/// this many steps, then in smaller ones. `write` returns whether everything found room; the last try stands.
pub fn fit(pen: &mut Pen, letters: Letters, steps: i32, write: impl Fn(&mut Caps, i32) -> bool) {
    let letters = Letters { line: LINE, ..letters };
    let mut tries = vec![(larger(letters), 0)];
    tries.extend((0..steps).map(|less| (letters, less)));
    let mut size = letters;
    while let Some(next) = size.smaller() {
        tries.push((next, steps - 1));
        size = next;
    }
    let last = tries.len() - 1;
    for (i, (letters, less)) in tries.into_iter().enumerate() {
        let mut trial = Writer { pen: &mut *pen, letters, y: 0.0, trial: true };
        if i == last || write(&mut Caps(&mut trial), less) {
            write(&mut Caps(&mut Writer::new(pen, letters)), less);
            return;
        }
    }
}

pub fn larger(letters: Letters) -> Letters {
    Letters { line: LINE, body: letters.body + 1.0, head: letters.head + 1.0, ..letters }
}

#[cfg(test)]
mod tests {
    #[test]
    fn squares_stay_on_one_line() {
        assert_eq!(super::plain("Beat the Krab at (11, 18) for it, then rest."), "BEAT THE KRAB AT (11,18) FOR IT, THEN REST");
    }
}
