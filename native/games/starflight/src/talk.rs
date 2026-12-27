// SPDX-License-Identifier: GPL-3.0-only
//! What the game tells the player, noted as its text routines run: a line of a message prepared for display, a string drawn at
//! a place of the screen, a fixed layout drawn. The routines are found by their first bytes.

use crate::addresses::addresses_of;
use mdengine::game::Watches;
use mdengine::genesis::Mem;
use mdengine::m68k::M68k;
use shared::Bytes;
use std::sync::Mutex;

const WRAP: &[u8] = &[0x48, 0xe7, 0xe0, 0x60, 0x24, 0x48, 0x43, 0xf8, 0x89, 0x9e, 0x42, 0x41, 0x42, 0x42];
const WRAP_EXIT: &[u8] = &[0x4c, 0xdf, 0x06, 0x07, 0x4e, 0x75];
const WRAP_EXIT_AT: usize = 0x5e;
const LAYOUT: &[u8] = &[0x40, 0xe7, 0x46, 0xfc, 0x27, 0x00, 0x10, 0x18, 0xb0, 0x3c, 0x00, 0xff];
const PRINT: &[u8] = &[0x48, 0xe7, 0xe0, 0x80, 0x46, 0xfc, 0x27, 0x00, 0x4e, 0xb8];
/// Ends a string.
const END: i32 = 0xff;
const LONGEST_LINE: usize = 80;
const LONGEST_PRINT: usize = 60;
/// More than a frame ever has: beyond it nobody is listening.
const MOST: usize = 512;

#[derive(Clone, Debug, PartialEq)]
pub enum Told {
    /// A line of a message: where its text began and where the next line begins, the print routine's flags, the return
    /// addresses on the stack, the characters.
    Line { start: u32, next: u32, flags: i32, stack: [u32; 8], text: Vec<u8> },
    /// A string that is not such a line: its place in video memory, its address, who draws it.
    Print { place: i32, from: u32, caller: u32, text: Vec<u8> },
    Layout { script: u32, caller: u32 },
}

/// The console tells only the picture's code when it reaches an instruction. This is the way from there to the pages.
struct Desk {
    wrap: Option<u32>,
    layout: Option<u32>,
    print: Option<u32>,
    line_buffer: i32,
    flags: i32,
    /// The line being wrapped: its start and the stack.
    open: Option<(u32, [u32; 8])>,
    told: Vec<Told>,
}

static DESK: Mutex<Desk> = Mutex::new(Desk { wrap: None, layout: None, print: None, line_buffer: 0, flags: 0, open: None, told: Vec::new() });

fn find(rom: &[u8], bytes: &[u8]) -> Option<u32> {
    rom.windows(bytes.len()).position(|w| w == bytes).map(|at| at as u32)
}

pub fn power_on(rom: &[u8], watches: &mut Watches) {
    let a = addresses_of(rom);
    let whole = |&at: &u32| rom.get(at as usize + WRAP_EXIT_AT..).is_some_and(|rest| rest.starts_with(WRAP_EXIT));
    let wrap = find(rom, WRAP).filter(whole);
    let (layout, print) = (find(rom, LAYOUT), find(rom, PRINT));
    for at in [wrap, wrap.map(|at| at + WRAP_EXIT_AT as u32), layout, print].into_iter().flatten() {
        watches.code(at);
    }
    if let Ok(mut desk) = DESK.lock() {
        *desk = Desk { wrap, layout, print, line_buffer: a.ram.line_buffer, flags: a.ram.text_flags, open: None, told: Vec::new() };
    }
}

pub fn reached(cpu: &M68k, mem: &Mem) {
    let Ok(mut desk) = DESK.lock() else { return };
    let (pc, ram, stack) = (Some(cpu.pc), &mem.ram[..], cpu.r[15]);
    let long = |n: u32| ram.u32((stack.wrapping_add(n * 4) & 0xffff) as i32);
    let told = if pc == desk.wrap {
        desk.open = Some((cpu.r[8], std::array::from_fn(|n| long(n as u32))));
        return;
    } else if pc == desk.layout {
        Told::Layout { script: cpu.r[8], caller: long(0) }
    } else if pc == desk.print {
        let from = cpu.r[8] & 0xff_ffff;
        // Lines from the line buffer were noted when they were wrapped.
        if from == 0xff_0000 + desk.line_buffer as u32 {
            return;
        }
        let byte = |at: u32| if at >= 0xe0_0000 { ram.u8(at as i32 & 0xffff) } else { mem.rom().get(at as usize).map_or(END, |&b| b as i32) };
        let text: Vec<u8> = (from..).map(byte).take_while(|&b| b != END).take(LONGEST_PRINT).map(|b| b as u8).collect();
        if text.is_empty() {
            return;
        }
        Told::Print { place: cpu.r[0] as i32 & 0xffff, from, caller: long(0), text }
    } else if desk.wrap.is_some_and(|at| cpu.pc == at + WRAP_EXIT_AT as u32) {
        let Some((start, stack)) = desk.open.take() else { return };
        let bytes = (desk.line_buffer..).map(|at| ram.u8(at)).take_while(|&b| b != END);
        let text = bytes.take(LONGEST_LINE).map(|b| b as u8).collect();
        Told::Line { start, next: cpu.r[8], flags: ram.u8(desk.flags), stack, text }
    } else {
        return;
    };
    if desk.told.len() < MOST {
        desk.told.push(told);
    }
}

/// What was told since the last call.
pub fn told() -> Vec<Told> {
    DESK.lock().map(|mut desk| std::mem::take(&mut desk.told)).unwrap_or_default()
}
