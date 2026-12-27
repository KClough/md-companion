// SPDX-License-Identifier: GPL-3.0-only
//! What the thing under the cursor of the game's own list would change, in a few words. On a device with one screen the
//! program shows it in a small box beside that list, clear of the game's windows.

use mdui::{when, Page};

/// In pixels of the console's picture.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

impl Rect {
    pub const fn new(x: i32, y: i32, width: i32, height: i32) -> Rect {
        Rect { x, y, width, height }
    }
}

/// A few words in green above 0 and in red below.
#[derive(Clone, Debug, PartialEq)]
pub struct Note {
    pub text: String,
    pub dir: i32,
    /// An arrow up or down before them.
    pub arrow: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Helper {
    /// The line of the game's list that it is about.
    pub row: Rect,
    /// The game's windows and text, which the box never covers.
    pub clear: Vec<Rect>,
    /// Each a name with its notes.
    pub lines: Vec<(String, Vec<Note>)>,
}

/// Rules for `Helper::describe`, inside an element of the style `helper`.
pub const STYLE: &str = "
.helper > div { display: flex; column-gap: 0.6em; }
.helper .apart { flex-direction: column; }
.helper .along { flex-wrap: wrap; }
.helper .note { display: flex; align-items: flex-start; }
.helper .good { color: #8be9a0; }
.helper .bad { color: #ffaaa5; }
.helper .arrow { flex: none; width: 0.7em; height: 0.7em; margin: 0.2em 0.1em 0 0; }
";

/// Rows of an arrow up, seven pixels wide, the highest bit on the left.
const UP: [u8; 4] = [0x10, 0x38, 0x7c, 0xfe];

impl Helper {
    /// `apart`: every note on a line of its own.
    pub fn describe<A>(&self, p: &mut Page<A>, apart: bool) {
        for (name, notes) in &self.lines {
            p.el("div", &[if apart { "apart" } else { "along" }], |p| {
                p.say("div", &[], name);
                for Note { text, dir, arrow } in notes {
                    let up = *dir > 0;
                    p.el("div", &["note", when(up, "good"), when(*dir < 0, "bad")], |p| {
                        if *arrow {
                            p.ornament(&["arrow"], move |pen| {
                                let k = pen.width / 7.0;
                                for (n, bits) in UP.into_iter().enumerate() {
                                    let row = if up { n } else { 3 - n } as f32 + 1.0;
                                    let (from, wide) = (bits.leading_zeros() as f32, bits.count_ones() as f32);
                                    pen.fill(from * k, row * k, wide * k, k, pen.colour);
                                }
                            });
                        }
                        p.say("div", &[], text);
                    });
                }
            });
        }
    }
}
