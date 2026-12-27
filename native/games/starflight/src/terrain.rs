// SPDX-License-Identifier: GPL-3.0-only
//! The ground of a planet, from the game's own terrain routine.
//!
//! The routine at $003014 takes a cell of the world (x in D6, y in D5) and returns its name-table entry in D7. The game calls
//! it only for cells on the screen. Here it runs for any cell, on a second processor with a copy of work RAM, so that the game
//! is never disturbed. Answers are remembered: a planet's ground does not change while the player is on it.

use crate::addresses::Addresses;
use mdengine::m68k::{Bus, M68k};
use shared::Bytes;
use std::collections::HashMap;

/// The location class of a surface.
const SURFACE: i32 = 4;
/// 1 while the surface is shown zoomed out (landing, the vehicle's Map): one tile for 4 by 4 cells.
const ZOOMED: i32 = 0x82eb;
/// The tiles of the zoomed-out view: this and the kind of ground of every fourth cell (ROM $2EDA).
const ZOOMED_TILES: i32 = 0x600;
/// A stack well below the game's.
const STACK: u32 = 0xf800;
const MOST_STEPS: u32 = 20000;

/// The cartridge and work RAM, without any other hardware.
pub struct Memory {
    rom: Vec<u8>,
    ram: Box<[u8; 0x10000]>,
}

impl Bus for Memory {
    fn read8(&mut self, _cpu: &mut M68k, at: u32) -> u32 {
        if at >= 0xe0_0000 {
            self.ram[at as usize & 0xffff] as u32
        } else {
            self.rom.get(at as usize).copied().unwrap_or(0) as u32
        }
    }
    fn read16(&mut self, cpu: &mut M68k, at: u32) -> u32 {
        self.read8(cpu, at) << 8 | self.read8(cpu, at | 1)
    }
    fn write8(&mut self, _cpu: &mut M68k, at: u32, value: u32) {
        if at >= 0xe0_0000 {
            self.ram[at as usize & 0xffff] = value as u8;
        }
    }
    fn write16(&mut self, cpu: &mut M68k, at: u32, value: u32) {
        self.write8(cpu, at, value >> 8);
        self.write8(cpu, at | 1, value & 0xff);
    }
}

/// The game's terrain routine, called as a library.
pub struct Routine {
    memory: Memory,
    cpu: M68k,
    start: u32,
    end: u32,
}

impl Routine {
    pub fn new(rom: &[u8], a: &Addresses) -> Routine {
        let memory = Memory { rom: rom.to_vec(), ram: vec![0; 0x10000].try_into().unwrap() };
        Routine { memory, cpu: M68k::new(), start: a.rom.terrain_routine as u32, end: a.rom.terrain_return as u32 }
    }

    pub fn sync(&mut self, ram: &[u8]) {
        self.memory.ram.copy_from_slice(&ram[..0x10000]);
    }

    /// The name-table entry of a cell, or its kind of ground with `kind`.
    pub fn ask(&mut self, x: i32, y: i32, kind: bool) -> i32 {
        let cpu = &mut self.cpu;
        (cpu.halted, cpu.stopped, cpu.irq_level) = (false, false, 0);
        cpu.set_sr(0x2700);
        cpu.r = [0; 16];
        (cpu.r[5], cpu.r[6], cpu.r[7]) = (y as u32, x as u32, kind as u32);
        self.memory.ram[STACK as usize..][..4].copy_from_slice(&self.end.to_be_bytes());
        cpu.r[15] = 0xffff_0000 | STACK;
        cpu.pc = self.start;
        for _ in 0..MOST_STEPS {
            if cpu.pc == self.end || cpu.halted {
                break;
            }
            cpu.step(&mut self.memory);
        }
        (cpu.r[7] & 0xffff) as i32
    }
}

#[derive(Default)]
pub struct Terrain {
    routine: Option<Box<Routine>>,
    /// The routine has the work RAM of this frame.
    synced: bool,
    cells: HashMap<u32, i32>,
    mask: [i32; 2],
    pub zoomed: bool,
    /// The world pixel at the top-left of the console's picture, and the scroll of plane A that goes with it.
    pub world: [i32; 2],
    pub scroll: [i32; 2],
}

impl Terrain {
    /// To be called before each frame. True on a surface.
    pub fn update(&mut self, ram: &[u8], a: &Addresses) -> bool {
        self.synced = false;
        if ram.u8(a.ram.location_class + 1) != SURFACE {
            self.cells.clear();
            return false;
        }
        let mask = [ram.u16(a.ram.mask_x), ram.u16(a.ram.mask_y)];
        let zoomed = ram.u8(a.work(ZOOMED)) == 1;
        if (mask, zoomed) != (self.mask, self.zoomed) {
            self.cells.clear();
            (self.mask, self.zoomed) = (mask, zoomed);
        }
        let shift = if zoomed { 2 } else { 0 };
        self.world = [a.ram.fine_x, a.ram.fine_y].map(|at| ram.u16(at) >> shift);
        self.scroll = [a.ram.scroll_x, a.ram.scroll_y].map(|at| ram.u16(at));
        !mask.contains(&0)
    }

    /// Another moment was loaded: it may be on another planet of the same size.
    pub fn forget(&mut self) {
        self.cells.clear();
    }

    /// The name-table entry of a cell of the picture, as the game would draw it.
    pub fn cell(&mut self, rom: &[u8], ram: &[u8], a: &Addresses, x: i32, y: i32) -> i32 {
        let step = if self.zoomed { 4 } else { 1 };
        let (x, y) = (x * step & self.mask[0], y * step & self.mask[1]);
        let key = (y << 16 | x) as u32;
        if let Some(&entry) = self.cells.get(&key) {
            return entry;
        }
        let routine = self.routine.get_or_insert_with(|| Box::new(Routine::new(rom, a)));
        if !self.synced {
            routine.sync(ram);
            self.synced = true;
        }
        let entry = if self.zoomed { ZOOMED_TILES + routine.ask(x, y, true) } else { routine.ask(x, y, false) };
        self.cells.insert(key, entry);
        entry
    }
}
