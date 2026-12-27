// SPDX-License-Identifier: GPL-3.0-only
//! The game's own menus on the screen: which one is open, where its entries stand, and which is lit. A menu counts only while
//! the game waits in that menu's loop and the picture shows the light where the game's variables have it.

use crate::addresses::Addresses;
use crate::orders::CREW_ROWS;
use crate::waits::{calls, waiting_at};
use mdengine::renderer::{name_table_a, name_table_b, PLANE_CELLS};
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::Machine;

/// A part of the console's own picture, in pixels: left, top, width, height.
pub type Rect = [i32; 4];

/// How the light moves.
#[derive(Clone, Debug, PartialEq)]
pub enum Model {
    /// Up and down by one; `wraps`: round the ends.
    List { wraps: bool },
    /// The starport's buttons: left and right to the next that can be chosen, round the ends; up and down by `columns`, and
    /// nowhere without a button there. When `upright`, up and down do what left and right do otherwise.
    Buttons { columns: i32, upright: bool, off: Vec<bool> },
}

#[derive(Clone, Debug, PartialEq)]
pub struct Menu {
    /// The same key, the same menu.
    pub key: (&'static str, i32, i32),
    /// The entries on the screen, from the top; for the buttons in the game's order.
    pub entries: Vec<Rect>,
    /// The one lit.
    pub index: usize,
    /// The entries scrolled off above.
    pub top: usize,
    pub model: Model,
    /// False where the choosing button throws the entry away without a question (the cargo lists): a tap only lights it.
    pub chooses: bool,
}

/// Tiles of the font: nothing, the side of a box, the cursor.
const BLANK: i32 = 0;
pub(crate) const SIDE: i32 = 0x27;
const CURSOR: i32 = 0x34;

/// A plane of cells, with the number of its scroll values.
#[derive(Clone, Copy)]
pub(crate) struct Plane {
    base: i32,
    which: usize,
}

/// The screen as it stands now.
pub(crate) struct Screen<'a> {
    vdp: &'a Vdp,
    font: i32,
}

impl Screen<'_> {
    pub(crate) fn of<'a>(m: &Machine<'a>, a: &Addresses) -> Screen<'a> {
        Screen { vdp: m.vdp, font: a.ram.font_words.iter().map(|&at| m.ram.u16(at)).sum::<i32>() & 0x7ff }
    }

    fn size(&self) -> (i32, i32) {
        let size = self.vdp.reg[16] as usize;
        (PLANE_CELLS[size & 3], PLANE_CELLS[size >> 4 & 3])
    }

    fn panels(&self) -> Plane {
        Plane { base: name_table_b(self.vdp), which: 1 }
    }

    /// The plane, column and row of an address in video memory. Plane B's table is the higher one in every scene.
    pub(crate) fn place(&self, at: i32) -> Option<(Plane, i32, i32)> {
        let (w, h) = self.size();
        [self.panels(), Plane { base: name_table_a(self.vdp), which: 0 }].into_iter().find_map(|plane| {
            let off = at - plane.base;
            (off >= 0 && off < w * 2 * h && off & 1 == 0).then_some((plane, off % (w * 2) >> 1, off / (w * 2)))
        })
    }

    fn cell(&self, plane: Plane, column: i32, row: i32) -> i32 {
        let (w, h) = self.size();
        self.vdp.vram.u16(plane.base + ((row & (h - 1)) * w + (column & (w - 1))) * 2 & 0xffff)
    }

    pub(crate) fn palette(&self, plane: Plane, column: i32, row: i32) -> i32 {
        self.cell(plane, column, row) >> 13 & 3
    }

    pub(crate) fn letter(&self, plane: Plane, column: i32, row: i32) -> i32 {
        (self.cell(plane, column, row) & 0x7ff) - self.font
    }

    /// Where cells are in the picture. None when they are not wholly in it, or do not stand on the picture's own cells.
    pub(crate) fn rect(&self, plane: Plane, column: i32, row: i32, wide: i32, high: i32) -> Option<Rect> {
        let reg = &self.vdp.reg;
        if reg[11] & 4 != 0 {
            return None;
        }
        let (w, h) = self.size();
        let y = row * 8 - (self.vdp.vsram[plane.which] & 0x3ff) as i32 & (h * 8 - 1);
        if y & 7 != 0 || y + high * 8 > 224 {
            return None;
        }
        let line = match reg[11] & 3 {
            0 => 0,
            3 => y,
            _ => y & !7,
        };
        let table = ((reg[13] & 0x3f) as i32) << 10;
        let scroll = self.vdp.vram.u16(table + line * 4 + plane.which as i32 * 2 & 0xffff) & 0x3ff;
        let x = column * 8 + scroll & (w * 8 - 1);
        (x & 7 == 0 && x + wide * 8 <= 320).then_some([x, y, wide * 8, high * 8])
    }

    /// The part of a box that a row crosses, from side to side, by a column inside it.
    fn box_row(&self, row: i32, inside: i32) -> Option<Rect> {
        let is_side = |column: &i32| self.letter(self.panels(), *column, row) == SIDE;
        let from = ((inside - 2).max(0)..inside).rev().find(is_side)?;
        let to = (inside + 1..40).find(is_side)?;
        self.rect(self.panels(), from, row, to - from + 1, 1)
    }
}

/// A list whose cursor is a letter on the panels' plane, in a box.
struct Marked {
    id: &'static str,
    row: i32,
    column: i32,
    index: i32,
    count: i32,
    top: i32,
    wraps: bool,
    chooses: bool,
}

/// A list of the starport, whose lit row has another palette: the address of its first cell and the cells lit.
struct Lit {
    key: (&'static str, i32, i32),
    at: i32,
    wide: i32,
    index: i32,
    count: i32,
    top: i32,
    wraps: bool,
    palette: i32,
}

pub struct Menus {
    a: &'static Addresses,
}

impl Menus {
    /// None on a cartridge whose loops do not wait where they are known to.
    pub fn new(rom: &[u8], a: &'static Addresses) -> Option<Menus> {
        let r = &a.rom;
        let one = [
            r.list_wait,
            r.encounter_list_wait,
            r.flight_idle,
            r.title_wait,
            r.surface_list_wait,
            r.six_list_wait,
            r.long_list_wait,
            r.treat_wait,
            r.starport_list_wait,
            r.train_wait,
            r.directory_wait,
        ];
        let mut waits = one.iter().chain(&r.button_waits).chain(&r.trade_buy_waits).chain(&r.trade_sell_waits);
        let is_known = rom.len() > 0x40000
            && rom.u32(r.wait_frame) == 0x2038_8006
            && rom.u16(r.read_pad) == 0x4a38
            && waits.all(|&ret| calls(rom, ret, r.wait_frame))
            && calls(rom, r.pause_after_pad, r.read_pad)
            && calls(rom, r.pause_caller, r.pause_routine);
        is_known.then_some(Menus { a })
    }

    /// The buttons the game saw held when it last read the controller.
    pub fn seen(&self, ram: &[u8]) -> u32 {
        ram.u8(self.a.ram.pad_held) as u32
    }

    /// Whether the game waits for a frame, in a menu or anywhere else; otherwise it is at work.
    pub fn is_waiting(&self, m: &Machine) -> bool {
        waiting_at(m.rom, m.ram, self.a).is_some()
    }

    /// The key of the list of the crew's stations, which `C` opens in flight.
    pub fn stations(&self) -> (&'static str, i32, i32) {
        ("flight", self.a.rom.crew_draw, CREW_ROWS - 1)
    }

    /// In flight with nothing open.
    pub fn is_flying(&self, m: &Machine) -> bool {
        waiting_at(m.rom, m.ram, self.a).is_some_and(|wait| wait.ret == self.a.rom.flight_idle)
    }

    /// The menu the game waits in; none when that is not certain.
    pub fn read(&self, m: &Machine) -> Option<Menu> {
        let (ram, r, v) = (m.ram, &self.a.rom, &self.a.ram);
        let word = |at: i32| ram.u16(at);
        let s = Screen::of(m, self.a);
        let (row, total) = (word(v.row_index), word(v.list_total));
        let marked = |id, row, column, index, count| Marked { id, row, column, index, count, top: 0, wraps: true, chooses: true };
        // Seven rows of these two are on the screen.
        let scrolling = |id, at, column| {
            let list = marked(id, at, column, word(v.list_row), (total - row).min(7));
            ((1..=200).contains(&total) && row < total).then(|| Marked { top: row, wraps: false, chooses: false, ..list })
        };
        let Some(wait) = waiting_at(m.rom, ram, self.a) else {
            // On a planet, and in one kind of flight, this menu shows but answers only to Start.
            let answers = ram.u8(v.location_class + 1) != 4 && word(v.flight_mode) == 0;
            return (answers && self.is_paused(ram)).then(|| self.marked(&s, marked("pause", 10, 8, row, 3)))?;
        };
        match wait.ret {
            at if at == r.list_wait => self.cursor_list(&s, ram, "flight"),
            at if at == r.encounter_list_wait => self.cursor_list(&s, ram, "encounter"),
            at if at == r.title_wait => self.marked(&s, marked("title", 18, 8, row, word(v.list_last) + 1)),
            at if at == r.surface_list_wait => self.marked(&s, scrolling("surface", 9, 8)?),
            at if at == r.long_list_wait => self.marked(&s, scrolling("long", 10, 1)?),
            at if at == r.six_list_wait => self.marked(&s, marked("six", 8, 10, word(v.list_row), 6)),
            at if at == r.treat_wait => self.marked(&s, marked("treat", 7, 10, row, total)),
            at if r.button_waits.contains(&at) => self.buttons(&s, m),
            at if at == r.starport_list_wait => {
                let first = word(v.starport_list_addr);
                let wide = word(v.starport_list_width) + 1;
                self.lit(&s, Lit { key: ("starport", first, total), at: first, wide, index: row, count: total + 1, top: 0, wraps: true, palette: 0 })
            }
            at if at == r.train_wait => {
                self.lit(&s, Lit { key: ("train", 0, 0), at: 0x2808, wide: 15, index: row, count: 5, top: 0, wraps: true, palette: 0 })
            }
            at if r.trade_buy_waits.contains(&at) || r.trade_sell_waits.contains(&at) => {
                let key = (if r.trade_buy_waits.contains(&at) { "buy" } else { "sell" }, 0, 0);
                let top = word(v.trade_scroll);
                self.lit(&s, Lit { key, at: 0x2804, wide: 36, index: row, count: (total - top).min(10), top, wraps: false, palette: 0 })
            }
            at if at == r.directory_wait => {
                let top = word(v.entry_value);
                self.lit(&s, Lit { key: ("directory", 0, 0), at: 0x2502, wide: 37, index: row, count: total, top, wraps: false, palette: 1 })
            }
            _ => None,
        }
    }

    /// Whether the game is in the loop of the menu that Start opens in flight: the loop's return address is on the stack, and
    /// under it where the frame interrupt found the processor, in the loop or in one of the two routines it calls.
    fn is_paused(&self, ram: &[u8]) -> bool {
        let (r, v) = (&self.a.rom, &self.a.ram);
        let slot = (v.stack_low..=v.stack_top).rev().step_by(2).find(|&slot| ram.address(slot) == r.pause_caller);
        slot.map(|slot| ram.address(slot - 4)).is_some_and(|under| {
            under == r.pause_after_pad || under == r.pause_after_draw || (r.pause_loop[0]..=r.pause_loop[1]).contains(&under)
        })
    }

    /// The crew's stations and their orders, on a planet and in encounters too: rows in a box, with a small sprite beside the
    /// one lit.
    fn cursor_list(&self, s: &Screen, ram: &[u8], id: &'static str) -> Option<Menu> {
        let v = &self.a.ram;
        let (lit, last) = (ram.u16(v.list_row), ram.u16(v.list_last));
        if (lit | last) & 7 != 0 || lit > last || last > 8 * 15 {
            return None;
        }
        let (x, y) = (ram.u16(v.cursor_x) - 128, ram.u16(v.cursor_y) - 128);
        let column = ram.u8(v.box_column);
        let is_there = column & 1 == 0 && x == column * 4 + 4 && y & 7 == 0 && y >= 0;
        let sprite = v.sprite_shadow;
        let is_drawn = ram.u16(sprite) == y + 128 + lit
            && ram.u16(sprite + 6) == x + 128
            && ram.u16(sprite + 4) & 0x7ff == s.font + CURSOR;
        if !is_there || !is_drawn {
            return None;
        }
        let row = |n: i32| {
            // The panels' plane does not scroll here: the box is where the sprite is.
            s.box_row(y / 8 + n, column / 2 + 1).filter(|r| r[1] == y + n * 8 && r[0] == column / 2 * 8)
        };
        Some(Menu {
            key: (id, ram.address(v.list_draw), last / 8),
            entries: (0..=last / 8).map(row).collect::<Option<_>>()?,
            index: lit as usize / 8,
            top: 0,
            model: Model::List { wraps: true },
            chooses: true,
        })
    }

    fn marked(&self, s: &Screen, l: Marked) -> Option<Menu> {
        if !(1..=12).contains(&l.count) || l.index >= l.count {
            return None;
        }
        let row = |n: i32| {
            let mark = if n == l.index { CURSOR } else { BLANK };
            s.box_row(l.row + n, l.column).filter(|_| s.letter(s.panels(), l.column, l.row + n) == mark)
        };
        Some(Menu {
            key: (l.id, l.count, 0),
            entries: (0..l.count).map(row).collect::<Option<_>>()?,
            index: l.index as usize,
            top: l.top as usize,
            model: Model::List { wraps: l.wraps },
            chooses: l.chooses,
        })
    }

    fn lit(&self, s: &Screen, l: Lit) -> Option<Menu> {
        if !(1..=31).contains(&l.count) || l.index >= l.count || !(1..=40).contains(&l.wide) {
            return None;
        }
        let (plane, column, first) = s.place(l.at)?;
        let row = |n: i32| {
            let is_lit = s.palette(plane, column, first + n) == l.palette;
            s.rect(plane, column, first + n, l.wide, 1).filter(|_| is_lit == (n == l.index))
        };
        Some(Menu {
            key: l.key,
            entries: (0..l.count).map(row).collect::<Option<_>>()?,
            index: l.index as usize,
            top: l.top as usize,
            model: Model::List { wraps: l.wraps },
            chooses: true,
        })
    }

    /// The starport's buttons, 8 cells by 2: a table in the cartridge has their places, and the lit one is in palette 1.
    fn buttons(&self, s: &Screen, m: &Machine) -> Option<Menu> {
        let (ram, v) = (m.ram, &self.a.ram);
        let (table, last, index) = (ram.address(v.button_table), ram.u16(v.button_last), ram.u16(v.button_index));
        if last > 11 || index > last || table < 0x200 || table + (last + 1) * 6 > m.rom.len() as i32 {
            return None;
        }
        let button = |n: i32| {
            let (plane, column, row) = s.place(m.rom.u16(table + n * 6))?;
            let is_lit = s.palette(plane, column, row) == 1;
            s.rect(plane, column, row, 8, 2).filter(|_| is_lit == (n == index))
        };
        let entries = (0..=last).map(button).collect::<Option<_>>()?;
        let off: Vec<bool> = (0..=last).map(|n| ram.u8(v.button_disabled + n) != 0).collect();
        let is_off = off[index as usize];
        let model = Model::Buttons { columns: ram.u16(v.button_cols), upright: ram.u16(v.button_vertical) != 0, off };
        let menu = Menu { key: ("buttons", table, last), entries, index: index as usize, top: 0, model, chooses: true };
        (!is_off).then_some(menu)
    }
}
