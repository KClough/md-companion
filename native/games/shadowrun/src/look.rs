// SPDX-License-Identifier: GPL-3.0-only
//! The game's own look for the second screen, from its character screen: the green letters of the terminal, the metal frame
//! and the colours. While the party walks, the area's tiles lie over most of the letters.

use mdengine::vdp::Vdp;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::Look;

/// The space, before "!".
const FONT: usize = 0x5ab;
/// The frame's corner, top, side and bottom, with colours 1 to 5 only.
const FRAME: [usize; 4] = [0x139, 0x13a, 0x13f, 0x140];
const YEN: usize = 95;
const APOSTROPHE: usize = 96;

/// The character of a letter's number: its place in ASCII after the space, then the two others the font has.
pub fn letter(code: usize) -> Option<char> {
    match code {
        YEN => Some('¥'),
        APOSTROPHE => Some('’'),
        1..YEN => Some((0x20 + code as u8) as char).filter(|c| !"$[\\]^_`{|}~".contains(*c)),
        _ => None,
    }
}

/// The tile of a letter in video memory, and whether it is mirrored. Capitals, digits and marks as the ROM's table at
/// $C1320 has them; the small letters read from the running game.
pub fn letter_tile(code: usize) -> Option<(usize, bool)> {
    let tile = match letter(code)? {
        '¥' => 0x5af,
        '’' => 0x5b2,
        ')' => return Some((0x5b3, true)),
        '>' => return Some((0x5c6, true)),
        'O' => 0x5ba,
        // Each of the three above has no place of its own.
        '!'..='(' => FONT + code,
        '*'..='=' => FONT + code - 1,
        '?'..='N' => FONT + code - 2,
        'P'..='Z' => FONT + code - 3,
        c => 0x5e5 + (c as usize - 'a' as usize),
    };
    Some((tile, false))
}

pub const FACTS: StyleFacts = StyleFacts {
    text: 11,
    back: 1,
    shadows: &[0],
    frame: Some([0x100, 0x101, 0x900, 0x102, 0x104, 0x902, 0x1100, 0x103, 0x1900]),
    frame_line: Some(3),
    accents: &[
        ("white", 3, 5),
        ("steel", 0, 10),
        ("ice", 0, 11),
        ("screen", 0, 12),
        ("dim", 0, 14),
        ("amber", 1, 14),
        ("red", 3, 8),
    ],
    accept: |look| {
        let [r, g, b, _] = look.text;
        // Shops keep the letters and the frame but have other colours.
        let amber = look.accents.iter().any(|(name, [r, g, b, _])| name == "amber" && r >= g && g > b && *r >= 0x80);
        amber && g > r && g > b && g >= 0x80
    },
    ..StyleFacts::new(0x200, APOSTROPHE, letter)
};

fn is_metal(tile: &[u8]) -> bool {
    let mut dots = tile.iter().flat_map(|two| [two >> 4, two & 15]);
    dots.clone().all(|dot| dot <= 5) && dots.any(|dot| dot > 1)
}

/// None unless the chip holds the character screen.
pub fn read(vdp: &Vdp) -> Option<Look> {
    let tile = |n: usize| &vdp.vram[n * 32..][..32];
    if !FRAME.iter().all(|&n| is_metal(tile(n))) {
        return None;
    }
    // Laid out as `read_from` wants them. Tile $104, the middle, stays empty.
    let mut vram = vec![0; 0x10000];
    for (n, &from) in FRAME.iter().enumerate() {
        vram[(0x100 + n) * 32..][..32].copy_from_slice(tile(from));
    }
    for code in 1..=APOSTROPHE {
        let Some((from, mirrored)) = letter_tile(code) else { continue };
        for (n, to) in vram[(0x200 + code) * 32..][..32].iter_mut().enumerate() {
            *to = if mirrored { tile(from)[n ^ 3].rotate_left(4) } else { tile(from)[n] };
        }
    }
    read_from(&FACTS, &Source { vram: &vram, cram: &vdp.cram, reg: &[0; 24] }).filter(|look| (FACTS.accept)(look))
}
