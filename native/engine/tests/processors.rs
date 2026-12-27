// SPDX-License-Identifier: GPL-3.0-only
//! Runs every instruction of both processors with random registers and operands, and compares checksums of the results.
//!
//! The checksums record what this code did when they were taken; they are not measured on hardware. After an intended
//! change, compare with the TypeScript console (`tools/compare.ts`) before replacing them.

use mdengine::m68k::{Bus, M68k};
use mdengine::z80::{Z80Bus, Z80};

/// Random numbers (xorshift), and a checksum of the results.
struct Random {
    state: u32,
    sum: u32,
}

impl Random {
    fn next(&mut self) -> u32 {
        self.state ^= self.state << 13;
        self.state ^= self.state >> 17;
        self.state ^= self.state << 5;
        self.state
    }

    /// Half of them are near 0 or -1, where carries and overflows occur.
    fn operand(&mut self) -> u32 {
        let n = self.next();
        if n & 1 == 0 {
            self.next()
        } else {
            ((n as i32) << 1 >> (17 + (n >> 29))) as u32
        }
    }

    fn add(&mut self, value: u32) {
        self.sum = (self.sum.rotate_left(5) ^ value).wrapping_mul(0x9e37_79b1);
    }
}

/// What memory holds at an address. Writes only go into the checksum.
fn contents(addr: u32) -> u32 {
    addr.wrapping_add(0x5bd1).wrapping_mul(0x9e37_79b1) >> 13
}

struct Flat {
    random: Random,
    /// The instruction and its extension words.
    code: [u32; 5],
}

const PC: u32 = 0x1000;

impl Bus for Flat {
    fn read8(&mut self, _cpu: &mut M68k, a: u32) -> u32 {
        contents(a) & 0xff
    }
    fn read16(&mut self, _cpu: &mut M68k, a: u32) -> u32 {
        self.code.get((a.wrapping_sub(PC) / 2) as usize).copied().unwrap_or(contents(a) & 0xffff)
    }
    fn write8(&mut self, _cpu: &mut M68k, a: u32, v: u32) {
        self.random.add(a | v << 24);
    }
    fn write16(&mut self, _cpu: &mut M68k, a: u32, v: u32) {
        self.random.add(a);
        self.random.add(v);
    }
    fn on_irq_ack(&mut self, _cpu: &mut M68k, level: u32) {
        self.random.add(level);
    }
}

#[test]
fn every_instruction_of_the_68000() {
    let group = |group: u32| {
        let mut bus = Flat { random: Random { state: group + 1, sum: 0 }, code: [0; 5] };
        for op in (group << 12..(group + 1) << 12).flat_map(|op| [op; 6]) {
            let mut cpu = M68k::new();
            // Mostly even addresses; an odd one is an address error.
            cpu.r = std::array::from_fn(|n| {
                if n < 8 { bus.random.operand() } else { bus.random.next() & if bus.random.next() & 7 == 0 { !0 } else { !1 } }
            });
            cpu.other_sp = bus.random.next();
            cpu.set_sr(bus.random.next() & 0x271f);
            cpu.irq_level = bus.random.next() & 7;
            cpu.pc = PC;
            bus.code = std::array::from_fn(|n| if n == 0 { op } else { bus.random.operand() & 0xffff });
            cpu.step(&mut bus);
            let state = [cpu.pc, cpu.get_sr(), cpu.other_sp, cpu.cycles as u32, cpu.stopped as u32, cpu.halted as u32];
            cpu.r.into_iter().chain(state).for_each(|value| bus.random.add(value));
        }
        bus.random.sum
    };
    // By the first four bits of the instruction.
    assert_eq!(std::array::from_fn(|n| group(n as u32)), [
        161152372, 2421810568, 131621878, 1525747843, 1093849936, 3713075905, 3210389085, 4001711014, 1117250012, 1224291178,
        3500383579, 2438192, 4197300575, 2124803212, 2982221625, 3596673006u32,
    ]);
}

struct Ports(Random);

impl Z80Bus for Ports {
    fn read(&mut self, _z: &mut Z80, addr: i32) -> i32 {
        self.0.add(addr as u32);
        contents(addr as u32) as i32 & 0xff
    }
    fn write(&mut self, _z: &mut Z80, addr: i32, value: i32) {
        self.0.add((addr << 8 | value) as u32);
    }
    fn port_in(&mut self, _z: &mut Z80, port: i32) -> i32 {
        contents(port as u32) as i32 & 0xff
    }
    fn port_out(&mut self, _z: &mut Z80, port: i32, value: i32) {
        self.0.add((port << 8 | value) as u32);
    }
}

#[test]
fn every_instruction_of_the_z80() {
    let page = |prefix: &[u8]| {
        let mut bus = Ports(Random { state: 1, sum: 0 });
        let mut z = Z80::new();
        for op in (0..=255).flat_map(|op| [op; 24]) {
            let mut byte = || bus.0.operand() as i32 & 0xff;
            for register in [
                &mut z.a, &mut z.f, &mut z.b, &mut z.c, &mut z.d, &mut z.e, &mut z.h, &mut z.l, &mut z.a2, &mut z.f2,
                &mut z.b2, &mut z.c2, &mut z.d2, &mut z.e2, &mut z.h2, &mut z.l2, &mut z.i, &mut z.r,
            ] {
                *register = byte();
            }
            for register in [&mut z.ix, &mut z.iy, &mut z.sp] {
                *register = byte() << 8 | byte();
            }
            (z.pc, z.im) = (0x100 + byte(), byte() % 3);
            (z.iff1, z.iff2, z.irq_line) = (byte() & 1 != 0, byte() & 1 != 0, byte() & 7 == 7);
            (z.halted, z.ei_delay) = (false, byte() & 1 != 0);
            let code: Vec<u8> = prefix.iter().copied().chain([op, byte() as u8, byte() as u8]).collect();
            z.ram[z.pc as usize..][..code.len()].copy_from_slice(&code);
            z.step(&mut bus);
            for value in [
                z.a, z.f, z.b, z.c, z.d, z.e, z.h, z.l, z.a2, z.f2, z.b2, z.c2, z.d2, z.e2, z.h2, z.l2, z.ix, z.iy, z.sp, z.pc,
                z.i, z.get_r(), z.im, z.iff1 as i32, z.iff2 as i32, z.halted as i32, z.ei_delay as i32, z.cycles as i32,
            ] {
                bus.0.add(value as u32);
            }
        }
        z.ram.iter().for_each(|&byte| bus.0.add(byte as u32));
        bus.0.sum
    };
    let pages: [&[u8]; 7] = [&[], &[0xcb], &[0xed], &[0xdd], &[0xfd], &[0xdd, 0xcb, 0x85], &[0xfd, 0xcb, 0x7a]];
    assert_eq!(pages.map(page), [1031154279u32, 2193682589, 947803236, 4109149428, 2627495594, 723147225, 927449654]);
}
