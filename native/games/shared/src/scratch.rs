// SPDX-License-Identifier: GPL-3.0-only
//! Runs one of a cartridge's own routines on a second 68000, to decompress what the cartridge holds. It sees the cartridge
//! and a work RAM of its own, nothing else.

use mdengine::m68k::{Bus, M68k};
use std::rc::Rc;

const RAM: u32 = 0xff_0000;
/// Where `run`'s stack begins, and the address the routine returns to: nothing is ever executed there.
const STACK: u32 = 0xf000;
const BACK: u32 = 0xff_ffe0;

struct Memory {
    rom: Rc<[u8]>,
    ram: Vec<u8>,
    /// Something else was read or written.
    fault: bool,
}

impl Memory {
    fn byte(&mut self, at: u32) -> u32 {
        let byte = if at >= RAM { self.ram.get((at & 0xffff) as usize) } else { self.rom.get(at as usize) };
        self.fault |= byte.is_none();
        byte.map_or(0, |b| u32::from(*b))
    }

    fn put(&mut self, at: u32, value: u32) {
        match self.ram.get_mut((at & 0xffff) as usize) {
            Some(byte) if at >= RAM => *byte = value as u8,
            _ => self.fault = true,
        }
    }
}

impl Bus for Memory {
    fn read8(&mut self, _cpu: &mut M68k, at: u32) -> u32 {
        self.byte(at & 0xff_ffff)
    }
    fn read16(&mut self, _cpu: &mut M68k, at: u32) -> u32 {
        let at = at & 0xff_ffff;
        self.byte(at) << 8 | self.byte(at | 1)
    }
    fn write8(&mut self, _cpu: &mut M68k, at: u32, value: u32) {
        self.put(at & 0xff_ffff, value);
    }
    fn write16(&mut self, _cpu: &mut M68k, at: u32, value: u32) {
        let at = at & 0xff_ffff;
        self.put(at, value >> 8);
        self.put(at | 1, value);
    }
}

/// Runs the routine at `start` with `d0`, on 64 KB of work RAM as given. Returns what it left there; none when it touched
/// anything else or did not return within `steps` instructions.
pub fn run(rom: &Rc<[u8]>, ram: Vec<u8>, start: u32, d0: u32, steps: usize) -> Option<Vec<u8>> {
    let mut registers = [0; 16];
    registers[0] = d0;
    execute(rom, ram, start, STACK, &mut registers, steps, true)
}

/// The same with the stack at `stack` in work RAM, and with these registers, D0-D7 then A0-A7, which are left as the
/// routine leaves them; A7 is set here. What it touches outside its work RAM, a sound port for one, is not there: reads give
/// 0, writes are lost and the routine goes on.
pub fn call(rom: &Rc<[u8]>, ram: Vec<u8>, start: u32, stack: u32, registers: &mut [u32; 16], steps: usize) -> Option<Vec<u8>> {
    execute(rom, ram, start, stack, registers, steps, false)
}

/// `strict`: none as soon as something outside is touched.
fn execute(rom: &Rc<[u8]>, mut ram: Vec<u8>, start: u32, stack: u32, registers: &mut [u32; 16], steps: usize, strict: bool) -> Option<Vec<u8>> {
    ram.resize(0x10000, 0);
    ram[stack as usize..][..4].copy_from_slice(&BACK.to_be_bytes());
    let mut memory = Memory { rom: rom.clone(), ram, fault: false };
    let mut cpu = M68k::new();
    cpu.r = *registers;
    cpu.r[15] = 0xffff_0000 | stack;
    cpu.pc = start;
    for _ in 0..steps {
        if cpu.pc & 0xff_ffff == BACK {
            *registers = cpu.r;
            return Some(memory.ram);
        }
        cpu.step(&mut memory);
        if strict && memory.fault || cpu.halted {
            break;
        }
    }
    None
}

#[cfg(test)]
mod tests {
    #[test]
    fn it_returns_what_the_routine_wrote() {
        // move.w d0,$ffff1000.l; rts
        let mut rom = vec![0u8; 0x200];
        rom[0x100..0x108].copy_from_slice(&[0x33, 0xc0, 0xff, 0xff, 0x10, 0x00, 0x4e, 0x75]);
        let ram = super::run(&rom.into(), Vec::new(), 0x100, 0x1234, 10).unwrap();
        assert_eq!(ram[0x1000..0x1002], [0x12, 0x34]);
        assert!(super::run(&vec![0x4e; 0x10].into(), Vec::new(), 0x100, 0, 10).is_none());
    }
}
