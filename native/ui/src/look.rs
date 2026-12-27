// SPDX-License-Identifier: GPL-3.0-only
//! A game's own look: its font, window frame and colours, as read from the console.

use crate::shape::Colour;
use crate::style::colour;

/// Side of the frame picture in pixels: three by three tiles of eight.
pub(crate) const FRAME: usize = 24;

#[derive(Clone, Debug, PartialEq)]
pub struct Look {
    pub text: Colour,
    pub back: Colour,
    /// The window's palette; its first entry is transparent.
    pub palette: [Colour; 16],
    /// Palette index of each pixel of the frame, row by row.
    pub frame: Vec<u8>,
    /// The game's other colours by name.
    pub accents: Vec<(String, Colour)>,
    /// Rows of each letter, the highest bit on the left: eight, with the baseline under the seventh.
    pub letters: Vec<(char, [u8; 16])>,
    /// The letters have sixteen rows, and their baseline is under the eighth.
    pub tall: bool,
}

impl Look {
    /// Parses the text form: `text #rrggbb`, `back #rrggbb`, `palette` with sixteen colours, `frame` with hexadecimal
    /// palette indexes, `accent name #rrggbb` and `letter code rows`. Other lines are ignored.
    pub fn read(text: &str) -> Option<Look> {
        let mut look =
            Look { text: [255; 4], back: [0, 0, 0, 255], palette: [[0; 4]; 16], frame: Vec::new(), accents: Vec::new(), letters: Vec::new(), tall: false };
        for line in text.lines() {
            let mut words = line.split_ascii_whitespace();
            match words.next() {
                Some("text") => look.text = colour(words.next()?)?,
                Some("back") => look.back = colour(words.next()?)?,
                Some("palette") => {
                    for (to, from) in look.palette.iter_mut().zip(words) {
                        *to = if from == "-" { [0; 4] } else { colour(from)? };
                    }
                }
                Some("frame") => look.frame = bytes(words.next()?)?,
                Some("accent") => look.accents.push((words.next()?.to_string(), colour(words.next()?)?)),
                Some("letter") => {
                    let code = char::from_u32(words.next()?.parse().ok()?)?;
                    let mut rows = bytes(words.next()?)?;
                    look.tall |= rows.len() == 16;
                    rows.resize(16, 0);
                    look.letters.push((code, rows.try_into().ok()?));
                }
                _ => {}
            }
        }
        (look.frame.len() == FRAME * FRAME && look.frame.iter().all(|&n| n < 16)).then_some(look)
    }

    pub(crate) fn at(&self, x: usize, y: usize) -> Colour {
        let c = self.palette[self.frame[y * FRAME + x] as usize];
        if c[3] == 0 { self.back } else { c }
    }

    /// How far the frame's lines and its shading reach in from the outside, in the game's pixels.
    pub(crate) fn depth(&self) -> (f32, f32) {
        let middle = self.at(12, 12);
        let (mut lines, mut shades) = (0, 0);
        for depth in 1..=8 {
            for y in [depth - 1, FRAME - depth] {
                for x in 8..16 {
                    let c = self.at(x, y);
                    if c == self.back || c == middle {
                        continue;
                    }
                    shades = depth;
                    if contrast(c, middle) >= 2.0 {
                        lines = depth;
                    }
                }
            }
        }
        (lines as f32, shades as f32)
    }
}

/// Style rules added with every game's look, for everything inside an element with the class `look`.
pub(crate) const RULES: &str = "
.look { background: var(--gs-back); color: var(--gs-text); font-family: game; padding: var(--gs-pad); frame: var(--gs-fw); }
.look * { font-weight: normal; font-size: var(--gs-body); }
";

/// Whole-number scale of the game's pixels in body text and in headings.
fn scales(unit: f32, body: f32, head: f32) -> (f32, f32) {
    // The em of a game's font is ten of its pixels, of which a capital takes seven.
    let scale = |size: f32| (unit * size / 10.0).floor().max(1.0);
    let body = scale(body);
    (body, body.max(scale(head)))
}

impl Look {
    /// Padding at each side of a page in a game's look, in pixels: `--gs-pad`.
    pub fn pad(unit: f32, body: f32, head: f32) -> f32 {
        8.0 * scales(unit, body, head).1
    }

    /// The look as custom properties: its colours, and font sizes that are whole multiples of the game's pixels, for text of
    /// `body` and headings of `head` layout units, of `unit` pixels each.
    pub(crate) fn vars(&self, unit: f32, body: f32, head: f32) -> Vec<(String, String)> {
        let (body, head) = scales(unit, body, head);
        let button = (head - 2.0).max(1.0);
        let dots = |n: f32| format!("{n}dot");
        let shade = |c: Colour| format!("#{:02x}{:02x}{:02x}", c[0], c[1], c[2]);
        let mut vars = vec![
            ("--gs-back".into(), shade(self.back)),
            ("--gs-text".into(), shade(self.text)),
            ("--gs-light".into(), shade(self.light())),
            ("--gs-step".into(), dots(10.0)),
            ("--gs-kb".into(), body.to_string()),
            ("--gs-kh".into(), head.to_string()),
            ("--gs-body".into(), dots(10.0 * body)),
            ("--gs-head".into(), dots(10.0 * head)),
            ("--gs-small".into(), dots(10.0 * (body - 1.0).max(1.0))),
            ("--gs-large".into(), dots(10.0 * (body + 1.0))),
            ("--gs-fw".into(), dots(8.0 * head)),
            ("--gs-button-fw".into(), dots(8.0 * button)),
            ("--gs-pad".into(), dots(8.0 * head)),
        ];
        vars.extend(self.accents.iter().map(|(name, c)| (format!("--gs-{name}"), shade(*c))));
        vars
    }

    /// The lightest colour of the frame that is neither the window's nor the letters'.
    pub(crate) fn light(&self) -> Colour {
        let all = self.frame.iter().map(|&n| self.palette[n as usize]);
        let own = all.filter(|c| c[3] > 0 && *c != self.back && *c != self.text);
        own.max_by_key(|c| c[..3].iter().map(|&p| p as u32).sum::<u32>()).unwrap_or(self.text)
    }
}

/// Room between a button's frame and its letters, in pixels of the screen.
const ROOM: f32 = 2.0;

/// The largest whole scale up to `usual` at which the frame stays clear of letters `gap` pixels from the button's edge;
/// 0 when there is none.
pub(crate) fn clear_scale((lines, shades): (f32, f32), usual: f32, gap: f32) -> f32 {
    let room = if lines > 0.0 { ROOM } else { 0.0 };
    let mut scale = usual;
    while scale >= 1.0 && (lines * scale + room > gap || shades * scale > gap) {
        scale -= 1.0;
    }
    scale.max(0.0)
}

/// The WCAG contrast ratio, 1 to 21.
pub fn contrast(a: Colour, b: Colour) -> f32 {
    let light = |c: Colour| {
        let part = |n: u8| {
            let c = n as f32 / 255.0;
            if c <= 0.03928 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
        };
        0.2126 * part(c[0]) + 0.7152 * part(c[1]) + 0.0722 * part(c[2])
    };
    let (a, b) = (light(a), light(b));
    (a.max(b) + 0.05) / (a.min(b) + 0.05)
}

fn bytes(hex: &str) -> Option<Vec<u8>> {
    let hex = hex.as_bytes();
    let digit = |c: u8| (c as char).to_digit(16).map(|d| d as u8);
    if hex.len() % 2 != 0 {
        return None;
    }
    hex.chunks(2).map(|two| Some(digit(two[0])? << 4 | digit(two[1])?)).collect()
}
