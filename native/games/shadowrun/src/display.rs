// SPDX-License-Identifier: GPL-3.0-only
//! What only the video chip shows: the words of the Matrix and its programs, the picture of a gun at the counter, the
//! portrait of a fixer. A name or rating that the Matrix hides stays hidden.

use crate::guide::{Counter, Screen};
use crate::look::letter_tile;
use crate::party::Picture;
use mdengine::vdp::Vdp;
use shared::Bytes;
use std::rc::Rc;
use widescreen::Machine;

const PLANE_A: i32 = 0xc000;
const PLANE_B: i32 = 0xe000;

#[derive(Clone, Debug, PartialEq)]
pub struct Display {
    pub screen: Screen,
    pub image: Option<Rc<Picture>>,
    /// The counter's shop, section and row that the image shows.
    pub item: Option<[i32; 3]>,
    pub lines: Vec<String>,
}
say::fields!(Display { screen, lines });

/// The text in cells `from` to `to` of a row of plane A.
fn line(vdp: &Vdp, row: i32, from: i32, to: i32) -> String {
    let letter = |x: i32| {
        let tile = vdp.vram.u16(PLANE_A + row * 128 + x * 2) & 0x7ff;
        (1..=96).find(|&code| letter_tile(code).is_some_and(|l| l.0 as i32 == tile)).and_then(crate::look::letter).unwrap_or(' ')
    };
    (from..to).map(letter).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ")
}

/// The program's name, which begins its description: "Attack is ...".
fn program_name(description: &str) -> String {
    let mut words = description.splitn(3, ' ');
    let name = words.next().unwrap_or("");
    let is_name = !name.is_empty() && name.chars().all(|c| c.is_ascii_alphabetic() || c == '-');
    let goes_on = matches!(words.next(), Some("is" | "can" | "will")) && words.next().is_some();
    if is_name && goes_on { name.into() } else { String::new() }
}

impl Display {
    pub fn read(m: &Machine) -> Option<Display> {
        let screen = Screen::now(m.ram);
        let vdp = m.vdp;
        let of = |image, item, lines| Some(Display { screen, image, item, lines });
        match screen {
            Screen::Matrix => {
                let lines = [(1, 23, 38), (2, 23, 38), (3, 23, 38), (4, 3, 17)].map(|(row, from, to)| line(vdp, row, from, to));
                if lines[0].is_empty() && lines[3].is_empty() { None } else { of(None, None, lines.to_vec()) }
            }
            Screen::Programs => {
                let mut lines: Vec<String> = [3, 5, 6, 7, 9, 10].map(|row| line(vdp, row, 19, 39)).to_vec();
                // The heading is drawn in tiles of its own, but the description below it in letters.
                lines.push(program_name(&line(vdp, 12, 19, 39)));
                of(Picture::of_plane(vdp, PLANE_A, [23, 3, 3, 1], 3), None, lines)
            }
            Screen::Shop => {
                // Only the gun shops draw the item here.
                let Counter { shop, section, row, .. } = Counter::read(m.ram).filter(|c| c.row >= 0 && m.ram.u8(0xf0b7) == 0xff)?;
                let lines = [18, 19].map(|row| line(vdp, row, 7, 28)).to_vec();
                of(Picture::of_plane(vdp, PLANE_A, [13, 4, 8, 4], 1), Some([shop, section, row]), lines)
            }
            Screen::Fixer => of(Picture::of_plane(vdp, PLANE_B, [2, 4, 7, 9], 3), None, Vec::new()),
            _ => None,
        }
    }
}
