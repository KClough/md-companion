// SPDX-License-Identifier: GPL-3.0-only
//! The game's own routines, run beside the console on a processor of their own that has only the cartridge and 64 KB of
//! work RAM.

use mdengine::m68k::{Bus, M68k};

pub struct Bench {
    pub cpu: M68k,
    pub memory: Memory,
}

pub struct Memory {
    rom: Vec<u8>,
    pub ram: Box<[u8; 0x10000]>,
}

impl Bench {
    pub fn new(rom: Vec<u8>) -> Bench {
        Bench { cpu: M68k::new(), memory: Memory { rom, ram: vec![0; 0x10000].try_into().unwrap() } }
    }

    /// Runs the routine at `at` until it returns, with this place in work RAM as the top of the stack. False when it did
    /// not end within so many instructions.
    pub fn run(&mut self, at: u32, stack: usize, most: u32) -> bool {
        let Bench { cpu, memory } = self;
        memory.ram[stack..stack + 4].fill(0);
        cpu.set_sr(0x2700);
        cpu.r[15] = 0xffff_0000 | stack as u32;
        cpu.pc = at;
        for _ in 0..most {
            if cpu.pc == 0 || cpu.halted || cpu.stopped {
                break;
            }
            cpu.step(memory);
        }
        cpu.pc == 0
    }
}

impl Bus for Memory {
    fn read8(&mut self, _cpu: &mut M68k, at: u32) -> u32 {
        let byte = if at >= 0xe0_0000 { self.ram.get(at as usize & 0xffff) } else { self.rom.get(at as usize) };
        byte.map_or(0xff, |&b| b.into())
    }

    fn read16(&mut self, cpu: &mut M68k, at: u32) -> u32 {
        self.read8(cpu, at & !1) << 8 | self.read8(cpu, at | 1)
    }

    fn write8(&mut self, _cpu: &mut M68k, at: u32, value: u32) {
        if at >= 0xe0_0000 {
            self.ram[at as usize & 0xffff] = value as u8;
        }
    }

    fn write16(&mut self, cpu: &mut M68k, at: u32, value: u32) {
        self.write8(cpu, at & !1, value >> 8);
        self.write8(cpu, at | 1, value);
    }
}
