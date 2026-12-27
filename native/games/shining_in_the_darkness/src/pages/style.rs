// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look: plainly, and in the game's own look, the white capitals of its windows in their grey frame on the
//! black round them.
//!
//! The window font is at tile 0 plus the code the party's names are kept in: $01 to $0A the figures, $25 to $3E the
//! capitals, then marks at $3F to $45. The small letters' tiles are blank while the windows show. A letter is colour 1 of
//! palette line 2, its other pixels are see-through. The windows are tiles $8D (corner), $8E (top and bottom) and $8F
//! (sides), mirrored by the flip bits; their inside is see-through too, and shows colour 15 of line 2, the blue of every
//! window. The labyrinth's own border is another mirrored frame, so the window's tiles are named rather than found. Round
//! the windows is the backdrop, colour 0 of line 0.

use mdpages::gamestyle::StyleFacts;
use mdpages::ui::{Colour, Look};
use mdpages::Style;

fn letter(code: usize) -> Option<char> {
    match code {
        0x01..=0x0a => Some((b'0' + code as u8 - 1) as char),
        0x25..=0x3e => Some((b'A' + code as u8 - 0x25) as char),
        0x3f..=0x43 => "',!?-".chars().nth(code - 0x3f),
        0x45 => Some('/'),
        _ => None,
    }
}

pub const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 15,
    shadows: &[0],
    frame: Some([0x8d, 0x8e, 0x88d, 0x8f, 0, 0x88f, 0x108d, 0x108e, 0x188d]),
    frame_line: Some(2),
    accents: &[("screen", 0, 0), ("window", 2, 15)],
    ..StyleFacts::new(0, 0x45, letter)
};

fn accent(look: &Look, name: &str) -> Option<Colour> {
    look.accents.iter().find(|a| a.0 == name).map(|a| a.1)
}

/// The look with the pages on the black round the windows.
pub fn on_black(look: &Look) -> Look {
    Look { back: accent(look, "screen").unwrap_or(look.back), ..look.clone() }
}

/// The windows' blue.
pub fn window(look: &Look) -> Option<Colour> {
    accent(look, "window")
}

const SHEET: &str = "
.sitd { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #dfe4ec; }
.sitd > * { flex: none; }
.sitd.map.wide { flex-direction: row; align-items: flex-start; gap: calc(var(--mm) * 2.2); overflow: hidden; }
.sitd.map .info { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); min-width: 0; flex: 1 1 auto; }
.sitd.map.wide .info { flex: 1 1 0; height: 100%; }
.sitd .chart { display: flex; }
.sitd .floor { flex: 1; }
.sitd .key { width: 100%; height: calc(var(--mm) * 46); }
.sitd.map.wide .key { flex: 1 1 0; min-height: 0; height: auto; }
.sitd.page { overflow: hidden; gap: calc(var(--mm) * 1.2); }
.sitd.page .sheet { flex: 1 1 0; min-height: 0; width: 100%; }
.sitd .bar2 { display: flex; flex-wrap: wrap; align-items: center; gap: calc(var(--mm) * 1.5); }
.sitd button { align-self: flex-start; align-items: center; justify-content: center; min-height: calc(var(--mm) * 12); box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; padding: 0 calc(var(--mm) * 2); }
.sitd.map button { padding: 0 calc(var(--mm) * 1); }
.sitd.map.wide button { padding: 0 calc(var(--mm) * 1.5); }
.sitd button.on { border-color: #6af; background: #182a44; color: #fff; }
.sitd .member { display: flex; flex-direction: column; gap: calc(var(--mm) * 1); padding: calc(var(--mm) * 1.2) 0; border-top: 1px solid #262c3a; }
.sitd .member.first { border-top: none; padding-top: 0; }
.sitd .head { display: flex; justify-content: space-between; align-items: baseline; gap: calc(var(--mm) * 2); }
.sitd .name { font-weight: 650; }
.sitd .meta.warn { color: #e0b15a; }
.sitd .meta.down { color: #e07070; }
.sitd .bars { display: flex; flex-direction: column; gap: calc(var(--mm) * 1); }
.sitd .barrow { display: flex; gap: calc(var(--mm) * 1.5); align-items: center; }
.sitd .label { flex: none; width: calc(var(--mm) * 8); }
.sitd .bar { flex: 1; position: relative; display: block; height: calc(var(--mm) * 6); background: #262c3a; border-radius: calc(var(--mm) * 1); overflow: hidden; }
.sitd .fill { position: absolute; left: 0; top: 0; bottom: 0; background: #3f8a52; }
.sitd .fill.warn { background: #c88a32; }
.sitd .fill.down { background: #b84444; }
.sitd .fill.mp { background: #3d6aa8; }
.sitd .figures { position: relative; display: block; line-height: calc(var(--mm) * 6); padding: 0 calc(var(--mm) * 1.5); color: #f2f4f8; }
.sitd .goal { padding-bottom: calc(var(--mm) * 1); border-bottom: 1px solid #262c3a; color: #cfe3ff; }
.sitd .gold { padding-top: calc(var(--mm) * 1); border-top: 1px solid #262c3a; color: #f2d488; }
";

/// The goal is one of the game's blue windows.
const LOOK: &str = "
.look .sitd { line-height: 1.3; color: var(--gs-text); }
.look .sitd .name { font-size: var(--gs-head); }
.look .sitd button, .look .sitd button.on { background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .sitd .goal { background: var(--gs-window); color: var(--gs-text); padding: calc(var(--mm) * 1.5) calc(var(--mm) * 2); border: none; }
.look .sitd .gold { color: var(--gs-text); }
";

/// On the Duo's lower screen a capital of the text is 28 pixels high, 2 mm, and one of the names 35.
pub const STYLE: Style = Style { sheets: &[SHEET], letters: [5.0, 6.2], look: &[LOOK] };
