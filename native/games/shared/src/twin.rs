// SPDX-License-Identifier: GPL-3.0-only
//! A second 68000 with a copy of the cartridge and a copy of work RAM, and nothing else of the console. It runs one of the
//! game's own routines once more, for example to find what that leaves out of the console's picture. The player's console is
//! only read.

use mdengine::m68k::{Bus, M68k};

struct Copies {
    rom: Vec<u8>,
    ram: Box<[u8; 0x10000]>,
    strayed: bool,
}

/// Work RAM is mirrored from $E00000 on. What lies outside both copies reads as 0, and writes to it do nothing.
const RAM: u32 = 0xe0_0000;

impl Bus for Copies {
    fn read8(&mut self, _cpu: &mut M68k, at: u32) -> u32 {
        let byte = if at >= RAM { self.ram.get(at as usize & 0xffff) } else { self.rom.get(at as usize) };
        self.strayed |= byte.is_none();
        byte.copied().unwrap_or(0) as u32
    }
    fn read16(&mut self, cpu: &mut M68k, at: u32) -> u32 {
        self.read8(cpu, at) << 8 | self.read8(cpu, at + 1)
    }
    fn write8(&mut self, _cpu: &mut M68k, at: u32, value: u32) {
        if at >= RAM {
            self.ram[at as usize & 0xffff] = value as u8;
        } else {
            self.strayed = true;
        }
    }
    fn write16(&mut self, cpu: &mut M68k, at: u32, value: u32) {
        self.write8(cpu, at, value >> 8);
        self.write8(cpu, at + 1, value);
    }
}

pub struct Twin {
    copies: Copies,
    pub cpu: M68k,
}

impl Twin {
    /// `rom` may differ from the player's cartridge where the routine is to do something else.
    pub fn new(rom: Vec<u8>) -> Twin {
        Twin { copies: Copies { rom, ram: Box::new([0; 0x10000]), strayed: false }, cpu: M68k::new() }
    }

    pub fn rom(&self) -> &[u8] {
        &self.copies.rom
    }

    pub fn ram(&self) -> &[u8; 0x10000] {
        &self.copies.ram
    }

    pub fn ram_mut(&mut self) -> &mut [u8; 0x10000] {
        &mut self.copies.ram
    }

    /// Begins at `pc` with these registers and no interrupts.
    pub fn start(&mut self, pc: u32, r: [u32; 16]) {
        self.cpu = M68k::new();
        self.copies.strayed = false;
        (self.cpu.r, self.cpu.pc) = (r, pc);
    }

    /// Whether something outside both copies was read or written since `start`.
    pub fn strayed(&self) -> bool {
        self.copies.strayed
    }

    /// One instruction, for a caller that steps in where the routine asks for what the copies do not have.
    pub fn step(&mut self) {
        self.cpu.step(&mut self.copies);
    }

    /// Runs until the processor is at `end`, calling `seen` before each instruction, which may change the copy of
    /// work RAM. False when it does not get there in this many instructions.
    pub fn run(&mut self, end: u32, most: usize, mut seen: impl FnMut(&M68k, &mut [u8; 0x10000])) -> bool {
        for _ in 0..most {
            if self.cpu.pc == end {
                return true;
            }
            if self.cpu.halted || self.cpu.stopped {
                return false;
            }
            seen(&self.cpu, &mut self.copies.ram);
            self.cpu.step(&mut self.copies);
        }
        self.cpu.pc == end
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_routine_runs_to_its_return_on_the_copies() {
        // addq.w #1,$8000.w and rts. The short address is $FFFF8000, in work RAM.
        let mut twin = Twin::new(vec![0x52, 0x78, 0x80, 0x00, 0x4e, 0x75]);
        let mut r = [0; 16];
        r[15] = 0xffff_fe00;
        twin.ram_mut()[0x8001] = 4;
        twin.ram_mut()[0xfe02] = 0x20;
        twin.start(0, r);
        assert!(twin.run(0x2000, 10, |_, _| {}));
        assert_eq!(twin.ram()[0x8001], 5);
        twin.start(0, r);
        assert!(!twin.run(0x3000, 2, |_, _| {}));
    }
}
