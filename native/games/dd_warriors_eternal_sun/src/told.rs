// SPDX-License-Identifier: GPL-3.0-only
//! What the game's own routines tell as they run: a new party, a save, a load, a conversation, a thing picked up. After
//! the frame none of it can be read from work RAM.
//!
//! It is only the picture that hears of single instructions, so the picture passes them on, and the watch of the play
//! takes them from here.

use crate::party::{DUNGEON_X, DUNGEON_Y, PARTY};
use crate::places::{FACES, SHOWN};
use crate::watch::{hash, instant, Instant};
use mdengine::game::Watches;
use mdengine::genesis::Board;
use mdengine::m68k::M68k;
use shared::Bytes;
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};
use std::sync::{Mutex, PoisonError};

/// A new party begins.
const NEW_GAME: u32 = 0x17158;
/// The vertical interrupt, once a frame: until then nothing of the party has changed since the frame before.
const INTERRUPT: u32 = 0x9e6;
/// A save is written (d2 its slot); a load asks for its slot (a0); the load is in.
const SAVE_DONE: u32 = 0x9a6a;
const LOAD_FROM: u32 = 0x9b10;
const LOAD_DONE: u32 = 0x9b16;
/// Somebody in the castle or the valley begins to speak (d6 four times their number), and a thing is picked up (d1 its
/// type).
const SPEAKS: u32 = 0xd350;
const PICKED_UP: u32 = 0x212ae;
const ALL: [u32; 7] = [NEW_GAME, INTERRUPT, SAVE_DONE, LOAD_FROM, LOAD_DONE, SPEAKS, PICKED_UP];

/// The part of work RAM a save holds, whole.
const SAVED_AT: i32 = 0x8c82;
const SAVED: usize = 0x702;
/// Where slot 0 begins in the save memory, as the game counts it; the cartridge's own bytes begin two earlier.
const FIRST_SLOT: usize = 11;
/// Where a new party stands. The game fills every slot at the first power-on with one that stands there, so loading such
/// a slot misses no beginning.
const START: u32 = 0x0a60_0f60;

/// A slot of the save memory and a sum of its bytes.
#[derive(Clone, Debug, PartialEq)]
pub struct Slot {
    pub slot: usize,
    pub sum: String,
    /// It holds a party that has not left its first place.
    pub start: bool,
}

/// What one frame told.
#[derive(Default)]
pub struct Told {
    pub begins: bool,
    pub saved: Option<Slot>,
    pub loaded: Option<Slot>,
    /// Who spoke, by number.
    pub heard: Vec<i32>,
    /// What was picked up: its type, and below ground the square as "column,row".
    pub picked: Vec<(i32, String)>,
    /// The moment the frame on screen began from.
    pub drawn: Option<Instant>,
}

static TOLD: Mutex<Told> =
    Mutex::new(Told { begins: false, saved: None, loaded: None, heard: Vec::new(), picked: Vec::new(), drawn: None });
/// The slot a load asked for: the load may end in a later frame.
static LOADING: AtomicUsize = AtomicUsize::new(0);
/// The lists stop here when nobody takes them.
const MOST: usize = 100;

/// Everything told since the last call.
pub fn take() -> Told {
    std::mem::take(&mut *TOLD.lock().unwrap_or_else(PoisonError::into_inner))
}

pub fn power_on(watches: &mut Watches) {
    take();
    ALL.iter().for_each(|&at| watches.code(at));
}

fn slot_of(battery: &[u8], slot: usize) -> Slot {
    let from = (FIRST_SLOT + 2).saturating_add(slot.saturating_mul(SAVED));
    let bytes = battery.get(from..).unwrap_or(&[]);
    let bytes = &bytes[..bytes.len().min(SAVED)];
    let start = bytes.u32(PARTY + 0x20 - SAVED_AT) == START;
    Slot { slot, sum: hash(bytes.iter().map(|&b| u32::from(b))), start }
}

pub fn reached(cpu: &M68k, board: &Board) {
    if !ALL.contains(&cpu.pc) {
        return;
    }
    let mut told = TOLD.lock().unwrap_or_else(PoisonError::into_inner);
    let mem = &board.mem;
    let ram = &mem.ram[..];
    let word = |r: usize| (cpu.r[r] & 0xffff) as usize;
    match cpu.pc {
        NEW_GAME => told.begins = true,
        INTERRUPT => told.drawn = Some(instant(ram, mem.rom())),
        SAVE_DONE => told.saved = Some(slot_of(&mem.battery, word(2))),
        LOAD_FROM => LOADING.store(word(8).saturating_sub(FIRST_SLOT) / SAVED, Relaxed),
        LOAD_DONE => told.loaded = Some(slot_of(&mem.battery, LOADING.load(Relaxed))),
        SPEAKS if told.heard.len() < MOST => told.heard.push(word(6) as i32 >> 2),
        PICKED_UP if told.picked.len() < MOST => {
            let below = ram.u16(SHOWN) == FACES;
            let square = below.then(|| format!("{},{}", ram.u16(DUNGEON_X) >> 3, ram.u16(DUNGEON_Y) >> 3));
            told.picked.push((word(1) as i32, square.unwrap_or_default()));
        }
        _ => {}
    }
}
