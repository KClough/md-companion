// SPDX-License-Identifier: GPL-3.0-only
//! Pages drawn in plain pixels: boxes, frames and text in the small built-in font, all on whole screen pixels. `k` is the
//! scale of the font: screen pixels to one of its pixels.

use mdui::{small_width, Colour, Pen, PictureId, SMALL_HIGH};

/// Left, top, width and height.
pub type Rect = [i32; 4];

pub struct Sheet<'s, 'p> {
    pen: &'s mut Pen<'p>,
    pub w: i32,
    pub h: i32,
}

/// 0xRRGGBB.
fn solid(rgb: u32) -> Colour {
    [(rgb >> 16) as u8, (rgb >> 8) as u8, rgb as u8, 255]
}

/// The `k` for text about 4 layout units high; a unit is `unit` pixels.
pub fn letters(unit: f32) -> i32 {
    ((unit * 0.52).round() as i32).max(1)
}

/// The height of a line of text.
pub fn step(k: i32) -> i32 {
    SMALL_HIGH * k + part(k, 2.5)
}

/// `k` times this, rounded.
pub fn part(k: i32, times: f32) -> i32 {
    (k as f32 * times).round() as i32
}

pub fn width(words: &str, k: i32) -> i32 {
    small_width(words) * k
}

/// The largest scale, up to `most`, at which the words fit into `wide`.
pub fn fitting(words: &str, wide: i32, most: i32) -> i32 {
    (wide / small_width(words).max(1)).min(most).max(1)
}

pub fn lines(words: &str, k: i32, wide: i32) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for word in words.split(' ') {
        let longer = out.last().map(|last| format!("{last} {word}")).filter(|line| width(line, k) <= wide);
        match longer {
            Some(line) => *out.last_mut().expect("there was a last one") = line,
            None => out.push(word.to_string()),
        }
    }
    out
}

impl<'s, 'p> Sheet<'s, 'p> {
    /// A drawing on top of what the pen has drawn already.
    pub fn over(pen: &'s mut Pen<'p>) -> Sheet<'s, 'p> {
        let (w, h) = (pen.width as i32, pen.height as i32);
        Sheet { pen, w, h }
    }

    /// A drawing over the pen's whole box, on a background of one colour.
    pub fn new(pen: &'s mut Pen<'p>, back: u32) -> Sheet<'s, 'p> {
        let (w, h) = (pen.width as i32, pen.height as i32);
        let mut sheet = Sheet { pen, w, h };
        sheet.fill([0, 0, w, h], back);
        sheet
    }

    pub fn fill(&mut self, at: Rect, rgb: u32) {
        let [x, y, w, h] = at.map(|side| side as f32);
        if w > 0.0 && h > 0.0 {
            self.pen.fill(x, y, w, h, solid(rgb));
        }
    }

    /// A picture made on the shelf, stretched to a box.
    pub fn picture(&mut self, picture: PictureId, at: Rect) {
        let [x, y, w, h] = at.map(|side| side as f32);
        self.pen.picture(picture, x, y, w, h);
    }

    /// A line round the inside of a box.
    pub fn frame(&mut self, [x, y, w, h]: Rect, thick: i32, rgb: u32) {
        for side in [[x, y, w, thick], [x, y + h - thick, w, thick], [x, y, thick, h], [x + w - thick, y, thick, h]] {
            self.fill(side, rgb);
        }
    }

    pub fn text(&mut self, words: &str, x: i32, y: i32, k: i32, rgb: u32) {
        self.pen.small(words, x as f32, y as f32, k as f32, solid(rgb));
    }

    pub fn centred(&mut self, words: &str, [x, _, w, _]: Rect, y: i32, k: i32, rgb: u32) {
        self.text(words, x + ((w - width(words, k)) >> 1), y, k, rgb);
    }

    /// One line, at a smaller scale where it would not fit into `wide`.
    pub fn say(&mut self, words: &str, x: i32, y: i32, wide: i32, k: i32, rgb: u32) {
        self.text(words, x, y, fitting(words, wide, k), rgb);
    }

    /// Writes on as many lines as it takes, and gives the height at which the next one goes.
    pub fn write(&mut self, words: &str, x: i32, mut y: i32, wide: i32, k: i32, rgb: u32) -> i32 {
        for line in lines(words, k, wide) {
            self.text(&line, x, y, k, rgb);
            y += step(k);
        }
        y
    }

    /// Where the action of this number is pressed, on a `Page::board`.
    pub fn spot(&mut self, number: usize, at: Rect) {
        self.pen.spot(number, at.map(|side| side as f32));
    }
}
