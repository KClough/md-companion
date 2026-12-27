// SPDX-License-Identifier: GPL-3.0-only
//! The game's look: the letters and the blue windows of its menus, on the black round them.

use mdpages::gamestyle::StyleFacts;

/// The letters stand at their ASCII codes, with gaps among the marks.
pub const FACTS: StyleFacts = StyleFacts {
    text: 15,
    back: 3,
    // Under each stroke, one pixel lower.
    shadows: &[4],
    frame: Some([0x5a0, 0x5a1, 0x5a2, 0x5a3, 0x5a4, 0x5a5, 0x5a6, 0x5a7, 0x5a8]),
    accents: &[("screen", 0, 0), ("window", 0, 3)],
    // Other palettes are loaded while a scene fades or a cave is dark.
    accept: |look| {
        let screen = look.accents.iter().find(|a| a.0 == "screen");
        look.text == [0xee, 0xee, 0xee, 255] && look.back == [0, 0, 0x66, 255] && screen.is_some_and(|a| a.1 == [0, 0, 0, 255])
    },
    ..StyleFacts::new(0x4c0, 0x7a, |code| {
        let c = char::from_u32(code as u32)?;
        (c.is_ascii_alphanumeric() || "!\"'()*+,-./:;?[]_".contains(c)).then_some(c)
    })
};
