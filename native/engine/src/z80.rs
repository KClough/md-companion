// SPDX-License-Identifier: GPL-3.0-only
//! Zilog Z80 interpreter. Each instruction adds its T-states after it has run.
//!
//! Not modelled: the internal WZ register (so flag bits 3 and 5 after BIT n,(HL) and after the block I/O instructions
//! are approximate), and bus timing inside an instruction. There is no NMI: the Genesis does not connect it.

/// Addresses and ports are 16 bits. Values are unsigned bytes.
pub trait Z80Bus {
    fn read(&mut self, z: &mut Z80, addr: i32) -> i32;
    fn write(&mut self, z: &mut Z80, addr: i32, value: i32);
    fn port_in(&mut self, z: &mut Z80, port: i32) -> i32;
    fn port_out(&mut self, z: &mut Z80, port: i32, value: i32);
}

const FC: i32 = 0x01;
const FN: i32 = 0x02;
const FP: i32 = 0x04;
const FX: i32 = 0x08;
const FH: i32 = 0x10;
const FY: i32 = 0x20;
const FZ: i32 = 0x40;
const FS: i32 = 0x80;
const FXY: i32 = FX | FY;

/// What an interrupt acknowledge reads: nothing on the Genesis drives the data bus then.
const FLOATING_BUS: i32 = 0xff;
/// Addresses below this are in the Z80's own RAM; the rest are on the bus.
const RAM_END: i32 = 0x4000;
/// The longest loop checked for being idle, in bytes from its start to the end of its jump.
const LOOP_BYTES: i32 = 64;

const fn flag_table(parity: bool) -> [u8; 256] {
    let mut t = [0u8; 256];
    let mut v = 0usize;
    while v < 256 {
        let mut f = v as i32 & (FS | FXY);
        if v == 0 {
            f |= FZ;
        }
        if parity && v.count_ones() & 1 == 0 {
            f |= FP;
        }
        t[v] = f as u8;
        v += 1;
    }
    t
}
static SZ: [u8; 256] = flag_table(false);
static SZP: [u8; 256] = flag_table(true);

/// Sign, zero and bits 3 and 5 of a byte.
#[inline(always)]
fn sz(v: i32) -> i32 {
    SZ[(v & 0xff) as usize] as i32
}

/// The same with parity.
#[inline(always)]
fn szp(v: i32) -> i32 {
    SZP[(v & 0xff) as usize] as i32
}

/// `repr(C)` keeps the registers at small offsets from the start.
#[repr(C)]
pub struct Z80 {
    pub a: i32,
    pub f: i32,
    pub b: i32,
    pub c: i32,
    pub d: i32,
    pub e: i32,
    pub h: i32,
    pub l: i32,
    /// The alternate set: A' F' B' C' D' E' H' L'.
    pub a2: i32,
    pub f2: i32,
    pub b2: i32,
    pub c2: i32,
    pub d2: i32,
    pub e2: i32,
    pub h2: i32,
    pub l2: i32,
    pub ix: i32,
    pub iy: i32,
    pub sp: i32,
    pub pc: i32,
    pub i: i32,
    /// Refresh register: the low 7 bits count instruction fetches (the rest is overflow).
    pub r: i32,
    pub iff1: bool,
    pub iff2: bool,
    pub im: i32,
    pub halted: bool,
    /// Set by EI: a pending interrupt waits for one more instruction.
    pub ei_delay: bool,
    /// The maskable interrupt line. Level sensitive: the hardware raises and lowers it.
    pub irq_line: bool,
    /// Running total of T-states (clock cycles).
    pub cycles: i64,
    /// The caller runs instructions until `cycles` reaches this. HALT, EI and short backward jumps set it to 0, so that
    /// the caller checks them.
    pub until: i64,
    /// For detecting idle loops. Cleared by every instruction that does more than compute the main registers from the
    /// main registers and RAM: writes, bus accesses, the ED page, the alternate registers. Only the caller sets it.
    pub plain: bool,
    r_high: i32,
    /// 8 KB, mirrored between address 0 and $3FFF, accessed without calling the bus.
    pub ram: [u8; 0x2000],
}

impl Z80 {
    /// AF and SP start with all bits set; the other registers, which are undefined, start at 0.
    pub const fn new() -> Self {
        Z80 {
            a: 0xff,
            f: 0xff,
            b: 0,
            c: 0,
            d: 0,
            e: 0,
            h: 0,
            l: 0,
            a2: 0,
            f2: 0,
            b2: 0,
            c2: 0,
            d2: 0,
            e2: 0,
            h2: 0,
            l2: 0,
            ix: 0,
            iy: 0,
            sp: 0xffff,
            pc: 0,
            i: 0,
            r: 0,
            iff1: false,
            iff2: false,
            im: 0,
            halted: false,
            ei_delay: false,
            irq_line: false,
            cycles: 0,
            until: 0,
            plain: false,
            r_high: 0,
            ram: [0; 0x2000],
        }
    }

    #[inline]
    fn read<B: Z80Bus>(&mut self, bus: &mut B, addr: i32) -> i32 {
        if addr < RAM_END {
            return self.ram[(addr & 0x1fff) as usize] as i32;
        }
        self.read_bus(bus, addr)
    }

    #[cold]
    #[inline(never)]
    fn read_bus<B: Z80Bus>(&mut self, bus: &mut B, addr: i32) -> i32 {
        self.plain = false;
        bus.read(self, addr)
    }

    #[inline]
    fn write<B: Z80Bus>(&mut self, bus: &mut B, addr: i32, value: i32) {
        self.plain = false;
        if addr < RAM_END {
            self.ram[(addr & 0x1fff) as usize] = value as u8;
        } else {
            self.write_bus(bus, addr, value);
        }
    }

    #[cold]
    #[inline(never)]
    fn write_bus<B: Z80Bus>(&mut self, bus: &mut B, addr: i32, value: i32) {
        bus.write(self, addr, value);
    }

    /// Reset sets AF and SP as at power-on and leaves the other general registers alone.
    pub fn reset(&mut self) {
        self.a = 0xff;
        self.f = 0xff;
        self.sp = 0xffff;
        self.pc = 0;
        self.i = 0;
        self.r = 0;
        self.r_high = 0;
        self.iff1 = false;
        self.iff2 = false;
        self.im = 0;
        self.halted = false;
        self.ei_delay = false;
    }

    pub fn get_r(&self) -> i32 {
        (self.r & 0x7f) | self.r_high
    }

    #[inline]
    pub fn bc(&self) -> i32 {
        (self.b << 8) | self.c
    }

    #[inline]
    pub fn de(&self) -> i32 {
        (self.d << 8) | self.e
    }

    #[inline]
    pub fn hl(&self) -> i32 {
        (self.h << 8) | self.l
    }

    #[inline]
    pub fn af(&self) -> i32 {
        (self.a << 8) | self.f
    }

    #[inline]
    fn inc_r(&mut self) {
        self.r = self.r.wrapping_add(1);
    }

    /// Executes one instruction, or accepts one interrupt.
    pub fn step<B: Z80Bus>(&mut self, bus: &mut B) {
        if self.irq_line && self.iff1 && !self.ei_delay {
            self.accept_irq(bus);
        } else {
            self.ei_delay = false;
            if self.halted {
                self.inc_r();
                self.cycles += 4;
            } else {
                self.next(bus);
            }
        }
    }

    /// Executes one instruction. The caller must know that no interrupt is due, the processor is not halted and
    /// `ei_delay` is false.
    #[inline(always)]
    pub fn next<B: Z80Bus>(&mut self, bus: &mut B) {
        self.inc_r();
        let op = self.fetch8(bus);
        self.exec(bus, op);
    }

    fn accept_irq<B: Z80Bus>(&mut self, bus: &mut B) {
        self.halted = false;
        self.iff1 = false;
        self.iff2 = false;
        self.inc_r(); // The interrupt acknowledge is an M1 cycle.
        self.push16(bus, self.pc);
        if self.im == 2 {
            self.pc = self.read16(bus, (self.i << 8) | FLOATING_BUS);
            self.cycles += 19;
        } else {
            // Mode 0 runs the opcode on the data bus; $FF is RST $38, which is what mode 1 does.
            self.pc = 0x38;
            self.cycles += 13;
        }
    }

    #[inline]
    fn fetch8<B: Z80Bus>(&mut self, bus: &mut B) -> i32 {
        let v = self.read(bus, self.pc);
        self.pc = (self.pc + 1) & 0xffff;
        v
    }

    /// A short backward jump may be an idle loop: the caller is made to check.
    #[inline(always)]
    fn jump(&mut self, to: i32) {
        if (0..LOOP_BYTES).contains(&(self.pc - to)) {
            self.until = 0;
        }
        self.pc = to;
    }

    #[inline]
    fn fetch16<B: Z80Bus>(&mut self, bus: &mut B) -> i32 {
        let pc = self.pc;
        self.pc = (pc + 2) & 0xffff;
        if pc < RAM_END - 1 {
            let byte = |at: i32| self.ram[(at & 0x1fff) as usize] as i32;
            return byte(pc) | byte(pc + 1) << 8;
        }
        self.read16(bus, pc)
    }

    /// A displacement byte, sign extended.
    #[inline]
    fn fetch_d<B: Z80Bus>(&mut self, bus: &mut B) -> i32 {
        let v = self.read(bus, self.pc);
        self.pc = (self.pc + 1) & 0xffff;
        (v << 24) >> 24
    }

    #[inline(never)]
    fn read16<B: Z80Bus>(&mut self, bus: &mut B, a: i32) -> i32 {
        self.read(bus, a) | (self.read(bus, (a + 1) & 0xffff) << 8)
    }

    fn write16<B: Z80Bus>(&mut self, bus: &mut B, a: i32, v: i32) {
        self.write(bus, a, v & 0xff);
        self.write(bus, (a + 1) & 0xffff, v >> 8);
    }

    fn push16<B: Z80Bus>(&mut self, bus: &mut B, v: i32) {
        self.sp = (self.sp - 1) & 0xffff;
        self.write(bus, self.sp, v >> 8);
        self.sp = (self.sp - 1) & 0xffff;
        self.write(bus, self.sp, v & 0xff);
    }

    fn pop16<B: Z80Bus>(&mut self, bus: &mut B) -> i32 {
        let lo = self.read(bus, self.sp);
        let hi = self.read(bus, (self.sp + 1) & 0xffff);
        self.sp = (self.sp + 2) & 0xffff;
        (hi << 8) | lo
    }

    /// 0 B, 1 C, 2 D, 3 E, 4 H, 5 L, 6 the byte at (HL), 7 A.
    #[inline(always)]
    fn get_reg<B: Z80Bus>(&mut self, bus: &mut B, n: i32) -> i32 {
        match n {
            0 => self.b,
            1 => self.c,
            2 => self.d,
            3 => self.e,
            4 => self.h,
            5 => self.l,
            6 => self.read(bus, self.hl()),
            _ => self.a,
        }
    }

    #[inline(always)]
    fn set_reg<B: Z80Bus>(&mut self, bus: &mut B, n: i32, v: i32) {
        match n {
            0 => self.b = v,
            1 => self.c = v,
            2 => self.d = v,
            3 => self.e = v,
            4 => self.h = v,
            5 => self.l = v,
            6 => self.write(bus, self.hl(), v),
            _ => self.a = v,
        }
    }

    /// 0 BC, 1 DE, 2 HL, 3 SP.
    #[inline(always)]
    fn get_pair(&self, n: i32) -> i32 {
        match n {
            0 => self.bc(),
            1 => self.de(),
            2 => self.hl(),
            _ => self.sp,
        }
    }

    #[inline(always)]
    fn set_pair(&mut self, n: i32, v: i32) {
        match n {
            0 => {
                self.b = v >> 8;
                self.c = v & 0xff;
            }
            1 => {
                self.d = v >> 8;
                self.e = v & 0xff;
            }
            2 => {
                self.h = v >> 8;
                self.l = v & 0xff;
            }
            _ => self.sp = v,
        }
    }

    /// 0 NZ, 1 Z, 2 NC, 3 C, 4 PO, 5 PE, 6 P, 7 M.
    #[inline(always)]
    fn cond(&self, n: i32) -> bool {
        match n {
            0 => (self.f & FZ) == 0,
            1 => (self.f & FZ) != 0,
            2 => (self.f & FC) == 0,
            3 => (self.f & FC) != 0,
            4 => (self.f & FP) == 0,
            5 => (self.f & FP) != 0,
            6 => (self.f & FS) == 0,
            _ => (self.f & FS) != 0,
        }
    }

    #[inline(always)]
    fn add8(&mut self, v: i32, carry: i32) {
        let a = self.a;
        let r = a + v + carry;
        self.f = sz(r) | (r >> 8) | ((a ^ v ^ r) & FH) | ((((a ^ r) & (v ^ r)) >> 5) & FP);
        self.a = r & 0xff;
    }

    #[inline(always)]
    fn sub8(&mut self, v: i32, carry: i32) {
        let a = self.a;
        let r = a - v - carry;
        self.f = sz(r) | ((r >> 8) & FC) | FN | ((a ^ v ^ r) & FH) | ((((a ^ v) & (a ^ r)) >> 5) & FP);
        self.a = r & 0xff;
    }

    #[inline(always)]
    fn cp8(&mut self, v: i32) {
        let a = self.a;
        let r = a - v;
        // Bits 3 and 5 come from the operand, not the result.
        self.f = (sz(r) & (FS | FZ))
            | (v & FXY)
            | ((r >> 8) & FC)
            | FN
            | ((a ^ v ^ r) & FH)
            | ((((a ^ v) & (a ^ r)) >> 5) & FP);
    }

    /// 0 ADD, 1 ADC, 2 SUB, 3 SBC, 4 AND, 5 XOR, 6 OR, 7 CP: all on A.
    #[inline(always)]
    fn alu(&mut self, kind: i32, v: i32) {
        match kind {
            0 => self.add8(v, 0),
            1 => self.add8(v, self.f & FC),
            2 => self.sub8(v, 0),
            3 => self.sub8(v, self.f & FC),
            4 => {
                self.a &= v;
                self.f = szp(self.a) | FH;
            }
            5 => {
                self.a ^= v;
                self.f = szp(self.a);
            }
            6 => {
                self.a |= v;
                self.f = szp(self.a);
            }
            _ => self.cp8(v),
        }
    }

    #[inline(always)]
    fn inc8(&mut self, v: i32) -> i32 {
        let r = (v + 1) & 0xff;
        self.f = (self.f & FC)
            | sz(r)
            | (if (r & 0x0f) == 0 { FH } else { 0 })
            | (if r == 0x80 { FP } else { 0 });
        r
    }

    #[inline(always)]
    fn dec8(&mut self, v: i32) -> i32 {
        let r = (v - 1) & 0xff;
        self.f = (self.f & FC)
            | FN
            | sz(r)
            | (if (r & 0x0f) == 0x0f { FH } else { 0 })
            | (if r == 0x7f { FP } else { 0 });
        r
    }

    fn add16(&mut self, a: i32, v: i32) -> i32 {
        let r = a + v;
        self.f = (self.f & (FS | FZ | FP)) | (((a ^ v ^ r) >> 8) & FH) | (r >> 16) | ((r >> 8) & FXY);
        r & 0xffff
    }

    fn adc_hl(&mut self, v: i32) {
        let hl = self.hl();
        let r = hl + v + (self.f & FC);
        self.f = (((hl ^ v ^ r) >> 8) & FH)
            | ((r >> 16) & FC)
            | ((r >> 8) & (FS | FXY))
            | (if (r & 0xffff) == 0 { FZ } else { 0 })
            | ((((hl ^ r) & (v ^ r) & 0x8000) >> 13) & FP);
        self.h = (r >> 8) & 0xff;
        self.l = r & 0xff;
    }

    fn sbc_hl(&mut self, v: i32) {
        let hl = self.hl();
        let r = hl - v - (self.f & FC);
        self.f = FN
            | (((hl ^ v ^ r) >> 8) & FH)
            | ((r >> 16) & FC)
            | ((r >> 8) & (FS | FXY))
            | (if (r & 0xffff) == 0 { FZ } else { 0 })
            | ((((hl ^ v) & (hl ^ r) & 0x8000) >> 13) & FP);
        self.h = (r >> 8) & 0xff;
        self.l = r & 0xff;
    }

    /// The CB page's shifts: 0 RLC, 1 RRC, 2 RL, 3 RR, 4 SLA, 5 SRA, 6 SLL, 7 SRL.
    fn shift(&mut self, kind: i32, v: i32) -> i32 {
        let r;
        let c;
        match kind {
            0 => {
                c = v >> 7;
                r = ((v << 1) | c) & 0xff;
            }
            1 => {
                c = v & 1;
                r = (v >> 1) | (c << 7);
            }
            2 => {
                c = v >> 7;
                r = ((v << 1) | (self.f & FC)) & 0xff;
            }
            3 => {
                c = v & 1;
                r = (v >> 1) | ((self.f & FC) << 7);
            }
            4 => {
                c = v >> 7;
                r = (v << 1) & 0xff;
            }
            5 => {
                c = v & 1;
                r = (v >> 1) | (v & 0x80);
            }
            6 => {
                c = v >> 7;
                r = ((v << 1) | 1) & 0xff;
            }
            _ => {
                c = v & 1;
                r = v >> 1;
            }
        }
        self.f = szp(r) | c;
        r
    }

    /// BIT: `xy` supplies flag bits 3 and 5 (the operand for a register, an address byte otherwise).
    fn bit(&mut self, n: i32, v: i32, xy: i32) {
        let set = (v >> n) & 1;
        self.f = (self.f & FC)
            | FH
            | (if set != 0 { if n == 7 { FS } else { 0 } } else { FZ | FP })
            | (xy & FXY);
    }

    fn daa(&mut self) {
        let mut a = self.a;
        let mut correction = 0;
        let mut carry = self.f & FC;
        if (self.f & FH) != 0 || (a & 0x0f) > 9 {
            correction = 0x06;
        }
        if carry != 0 || a > 0x99 {
            correction |= 0x60;
            carry = FC;
        }
        let half;
        if (self.f & FN) != 0 {
            half = if (self.f & FH) != 0 && (a & 0x0f) < 6 { FH } else { 0 };
            a = (a - correction) & 0xff;
        } else {
            half = if (a & 0x0f) > 9 { FH } else { 0 };
            a = (a + correction) & 0xff;
        }
        self.f = szp(a) | carry | half | (self.f & FN);
        self.a = a;
    }

    #[inline(always)]
    fn exec<B: Z80Bus>(&mut self, bus: &mut B, op: i32) {
        Handlers::<B>::OPS[(op & 0xff) as usize](self, bus);
    }

    /// Inlined separately for each opcode, so that the decoding is resolved at compile time.
    #[inline(always)]
    fn exec_main<B: Z80Bus>(&mut self, bus: &mut B, op: i32) {
        let y = (op >> 3) & 7;
        let z = op & 7;
        match op >> 6 {
            1 => {
                if op == 0x76 {
                    self.halted = true;
                    self.until = 0;
                    self.cycles += 4;
                    return;
                }
                let v = self.get_reg(bus, z);
                self.set_reg(bus, y, v);
                self.cycles += if y == 6 || z == 6 { 7 } else { 4 };
            }
            2 => {
                let v = self.get_reg(bus, z);
                self.alu(y, v);
                self.cycles += if z == 6 { 7 } else { 4 };
            }
            0 => self.exec_low(bus, y, z),
            _ => self.exec_high(bus, y, z),
        }
    }

    /// Opcodes $00-$3F.
    #[inline(always)]
    fn exec_low<B: Z80Bus>(&mut self, bus: &mut B, y: i32, z: i32) {
        match z {
            0 => {
                if y == 0 {
                    self.cycles += 4; // NOP
                } else if y == 1 {
                    // EX AF,AF'
                    self.plain = false;
                    core::mem::swap(&mut self.a, &mut self.a2);
                    core::mem::swap(&mut self.f, &mut self.f2);
                    self.cycles += 4;
                } else if y == 2 {
                    // DJNZ
                    let d = self.fetch_d(bus);
                    self.b = (self.b - 1) & 0xff;
                    if self.b != 0 {
                        self.jump((self.pc + d) & 0xffff);
                        self.cycles += 13;
                    } else {
                        self.cycles += 8;
                    }
                } else {
                    // JR and JR cc
                    let d = self.fetch_d(bus);
                    if y == 3 || self.cond(y - 4) {
                        self.jump((self.pc + d) & 0xffff);
                        self.cycles += 12;
                    } else {
                        self.cycles += 7;
                    }
                }
            }
            1 => {
                if (y & 1) != 0 {
                    let r = self.add16(self.hl(), self.get_pair(y >> 1));
                    self.h = r >> 8;
                    self.l = r & 0xff;
                    self.cycles += 11;
                } else {
                    let v = self.fetch16(bus);
                    self.set_pair(y >> 1, v);
                    self.cycles += 10;
                }
            }
            2 => match y {
                0 => {
                    self.write(bus, self.bc(), self.a);
                    self.cycles += 7;
                }
                1 => {
                    self.a = self.read(bus, self.bc());
                    self.cycles += 7;
                }
                2 => {
                    self.write(bus, self.de(), self.a);
                    self.cycles += 7;
                }
                3 => {
                    self.a = self.read(bus, self.de());
                    self.cycles += 7;
                }
                4 => {
                    let addr = self.fetch16(bus);
                    self.write16(bus, addr, self.hl());
                    self.cycles += 16;
                }
                5 => {
                    let addr = self.fetch16(bus);
                    let v = self.read16(bus, addr);
                    self.h = v >> 8;
                    self.l = v & 0xff;
                    self.cycles += 16;
                }
                6 => {
                    let addr = self.fetch16(bus);
                    self.write(bus, addr, self.a);
                    self.cycles += 13;
                }
                _ => {
                    let addr = self.fetch16(bus);
                    self.a = self.read(bus, addr);
                    self.cycles += 13;
                }
            },
            3 => {
                let v = self.get_pair(y >> 1) + if (y & 1) != 0 { -1 } else { 1 };
                self.set_pair(y >> 1, v & 0xffff);
                self.cycles += 6;
            }
            4 => {
                let v = self.get_reg(bus, y);
                let r = self.inc8(v);
                self.set_reg(bus, y, r);
                self.cycles += if y == 6 { 11 } else { 4 };
            }
            5 => {
                let v = self.get_reg(bus, y);
                let r = self.dec8(v);
                self.set_reg(bus, y, r);
                self.cycles += if y == 6 { 11 } else { 4 };
            }
            6 => {
                let v = self.fetch8(bus);
                self.set_reg(bus, y, v);
                self.cycles += if y == 6 { 10 } else { 7 };
            }
            _ => {
                self.cycles += 4;
                let a = self.a;
                match y {
                    0 => {
                        let c = a >> 7; // RLCA
                        self.a = ((a << 1) | c) & 0xff;
                        self.f = (self.f & (FS | FZ | FP)) | c | (self.a & FXY);
                    }
                    1 => {
                        let c = a & 1; // RRCA
                        self.a = (a >> 1) | (c << 7);
                        self.f = (self.f & (FS | FZ | FP)) | c | (self.a & FXY);
                    }
                    2 => {
                        let c = a >> 7; // RLA
                        self.a = ((a << 1) | (self.f & FC)) & 0xff;
                        self.f = (self.f & (FS | FZ | FP)) | c | (self.a & FXY);
                    }
                    3 => {
                        let c = a & 1; // RRA
                        self.a = (a >> 1) | ((self.f & FC) << 7);
                        self.f = (self.f & (FS | FZ | FP)) | c | (self.a & FXY);
                    }
                    4 => self.daa(),
                    5 => {
                        self.a = a ^ 0xff; // CPL
                        self.f = (self.f & (FS | FZ | FP | FC)) | FH | FN | (self.a & FXY);
                    }
                    6 => {
                        self.f = (self.f & (FS | FZ | FP)) | FC | (a & FXY); // SCF
                    }
                    _ => {
                        // CCF
                        self.f = (self.f & (FS | FZ | FP))
                            | (if (self.f & FC) != 0 { FH } else { FC })
                            | (a & FXY);
                    }
                }
            }
        }
    }

    /// Opcodes $C0-$FF.
    #[inline(always)]
    fn exec_high<B: Z80Bus>(&mut self, bus: &mut B, y: i32, z: i32) {
        match z {
            0 => {
                if self.cond(y) {
                    self.pc = self.pop16(bus);
                    self.cycles += 11;
                } else {
                    self.cycles += 5;
                }
            }
            1 => {
                if (y & 1) == 0 {
                    let v = self.pop16(bus);
                    if y == 6 {
                        self.a = v >> 8;
                        self.f = v & 0xff;
                    } else {
                        self.set_pair(y >> 1, v);
                    }
                    self.cycles += 10;
                } else if y == 1 {
                    self.pc = self.pop16(bus); // RET
                    self.cycles += 10;
                } else if y == 3 {
                    // EXX
                    self.plain = false;
                    core::mem::swap(&mut self.b, &mut self.b2);
                    core::mem::swap(&mut self.c, &mut self.c2);
                    core::mem::swap(&mut self.d, &mut self.d2);
                    core::mem::swap(&mut self.e, &mut self.e2);
                    core::mem::swap(&mut self.h, &mut self.h2);
                    core::mem::swap(&mut self.l, &mut self.l2);
                    self.cycles += 4;
                } else if y == 5 {
                    self.pc = self.hl(); // JP (HL)
                    self.cycles += 4;
                } else {
                    self.sp = self.hl(); // LD SP,HL
                    self.cycles += 6;
                }
            }
            2 => {
                let target = self.fetch16(bus);
                if self.cond(y) {
                    self.jump(target);
                }
                self.cycles += 10;
            }
            3 => match y {
                0 => {
                    let target = self.fetch16(bus);
                    self.jump(target);
                    self.cycles += 10;
                }
                1 => self.exec_cb(bus),
                2 => {
                    let port = (self.a << 8) | self.fetch8(bus);
                    bus.port_out(self, port, self.a);
                    self.cycles += 11;
                }
                3 => {
                    let port = (self.a << 8) | self.fetch8(bus);
                    self.a = bus.port_in(self, port) & 0xff;
                    self.cycles += 11;
                }
                4 => {
                    let v = self.read16(bus, self.sp); // EX (SP),HL
                    self.write16(bus, self.sp, self.hl());
                    self.h = v >> 8;
                    self.l = v & 0xff;
                    self.cycles += 19;
                }
                5 => {
                    core::mem::swap(&mut self.d, &mut self.h); // EX DE,HL
                    core::mem::swap(&mut self.e, &mut self.l);
                    self.cycles += 4;
                }
                6 => {
                    self.iff1 = false; // DI
                    self.iff2 = false;
                    self.cycles += 4;
                }
                _ => {
                    self.iff1 = true; // EI: interrupts are taken after the instruction that follows
                    self.iff2 = true;
                    self.ei_delay = true;
                    self.until = 0;
                    self.cycles += 4;
                }
            },
            4 => {
                let target = self.fetch16(bus);
                if self.cond(y) {
                    self.push16(bus, self.pc);
                    self.pc = target;
                    self.cycles += 17;
                } else {
                    self.cycles += 10;
                }
            }
            5 => {
                if (y & 1) == 0 {
                    let v = if y == 6 { self.af() } else { self.get_pair(y >> 1) };
                    self.push16(bus, v);
                    self.cycles += 11;
                } else if y == 1 {
                    let target = self.fetch16(bus); // CALL
                    self.push16(bus, self.pc);
                    self.pc = target;
                    self.cycles += 17;
                } else if y == 5 {
                    self.exec_ed(bus);
                } else {
                    self.exec_index(bus, y == 7);
                }
            }
            6 => {
                let v = self.fetch8(bus);
                self.alu(y, v);
                self.cycles += 7;
            }
            _ => {
                self.push16(bus, self.pc); // RST
                self.pc = y << 3;
                self.cycles += 11;
            }
        }
    }

    fn exec_cb<B: Z80Bus>(&mut self, bus: &mut B) {
        let op = self.fetch8(bus);
        self.inc_r();
        let y = (op >> 3) & 7;
        let z = op & 7;
        let v = self.get_reg(bus, z);
        match op >> 6 {
            0 => {
                let r = self.shift(y, v);
                self.set_reg(bus, z, r);
                self.cycles += if z == 6 { 15 } else { 8 };
            }
            1 => {
                self.bit(y, v, if z == 6 { self.h } else { v });
                self.cycles += if z == 6 { 12 } else { 8 };
            }
            2 => {
                self.set_reg(bus, z, v & !(1 << y));
                self.cycles += if z == 6 { 15 } else { 8 };
            }
            _ => {
                self.set_reg(bus, z, v | (1 << y));
                self.cycles += if z == 6 { 15 } else { 8 };
            }
        }
    }

    fn exec_ed<B: Z80Bus>(&mut self, bus: &mut B) {
        self.plain = false;
        let op = self.fetch8(bus);
        self.inc_r();
        let y = (op >> 3) & 7;
        let z = op & 7;
        if (op & 0xc0) == 0x40 {
            match z {
                0 => {
                    let v = bus.port_in(self, self.bc()) & 0xff; // IN r,(C)
                    if y != 6 {
                        self.set_reg(bus, y, v);
                    }
                    self.f = (self.f & FC) | szp(v);
                    self.cycles += 12;
                }
                1 => {
                    let v = if y == 6 { 0 } else { self.get_reg(bus, y) };
                    bus.port_out(self, self.bc(), v); // OUT (C),r
                    self.cycles += 12;
                }
                2 => {
                    if (y & 1) != 0 {
                        self.adc_hl(self.get_pair(y >> 1));
                    } else {
                        self.sbc_hl(self.get_pair(y >> 1));
                    }
                    self.cycles += 15;
                }
                3 => {
                    let addr = self.fetch16(bus);
                    if (y & 1) != 0 {
                        let v = self.read16(bus, addr);
                        self.set_pair(y >> 1, v);
                    } else {
                        self.write16(bus, addr, self.get_pair(y >> 1));
                    }
                    self.cycles += 20;
                }
                4 => {
                    let v = self.a; // NEG
                    self.a = 0;
                    self.sub8(v, 0);
                    self.cycles += 8;
                }
                5 => {
                    self.pc = self.pop16(bus); // RETN, RETI
                    self.iff1 = self.iff2;
                    self.cycles += 14;
                }
                6 => {
                    self.im = if (y & 3) < 2 { 0 } else { (y & 3) - 1 };
                    self.cycles += 8;
                }
                _ => match y {
                    0 => {
                        self.i = self.a;
                        self.cycles += 9;
                    }
                    1 => {
                        self.r = self.a & 0x7f;
                        self.r_high = self.a & 0x80;
                        self.cycles += 9;
                    }
                    2 => {
                        self.a = self.i;
                        self.f = (self.f & FC) | sz(self.a) | (if self.iff2 { FP } else { 0 });
                        self.cycles += 9;
                    }
                    3 => {
                        self.a = self.get_r();
                        self.f = (self.f & FC) | sz(self.a) | (if self.iff2 { FP } else { 0 });
                        self.cycles += 9;
                    }
                    4 => {
                        let hl = self.hl(); // RRD
                        let m = self.read(bus, hl);
                        self.write(bus, hl, ((self.a << 4) | (m >> 4)) & 0xff);
                        self.a = (self.a & 0xf0) | (m & 0x0f);
                        self.f = (self.f & FC) | szp(self.a);
                        self.cycles += 18;
                    }
                    5 => {
                        let hl = self.hl(); // RLD
                        let m = self.read(bus, hl);
                        self.write(bus, hl, ((m << 4) | (self.a & 0x0f)) & 0xff);
                        self.a = (self.a & 0xf0) | (m >> 4);
                        self.f = (self.f & FC) | szp(self.a);
                        self.cycles += 18;
                    }
                    _ => self.cycles += 8,
                },
            }
            return;
        }
        if (op & 0xe4) == 0xa0 {
            self.block(bus, z, (y & 1) != 0, (y & 2) != 0);
            return;
        }
        self.cycles += 8; // every other ED opcode does nothing
    }

    /// LDI/CPI/INI/OUTI and their decrementing and repeating forms.
    fn block<B: Z80Bus>(&mut self, bus: &mut B, kind: i32, down: bool, repeat: bool) {
        let step = if down { -1 } else { 1 };
        let mut hl = self.hl();
        let again;
        match kind {
            0 => {
                let v = self.read(bus, hl); // LDI, LDD
                let de = self.de();
                self.write(bus, de, v);
                let de2 = (de + step) & 0xffff;
                self.d = de2 >> 8;
                self.e = de2 & 0xff;
                let bc = (self.bc() - 1) & 0xffff;
                self.b = bc >> 8;
                self.c = bc & 0xff;
                let n = self.a + v;
                self.f = (self.f & (FS | FZ | FC))
                    | (if bc != 0 { FP } else { 0 })
                    | (n & FX)
                    | (if (n & 2) != 0 { FY } else { 0 });
                again = bc != 0;
            }
            1 => {
                let v = self.read(bus, hl); // CPI, CPD
                let r = (self.a - v) & 0xff;
                let half = (self.a ^ v ^ r) & FH;
                let bc = (self.bc() - 1) & 0xffff;
                self.b = bc >> 8;
                self.c = bc & 0xff;
                let n = r - if half != 0 { 1 } else { 0 };
                self.f = (self.f & FC)
                    | FN
                    | (sz(r) & (FS | FZ))
                    | half
                    | (if bc != 0 { FP } else { 0 })
                    | (n & FX)
                    | (if (n & 2) != 0 { FY } else { 0 });
                again = bc != 0 && r != 0;
            }
            2 => {
                let v = bus.port_in(self, self.bc()) & 0xff; // INI, IND
                self.write(bus, hl, v);
                self.b = (self.b - 1) & 0xff;
                let k = v + ((self.c + step) & 0xff);
                self.f = sz(self.b)
                    | (if (v & 0x80) != 0 { FN } else { 0 })
                    | (if k > 255 { FH | FC } else { 0 })
                    | (szp((k & 7) ^ self.b) & FP);
                again = self.b != 0;
            }
            _ => {
                let v = self.read(bus, hl); // OUTI, OUTD
                self.b = (self.b - 1) & 0xff;
                bus.port_out(self, self.bc(), v);
                let k = v + ((hl + step) & 0xff);
                self.f = sz(self.b)
                    | (if (v & 0x80) != 0 { FN } else { 0 })
                    | (if k > 255 { FH | FC } else { 0 })
                    | (szp((k & 7) ^ self.b) & FP);
                again = self.b != 0;
            }
        }
        hl = (hl + step) & 0xffff;
        self.h = hl >> 8;
        self.l = hl & 0xff;
        if repeat && again {
            self.pc = (self.pc - 2) & 0xffff;
            self.cycles += 21;
        } else {
            self.cycles += 16;
        }
    }

    /// An opcode after DD (IX) or FD (IY): HL, H, L and (HL) become the index register's.
    fn exec_index<B: Z80Bus>(&mut self, bus: &mut B, use_iy: bool) {
        let mut use_iy = use_iy;
        let mut op = self.fetch8(bus);
        self.inc_r();
        // Of several prefixes the last one counts, and each of the others costs its own fetch.
        let mut fetches = 0;
        while op == 0xdd || op == 0xfd {
            fetches += 4;
            use_iy = op == 0xfd;
            op = self.fetch8(bus);
            self.inc_r();
        }
        self.exec_indexed(bus, op, use_iy);
        self.cycles += fetches;
    }

    fn exec_indexed<B: Z80Bus>(&mut self, bus: &mut B, op: i32, use_iy: bool) {
        let mut xy = if use_iy { self.iy } else { self.ix };
        match op {
            0x09 => {
                xy = self.add16(xy, self.bc());
                self.cycles += 15;
            }
            0x19 => {
                xy = self.add16(xy, self.de());
                self.cycles += 15;
            }
            0x29 => {
                xy = self.add16(xy, xy);
                self.cycles += 15;
            }
            0x39 => {
                xy = self.add16(xy, self.sp);
                self.cycles += 15;
            }
            0x21 => {
                xy = self.fetch16(bus);
                self.cycles += 14;
            }
            0x22 => {
                let addr = self.fetch16(bus);
                self.write16(bus, addr, xy);
                self.cycles += 20;
            }
            0x2a => {
                let addr = self.fetch16(bus);
                xy = self.read16(bus, addr);
                self.cycles += 20;
            }
            0x23 => {
                xy = (xy + 1) & 0xffff;
                self.cycles += 10;
            }
            0x2b => {
                xy = (xy - 1) & 0xffff;
                self.cycles += 10;
            }
            0x24 => {
                xy = (self.inc8(xy >> 8) << 8) | (xy & 0xff);
                self.cycles += 8;
            }
            0x25 => {
                xy = (self.dec8(xy >> 8) << 8) | (xy & 0xff);
                self.cycles += 8;
            }
            0x26 => {
                xy = (self.fetch8(bus) << 8) | (xy & 0xff);
                self.cycles += 11;
            }
            0x2c => {
                xy = (xy & 0xff00) | self.inc8(xy & 0xff);
                self.cycles += 8;
            }
            0x2d => {
                xy = (xy & 0xff00) | self.dec8(xy & 0xff);
                self.cycles += 8;
            }
            0x2e => {
                xy = (xy & 0xff00) | self.fetch8(bus);
                self.cycles += 11;
            }
            0x34 => {
                let addr = (xy + self.fetch_d(bus)) & 0xffff;
                let v = self.read(bus, addr);
                let r = self.inc8(v);
                self.write(bus, addr, r);
                self.cycles += 23;
            }
            0x35 => {
                let addr = (xy + self.fetch_d(bus)) & 0xffff;
                let v = self.read(bus, addr);
                let r = self.dec8(v);
                self.write(bus, addr, r);
                self.cycles += 23;
            }
            0x36 => {
                let addr = (xy + self.fetch_d(bus)) & 0xffff;
                let v = self.fetch8(bus);
                self.write(bus, addr, v);
                self.cycles += 19;
            }
            0xcb => {
                self.exec_index_cb(bus, xy);
                return;
            }
            0xe1 => {
                xy = self.pop16(bus);
                self.cycles += 14;
            }
            0xe3 => {
                let v = self.read16(bus, self.sp);
                self.write16(bus, self.sp, xy);
                xy = v;
                self.cycles += 23;
            }
            0xe5 => {
                self.push16(bus, xy);
                self.cycles += 15;
            }
            0xe9 => {
                self.pc = xy;
                self.cycles += 8;
            }
            0xf9 => {
                self.sp = xy;
                self.cycles += 10;
            }
            _ => {
                let y = (op >> 3) & 7;
                let z = op & 7;
                let page = op >> 6;
                if page == 1 && op != 0x76 && (z == 6 || y == 6) {
                    // LD r,(IX+d) and LD (IX+d),r: here H and L are the real ones.
                    let addr = (xy + self.fetch_d(bus)) & 0xffff;
                    if z == 6 {
                        let v = self.read(bus, addr);
                        self.set_reg(bus, y, v);
                    } else {
                        let v = self.get_reg(bus, z);
                        self.write(bus, addr, v);
                    }
                    self.cycles += 19;
                } else if page == 1 && op != 0x76 && ((z & 6) == 4 || (y & 6) == 4) {
                    // Undocumented: the two halves of the index register as 8-bit registers.
                    let v = if z == 4 {
                        xy >> 8
                    } else if z == 5 {
                        xy & 0xff
                    } else {
                        self.get_reg(bus, z)
                    };
                    if y == 4 {
                        xy = (v << 8) | (xy & 0xff);
                    } else if y == 5 {
                        xy = (xy & 0xff00) | v;
                    } else {
                        self.set_reg(bus, y, v);
                    }
                    self.cycles += 8;
                } else if page == 2 && z == 6 {
                    let addr = (xy + self.fetch_d(bus)) & 0xffff;
                    let v = self.read(bus, addr);
                    self.alu(y, v);
                    self.cycles += 19;
                } else if page == 2 && (z & 6) == 4 {
                    self.alu(y, if z == 4 { xy >> 8 } else { xy & 0xff });
                    self.cycles += 8;
                } else {
                    // The prefix changes nothing about this opcode: it only costs its own fetch.
                    self.exec(bus, op);
                    self.cycles += 4;
                    return;
                }
            }
        }
        if use_iy {
            self.iy = xy;
        } else {
            self.ix = xy;
        }
    }

    /// DD CB d op and FD CB d op: shifts and bit operations on the byte at (IX+d).
    fn exec_index_cb<B: Z80Bus>(&mut self, bus: &mut B, xy: i32) {
        let addr = (xy + self.fetch_d(bus)) & 0xffff;
        let op = self.fetch8(bus);
        let y = (op >> 3) & 7;
        let z = op & 7;
        let v = self.read(bus, addr);
        let r = match op >> 6 {
            0 => self.shift(y, v),
            1 => {
                self.bit(y, v, addr >> 8);
                self.cycles += 20;
                return;
            }
            2 => v & !(1 << y),
            _ => v | (1 << y),
        };
        self.write(bus, addr, r);
        // Undocumented: every form but the (HL) one also leaves the result in a register.
        if z != 6 {
            self.set_reg(bus, z, r);
        }
        self.cycles += 23;
    }
}

/// The handlers of the unprefixed opcodes.
struct Handlers<B>(core::marker::PhantomData<B>);

macro_rules! rows {
    ($($row:literal)*) => {
        [$(
            op::<B, { $row }>, op::<B, { $row + 1 }>, op::<B, { $row + 2 }>, op::<B, { $row + 3 }>,
            op::<B, { $row + 4 }>, op::<B, { $row + 5 }>, op::<B, { $row + 6 }>, op::<B, { $row + 7 }>,
        )*]
    };
}

impl<B: Z80Bus> Handlers<B> {
    const OPS: [fn(&mut Z80, &mut B); 256] = rows!(
        0x00 0x08 0x10 0x18 0x20 0x28 0x30 0x38 0x40 0x48 0x50 0x58 0x60 0x68 0x70 0x78
        0x80 0x88 0x90 0x98 0xa0 0xa8 0xb0 0xb8 0xc0 0xc8 0xd0 0xd8 0xe0 0xe8 0xf0 0xf8
    );
}

fn op<B: Z80Bus, const OP: i32>(z: &mut Z80, bus: &mut B) {
    z.exec_main(bus, OP);
}

crate::state::keep!(Z80:
    a, f, b, c, d, e, h, l, a2, f2, b2, c2, d2, e2, h2, l2, ix, iy, sp, pc, i, r, iff1, iff2, im, halted,
    ei_delay, irq_line, cycles, r_high, ram
);
