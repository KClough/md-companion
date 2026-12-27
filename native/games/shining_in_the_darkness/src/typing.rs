// SPDX-License-Identifier: GPL-3.0-only
//! Enters a typed name on the naming screen of a new adventure.

use crate::panels::{decode_name, NAME_ADDR};
use shared::nameentry::{Grid, Marker, NameEntry, Prompt, B, C};
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

/// The stack while the screen waits for a button: where its top is, and the return addresses at two depths.
const STACK: u32 = 0xffd8;
const WAITS: u32 = 0x637e;
const CALLER: (i32, u32) = (0xffe0, 0x9c94c);

fn marker(now: &Moment) -> Option<Marker> {
    let ram = now.m.ram;
    let open = now.cpu.r[15] & 0xffff == STACK && ram.u32(CALLER.0) == CALLER.1 && ram.u32(STACK as i32) == WAITS;
    let y = ram.u8(0x3a10);
    // The row of wide keys has a column of its own.
    open.then(|| Marker { x: ram.u8(if y == 3 { 0x3a14 } else { 0x3a0c }), y, text: decode_name(ram, NAME_ADDR) })
}

static NAME: Grid = Grid {
    rows: &["ABCDEFGHI", "JKLMNOPQR", "STUVWXYZ"],
    limit: 5,
    wrap: None,
    accept: C,
    erase: B,
    end: (2, 3),
    read: marker,
};

struct Typing(NameEntry);

impl Hand for Typing {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        self.0.frame(now, held)
    }

    fn cancel(&mut self) {
        self.0.cancel();
    }

    fn said(&mut self) -> Option<String> {
        self.0.said()
    }

    fn prompt(&self, now: &Moment) -> Option<Prompt> {
        self.0.prompt(now)
    }

    fn typed(&mut self, now: &Moment, text: &str) -> String {
        self.0.enter(now, text)
    }

    fn busy(&self) -> bool {
        self.0.busy()
    }
}

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| crate::tables::fits(rom).then(|| Box::new(Typing(NameEntry::new(&NAME))) as Box<dyn Hand>),
};
