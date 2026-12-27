// SPDX-License-Identifier: GPL-3.0-only
//! A page of text written line by line on a drawing, in the largest font size at which it fits. A trial run, which draws
//! nothing, finds whether it does.

use mdpages::ui::{Colour, Pen};
use mdpages::Room;

pub use mdpages::compare::{GAIN, LOSS};
pub const GOLD: Colour = [0xff, 0xd7, 0x6a, 255];
pub const SKY: Colour = [0x8f, 0xd0, 0xff, 255];

/// The font sizes of a page, as whole-number scales of a font whose em is ten pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Letters {
    pub body: f32,
    pub head: f32,
    /// The height of a line, in ems.
    pub line: f32,
    /// From the top of a line to the baseline, in ems: mostly seven rows of the game's font.
    pub base: f32,
    /// The game's own font is in use.
    pub themed: bool,
}

/// The least layout unit for the plain font: smaller text would be hard to read.
const LEAST: f32 = 5.8;
/// Sizes of plain text and headings in that font, in layout units.
const PLAIN: [f32; 2] = [5.2, 6.4];

impl Letters {
    /// `own` are the sizes in the game's look, those of the page's `Style`.
    pub fn of(room: &Room, own: [f32; 2]) -> Letters {
        let themed = room.look.is_some();
        let (unit, [body, head]) = if themed { (room.unit, own) } else { (room.unit.max(LEAST), PLAIN) };
        let scale = |size: f32| (unit * size / 10.0).floor().max(1.0);
        Letters { body: scale(body), head: scale(head).max(scale(body)), line: 1.14, base: 0.7, themed }
    }

    /// A size smaller; none when that would be too small to read.
    pub fn smaller(self) -> Option<Letters> {
        let step = |k: f32| (k - 1.0).max(2.0);
        (self.body > 2.0).then(|| Letters { body: step(self.body), head: step(self.head), ..self })
    }
}

/// How a paragraph is written, where not as usual.
#[derive(Clone, Copy, Default)]
pub struct Para {
    pub x: f32,
    /// Its right end; the page's when there is none.
    pub end: Option<f32>,
    pub colour: Option<Colour>,
    /// In the size of headings.
    pub head: bool,
    /// The lowest place it may reach; the bottom of the page when there is none.
    pub floor: Option<f32>,
}

pub struct Writer<'p, 'a> {
    pub pen: &'p mut Pen<'a>,
    pub letters: Letters,
    /// Where the next line goes.
    pub y: f32,
    /// Nothing is drawn; only the positions are computed.
    pub trial: bool,
}

impl<'p, 'a> Writer<'p, 'a> {
    pub fn new(pen: &'p mut Pen<'a>, letters: Letters) -> Self {
        Writer { pen, letters, y: 0.0, trial: false }
    }

    /// Writes a page as large as it fits. `write` returns whether everything fitted; its number says how much to leave out. It
    /// is tried at the usual size with 0, 1 and 2, then ever smaller with 1 and 2. If nothing fits, the last try is drawn.
    pub fn fit(pen: &'p mut Pen<'a>, letters: Letters, write: impl Fn(&mut Writer, i32) -> bool) {
        let mut tries = vec![(letters, 0), (letters, 1), (letters, 2)];
        let mut size = letters;
        while let Some(next) = size.smaller() {
            tries.extend([(next, 1), (next, 2)]);
            size = next;
        }
        let mut best = tries[tries.len() - 1];
        for (letters, less) in tries {
            if write(&mut Writer { pen: &mut *pen, letters, y: 0.0, trial: true }, less) {
                best = (letters, less);
                break;
            }
        }
        write(&mut Writer::new(pen, best.0), best.1);
    }

    pub fn width(&self) -> f32 {
        self.pen.width
    }

    pub fn height(&self) -> f32 {
        self.pen.height
    }

    /// The font size, that of a heading, and a line's height, in pixels.
    pub fn body(&self) -> f32 {
        self.letters.body * 10.0
    }

    pub fn head(&self) -> f32 {
        self.letters.head * 10.0
    }

    pub fn line(&self) -> f32 {
        (self.body() * self.letters.line).round()
    }

    pub fn measure(&mut self, words: &str) -> f32 {
        self.pen.width_of(words, self.body())
    }

    pub fn measure_head(&mut self, words: &str) -> f32 {
        self.pen.width_of(words, self.head())
    }

    /// Writes from a top left corner, and returns the right end.
    pub fn text(&mut self, words: &str, x: f32, y: f32, colour: Option<Colour>) -> f32 {
        self.sized(words, x, y, colour, self.body())
    }

    pub fn sized(&mut self, words: &str, x: f32, y: f32, colour: Option<Colour>, size: f32) -> f32 {
        let end = x + self.pen.width_of(words, size);
        if !self.trial {
            self.pen.text(words, x.round(), (y + size * self.letters.base).round(), size, colour.unwrap_or(self.pen.colour));
        }
        end
    }

    /// Writes words that end at `x`.
    pub fn right(&mut self, words: &str, x: f32, y: f32, colour: Option<Colour>) {
        let wide = self.measure(words);
        self.text(words, x - wide, y, colour);
    }

    pub fn fill(&mut self, x: f32, y: f32, w: f32, h: f32, colour: Colour) {
        if !self.trial {
            self.pen.fill(x.round(), y.round(), w.round(), h.round(), colour);
        }
    }

    /// The lines that words take in a width.
    pub fn lines(&mut self, words: &str, width: f32, size: f32) -> Vec<String> {
        let mut out: Vec<String> = Vec::new();
        for word in words.split(' ') {
            if let Some(last) = out.last_mut() {
                let longer = format!("{last} {word}");
                if self.pen.width_of(&longer, size) <= width {
                    *last = longer;
                    continue;
                }
            }
            out.push(word.into());
        }
        out
    }

    /// Writes words on as many lines as they take; false, and nothing written, when they do not fit.
    pub fn para(&mut self, words: &str, o: Para) -> bool {
        let size = if o.head { self.head() } else { self.body() };
        let width = o.end.unwrap_or(self.width()) - o.x;
        let lines = self.lines(words, width, size);
        let step = (size * self.letters.line).round();
        let spare = if self.letters.line < 1.2 { size * 0.3 } else { 0.0 };
        if self.y + lines.len() as f32 * step > o.floor.unwrap_or(self.height()) + spare {
            return false;
        }
        for line in lines {
            self.sized(&line, o.x, self.y, o.colour, size);
            self.y += step;
        }
        true
    }

    /// The same with the defaults of `Para`.
    pub fn say(&mut self, words: &str) -> bool {
        self.para(words, Para::default())
    }

    pub fn say_in(&mut self, words: &str, colour: Colour) -> bool {
        self.para(words, Para { colour: Some(colour), ..Para::default() })
    }

    pub fn heading(&mut self, words: &str) -> bool {
        self.para(words, Para { head: true, ..Para::default() })
    }

    pub fn gap(&mut self, share: f32) {
        self.y += (self.body() * share).round();
    }
}
