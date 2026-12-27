// SPDX-License-Identifier: GPL-3.0-only
//! Every line the game's text box shows, caught as the game unpacks it.
//!
//! The game never holds a line in memory. Its text routine unpacks a symbol from the cartridge (or takes a letter of a name
//! or number being inserted), acts on it, and goes back for the next. Two places in that routine are watched, found by the
//! bytes of their instructions, so that another version either matches or is left alone:
//! 1. its first instruction: register D0 holds the message's number;
//! 2. the one after "get next symbol": D0 holds the symbol, a letter, a control code or the end mark.
//! Which letter a symbol is comes from the cartridge too: the game's table from ASCII to symbols, read backwards.

use crate::ram;
use crate::scene::stack_chain;
use shared::Bytes;

/// Symbols from this one on are control codes.
const FIRST_CONTROL: u8 = 0xee;
const NEW_LINE: u8 = 0xef;
const CLEAR: u8 = 0xfb;
const END: u8 = 0xfe;

/// Where callers of the text routine live, by ROM range (US version).
pub const MAIN_BATTLE: i32 = 0x0075e0;
pub static BATTLE_SCENE_CODE: &[i32] = &[0x018000, 0x020000];
pub static MENU_CODE: &[i32] = &[0x010000, 0x018000];
pub static SERVICE_CODE: &[i32] = &[0x020000, 0x022c00];
pub static SCRIPT_CODE: &[i32] = &[0x044000, 0x048000];

/// Where the text routine's parts are.
#[derive(Clone, Copy)]
pub struct Hooks {
    /// Its first instruction.
    pub begin: i32,
    /// The instruction that first looks at each symbol.
    pub symbol: i32,
    /// The game's table of 128 symbols, one for each ASCII character.
    letters: i32,
}

/// Any byte, in `find`.
const ANY: u16 = 0x100;

/// The even address of a run of bytes, unless there is none or more than one.
fn find(rom: &[u8], pattern: &[u16]) -> Option<i32> {
    let mut found = (0..rom.len().saturating_sub(pattern.len()))
        .step_by(2)
        .filter(|&at| pattern.iter().zip(&rom[at..]).all(|(&want, &have)| want == ANY || want == have as u16));
    let first = found.next()?;
    found.next().is_none().then_some(first as i32)
}

pub fn hooks(rom: &[u8]) -> Option<Hooks> {
    // movem.l d0-a6,-(sp) / move.w d0,-(sp) / bsr.w (make the window) / move.w (sp)+,d0 / move.b #1,(typing flag)
    let begin = find(rom, &[0x48, 0xe7, 0xff, 0xfe, 0x3f, 0x00, 0x61, 0x00, ANY, ANY, 0x30, 0x1f, 0x11, 0xfc, 0x00, 0x01])?;
    // cmpi.b #$FE,d0 / beq.s (end) / cmpi.b #$EE,d0 / bcc.w (control codes)
    let symbol = find(rom, &[0x0c, 0x00, 0x00, 0xfe, 0x67, ANY, 0x0c, 0x00, 0x00, 0xee, 0x64, 0x00])?;
    // clr.w d0 / move.b (a1)+,d0 / move.b (a1),d1 / move.l a1,(pointer) / lea table(pc),a1 / move.b (a1,d0.w),d0
    let code = find(rom, &[0x42, 0x40, 0x10, 0x19, 0x12, 0x11, 0x21, 0xc9, ANY, ANY, 0x43, 0xfa, ANY, ANY, 0x10, 0x31, 0x00, 0x00])?;
    let lea = code + 12;
    (begin..=begin + 0x100).contains(&symbol).then(|| Hooks { begin, symbol, letters: lea + rom.s16(lea) })
}

/// The letter of each symbol, or nothing for one the game's table does not name.
pub fn symbol_letters(rom: &[u8], hooks: &Hooks) -> Vec<Option<char>> {
    let mut letters = vec![None; 256];
    // Every character without a glyph stands for the space in the table.
    let space = rom.u8(hooks.letters + 32);
    for c in (33..128).rev() {
        let symbol = rom.u8(hooks.letters + c);
        if symbol != space && symbol < FIRST_CONTROL as i32 {
            letters[symbol as usize] = Some(c as u8 as char);
        }
    }
    letters[space as usize] = Some(' ');
    // Opening and closing quotes, which ASCII does not tell apart; known by the shapes of the glyphs.
    for quote in [0x46, 0x47] {
        letters[quote].get_or_insert('"');
    }
    letters
}

/// Symbols as text: a line break where the game breaks the line, an empty line where it clears the box.
pub fn symbols_to_text(symbols: &[u8], letters: &[Option<char>]) -> String {
    let mut text = String::new();
    for &s in symbols {
        match s {
            NEW_LINE | CLEAR => {
                text.truncate(text.trim_end_matches([' ', '\t']).len());
                text.push_str(if s == CLEAR { "\n\n" } else { "\n" });
            }
            FIRST_CONTROL.. => {}
            _ => match letters.get(s as usize).copied().flatten() {
                Some(letter) => text.push(letter),
                None => text.push_str(&format!("{{{s:x}}}")),
            },
        }
    }
    text.trim().into()
}

/// What kind of message a line is, from the routines on the stack when it was asked for: "battle" for the messages of an
/// attack's scene and of the battle itself, "system" for menus, shops and the church, "dialogue" for what a script says.
fn kind_of(chain: &[i32]) -> &'static str {
    let from = |range: &[i32]| chain.iter().any(|&at| (range[0]..range[1]).contains(&at));
    if from(BATTLE_SCENE_CODE) || chain.first() == Some(&MAIN_BATTLE) && !from(SCRIPT_CODE) {
        "battle"
    } else if from(SERVICE_CODE) || from(MENU_CODE) {
        "system"
    } else {
        "dialogue"
    }
}

/// A finished line.
#[derive(Clone, Debug, PartialEq)]
pub struct Line {
    pub message: i32,
    pub kind: &'static str,
    /// The portrait shown with it.
    pub speaker: Option<i32>,
    pub map: i32,
    pub battle: Option<i32>,
    /// Control codes included, without the end mark.
    pub symbols: Vec<u8>,
}

/// Follows the text routine.
#[derive(Default)]
pub struct Capture {
    /// The line being typed out.
    open: Option<Line>,
}

impl Capture {
    pub fn begin(&mut self, ram: &[u8], rom: &[u8], sp: u32, message: u32) {
        self.open = Some(Line {
            message: (message & 0xffff) as i32,
            kind: kind_of(&stack_chain(ram, rom, sp)),
            speaker: None,
            map: ram.u8(ram::MAP),
            battle: Some(ram.u8(ram::BATTLE)).filter(|&b| b != ram::NO_BATTLE),
            symbols: Vec::new(),
        });
    }

    /// Returns the line when this symbol ends it.
    pub fn symbol(&mut self, ram: &[u8], symbol: u8) -> Option<Line> {
        let line = self.open.as_mut()?;
        // The portrait is in place by the time symbols arrive.
        if line.speaker.is_none() && ram.u16(ram::PORTRAIT_WINDOW) != 0 {
            line.speaker = Some(ram.u16(ram::PORTRAIT)).filter(|&p| p != 0xffff);
        }
        if symbol == END {
            return self.open.take();
        }
        if line.symbols.len() < 2000 {
            line.symbols.push(symbol);
        }
        None
    }

    /// Another moment was loaded: a line half typed belongs to the one left behind.
    pub fn forget(&mut self) {
        self.open = None;
    }
}
