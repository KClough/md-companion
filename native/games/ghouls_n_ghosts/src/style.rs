// SPDX-License-Identifier: GPL-3.0-only
//! The pages' style, and the game's look, read from the cartridge: the status display's letters and figures (packed at
//! $55240), its line of colours, and the small frame round TIME.

use crate::code::Code;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::Look;
use mdpages::unpack::nemesis;
use shared::Bytes;

const FONT_AT: usize = 0x55240;
const FONT_TILES: usize = 182;
/// Where the game puts the font in video memory; the frame's pieces are tiles of it.
const FONT_TILE: usize = 0x54a;
/// A to Z without J, Q, V, X and Z, then the two marks of the font; digits from 26, the colon at 36.
const LETTERS: &[u8] = b"ABCDEFGHIKLMNOPRSTUWY-!";
const DIGITS_AT: usize = 26;
/// Letters and marks the game has none of, drawn here in the manner of its own (two pixels thick, seven rows): a
/// character per tile, kept past the font's block.
const OWN_AT: usize = 200;
const OWN: [(char, [u8; 7]); 13] = [
    ('J', [0x3e, 0x0c, 0x0c, 0x0c, 0xcc, 0xcc, 0x78]),
    ('Q', [0x7c, 0xc6, 0xc6, 0xc6, 0xde, 0xcc, 0x76]),
    ('V', [0xc6, 0xc6, 0xc6, 0x6c, 0x6c, 0x38, 0x10]),
    ('X', [0xc6, 0x6c, 0x38, 0x38, 0x6c, 0xc6, 0xc6]),
    ('Z', [0xfe, 0x0c, 0x18, 0x30, 0x60, 0xc0, 0xfe]),
    ('.', [0, 0, 0, 0, 0, 0x60, 0x60]),
    (',', [0, 0, 0, 0, 0x60, 0x60, 0xc0]),
    ('?', [0x78, 0xcc, 0x0c, 0x18, 0x30, 0x00, 0x30]),
    ('\'', [0x60, 0x60, 0xc0, 0, 0, 0, 0]),
    ('(', [0x18, 0x30, 0x60, 0x60, 0x60, 0x30, 0x18]),
    (')', [0x60, 0x30, 0x18, 0x18, 0x18, 0x30, 0x60]),
    ('+', [0, 0x30, 0x30, 0xfc, 0x30, 0x30, 0]),
    ('/', [0x06, 0x0c, 0x18, 0x30, 0x60, 0xc0, 0x80]),
];
const FACE: u8 = 7;

const FACTS: StyleFacts = StyleFacts {
    text: FACE,
    back: 0,
    // The figures are white; the letters' shadow is red.
    edges: &[2],
    shadows: &[8],
    // The frame round TIME: corners, the line along the top and foot, the line down the sides, nothing in the middle.
    // Its top corners stop short of the word, so the foot's corners stand at the top too, turned over.
    frame: Some([0x1571, 0x1572, 0x1d71, 0x570, 0x54a, 0xd70, 0x571, 0x572, 0xd71]),
    frame_line: Some(0),
    accents: &[("white", 0, 2), ("red", 0, 8)],
    capitals: true,
    ..StyleFacts::new(FONT_TILE, OWN_AT + OWN.len(), |code| match code {
        OWN_AT.. => OWN.get(code - OWN_AT).map(|own| own.0),
        DIGITS_AT..36 => char::from_digit((code - DIGITS_AT) as u32, 10),
        36 => Some(':'),
        _ => code.checked_sub(1).and_then(|i| LETTERS.get(i)).map(|&c| c as char),
    })
};

/// The look straight from the cartridge; none when it holds something else there.
pub fn look(rom: &[u8], code: &Code) -> Option<Look> {
    let font = nemesis(rom, FONT_AT, FONT_TILES).filter(|font| font.len() == FONT_TILES * 32)?;
    // The line's first colour is number 1.
    let line = code.hud_colours - 2;
    if rom.u16(line + 4) != 0xeee || rom.u16(line + 14) != 0x0ae || rom.u16(line + 16) != 0x00e {
        return None;
    }
    let mut vram = vec![0; 0x10000];
    vram[FONT_TILE * 32..][..font.len()].copy_from_slice(&font);
    for (n, (_, rows)) in OWN.iter().enumerate() {
        let at = (FONT_TILE + OWN_AT + n) * 32;
        for (y, bits) in rows.iter().enumerate() {
            for x in 0..8 {
                if bits & (0x80 >> x) != 0 {
                    vram[at + y * 4 + (x >> 1)] |= if x & 1 != 0 { FACE } else { FACE << 4 };
                }
            }
        }
    }
    let mut cram = [0; 64];
    for (i, colour) in cram.iter_mut().enumerate().take(16).skip(1) {
        *colour = rom.u16(line + i as i32 * 2) as u16;
    }
    read_from(&FACTS, &Source { vram: &vram, cram: &cram, reg: &[0; 24] })
}

pub const STYLE: &str = "
.gg { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.6); height: 100%; box-sizing: border-box; padding: calc(var(--mm) * 1.2); font-size: calc(var(--mm) * 5); line-height: 1.15; color: #f4ecd8; }
.gg b { color: #ffd75a; }
.gg .top { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 1em; font-size: calc(var(--mm) * 6); }
.gg .table { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.gg .row { display: flex; align-items: center; }
.gg .row div { flex: none; box-sizing: border-box; padding: 0.05em 0.3em; }
.gg .row .name { width: calc(var(--mm) * 32); }
.gg .row .n { width: calc(var(--mm) * 25); text-align: center; font-weight: bold; }
.gg .row .harm { width: calc(var(--mm) * 18); }
.gg .row .does { flex: 1; min-width: 0; }
.gg .row.th { color: #f0a060; }
.gg .row.held { background: #7a1c14; color: #ffffff; }
.gg .row.held .name { font-weight: bold; }
.gg .ask { flex: none; display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 1.6); }
.gg button { flex: 1 1 calc(var(--mm) * 60); display: flex; flex-direction: column; min-height: calc(var(--mm) * 12); padding: 0.3em 0.5em; text-align: left; color: #f4ecd8; background: #16243f; border: 2px solid #6f8fd0; border-radius: calc(var(--mm) * 1.4); }
.gg button .big { font-size: calc(var(--mm) * 6); font-weight: bold; }
.gg button.off { align-items: center; justify-content: center; text-align: center; font-weight: bold; }
.gg.journey { align-items: center; justify-content: center; padding: 0; text-align: center; }
.gg.journey .room { flex: 1; width: 100%; min-height: 0; }
";

pub const LOOK: &str = "
.look .gg, .look .gg div, .look .gg span { color: var(--gs-text); font-size: var(--gs-body); }
.look .gg { line-height: 1.2; }
.look .gg b, .look .gg .th div, .look .gg .row .n { color: var(--gs-white); font-size: var(--gs-body); }
.look .gg .top b, .look .gg button span.big { font-size: var(--gs-head); }
.look .gg .row.held { background: var(--gs-red); }
.look .gg .row.held div { color: var(--gs-white); }
.look .gg button { background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
";
