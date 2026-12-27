// SPDX-License-Identifier: GPL-3.0-only
//! Enters a typed name, and notes which part of the pause menu is open: that is told by the loop the processor waits in,
//! which only the game's hand sees.

use crate::builds::{Build, Confirm};
use crate::inventory::Menu;
use shared::nameentry::{letters, Grid, Marker, NameEntry, Prompt, A, B, C};
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;
use std::cell::Cell;

// The hand and the pages of a game run on one thread, and only one game at a time.
thread_local!(static MENU: Cell<Option<Menu>> = const { Cell::new(None) });

/// The part of the menu that was open as the last frame began.
pub fn menu() -> Option<Menu> {
    MENU.get()
}

/// The top of the stack while the name screen waits, what A1 holds then, the marker's column and row, and the name.
const STACK: i32 = 0x0be6;
const PLACE: u32 = 0xff3fac;
const COLUMN: i32 = 0x3fad;
const ROW: i32 = 0x3faf;
const NAME: i32 = 0x0d7b;
const LONGEST: usize = 3;

fn marker(now: &Moment) -> Option<Marker> {
    let (ram, r) = (now.m.ram, &now.cpu.r);
    // The stack is right on few frames, so the cartridge is seldom looked at.
    if r[15] & 0xffff != STACK as u32 {
        return None;
    }
    let build = Build::of(now.m.rom)?;
    let open = ram.address(STACK) == build.name_wait && r[10] & 0xff_ffff == build.name_text as u32 && r[9] & 0xff_ffff == PLACE;
    open.then(|| Marker { x: ram.u8(COLUMN), y: ram.u8(ROW), text: letters(ram, NAME, LONGEST) })
}

const fn grid(accept: u32, erase: u32) -> Grid {
    Grid {
        rows: &["ABCDEFGH", "IJKLMNOP", "QRSTUVWX", "YZ?!-."],
        limit: LONGEST,
        wrap: None,
        accept,
        erase,
        end: (6, 3),
        read: marker,
    }
}

static WESTERN: Grid = grid(B, C);
static JAPANESE: Grid = grid(A, B);

struct Ear {
    name: NameEntry,
    build: &'static Build,
}

impl Hand for Ear {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        MENU.set(Menu::open(now.m.ram, now.cpu.pc as i32 & 0xff_ffff, self.build));
        self.name.frame(now, held)
    }

    fn cancel(&mut self) {
        MENU.set(None);
        self.name.cancel();
    }

    fn said(&mut self) -> Option<String> {
        self.name.said()
    }

    fn prompt(&self, now: &Moment) -> Option<Prompt> {
        self.name.prompt(now)
    }

    fn typed(&mut self, now: &Moment, text: &str) -> String {
        self.name.enter(now, text)
    }

    fn busy(&self) -> bool {
        self.name.busy()
    }
}

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| {
        let build = Build::of(rom)?;
        let grid = if build.confirm == Confirm::A { &JAPANESE } else { &WESTERN };
        Some(Box::new(Ear { name: NameEntry::new(grid), build }))
    },
};
