// SPDX-License-Identifier: GPL-3.0-only
//! Xicor X24C01 serial EEPROM, 128 bytes, from its datasheet. It has two lines, clock and data.
//!
//! Data changes while the clock is low. A falling data line while the clock is high is START, a rising one STOP.
//! After START come seven address bits and a read (1) or write (0) bit, highest first. The chip acknowledges each
//! byte by holding the data line low for the ninth clock. Up to four written bytes are buffered until STOP and wrap
//! within their group of four. A read continues, wrapping after 128 bytes, as long as the console acknowledges each
//! byte.

/// Which bits of the cartridge's register carry the clock and the data.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Lines {
    /// Clock on bit 1, data on bit 0.
    Sega,
    /// Clock on bit 6, data on bit 7.
    ElectronicArts,
}

impl Lines {
    fn bits(self) -> (u32, u32) {
        match self {
            Lines::Sega => (1, 0),
            Lines::ElectronicArts => (6, 7),
        }
    }
}

pub const EEPROM_SIZE: usize = 128;

// Values of `SerialEeprom::phase`, which saved states hold.
const STANDBY: u8 = 0;
const ADDRESS: u8 = 1;
const ADDRESS_ANSWER: u8 = 2;
const WRITE: u8 = 3;
const WRITE_ANSWER: u8 = 4;
const READ: u8 = 5;
const READ_ANSWER: u8 = 6;

/// The chip's state. Its stored bytes are in `Mem::battery`.
pub struct SerialEeprom {
    lines: Lines,
    clock: bool,
    data: bool,
    phase: u8,
    address: u8,
    reading: bool,
    shifter: u8,
    bits_done: u8,
    /// The data line as the chip drives it.
    out: bool,
    /// The console acknowledged the last byte: a sequential read goes on.
    wanted: bool,
    /// The page write buffer.
    waiting: [u8; 4],
    /// One bit for each byte of `waiting` that has been written.
    written: u8,
}

impl SerialEeprom {
    pub fn new(lines: Lines) -> Self {
        SerialEeprom {
            lines,
            clock: true,
            data: true,
            phase: STANDBY,
            address: 0,
            reading: false,
            shifter: 0,
            bits_done: 0,
            out: true,
            wanted: false,
            waiting: [0; 4],
            written: 0,
        }
    }

    /// The value the console reads from the register.
    pub fn output(&self) -> u32 {
        (self.out as u32) << self.lines.bits().1
    }

    /// Handles a write to the register. Returns true when it stored anything in `bytes`.
    pub fn shift(&mut self, value: u32, bytes: &mut [u8]) -> bool {
        let (clock_bit, data_bit) = self.lines.bits();
        let (clock, data) = (value >> clock_bit & 1 != 0, value >> data_bit & 1 != 0);
        let (clock_before, data_before) = (self.clock, self.data);
        (self.clock, self.data) = (clock, data);
        match (clock_before, clock) {
            (true, true) if data_before && !data => self.start(),
            (true, true) if !data_before && data => return self.stop(bytes),
            (false, true) => self.clock_rises(data),
            (true, false) => self.clock_falls(bytes),
            _ => {}
        }
        false
    }

    fn start(&mut self) {
        self.next_byte(ADDRESS);
        self.reading = false;
        self.written = 0;
    }

    fn stop(&mut self, bytes: &mut [u8]) -> bool {
        self.next_byte(STANDBY);
        let base = self.address as usize & (EEPROM_SIZE - 4);
        for i in (0..4).filter(|i| self.written >> i & 1 != 0) {
            bytes[base | i] = self.waiting[i];
        }
        core::mem::take(&mut self.written) != 0
    }

    fn next_byte(&mut self, phase: u8) {
        self.phase = phase;
        self.shifter = 0;
        self.bits_done = 0;
        self.out = true;
    }

    fn clock_rises(&mut self, data: bool) {
        match self.phase {
            ADDRESS | WRITE => {
                self.shifter = self.shifter << 1 | data as u8;
                self.bits_done += 1;
                if self.bits_done != 8 {
                    return;
                }
                if self.phase == ADDRESS {
                    self.address = self.shifter >> 1;
                    self.reading = self.shifter & 1 != 0;
                } else {
                    let slot = self.address & 3;
                    self.waiting[slot as usize] = self.shifter;
                    self.written |= 1 << slot;
                    self.address = self.address & !3 | (slot + 1) & 3;
                }
            }
            READ_ANSWER => self.wanted = !data,
            _ => {}
        }
    }

    fn clock_falls(&mut self, bytes: &[u8]) {
        match self.phase {
            ADDRESS | WRITE if self.bits_done == 8 => {
                self.phase = if self.phase == ADDRESS { ADDRESS_ANSWER } else { WRITE_ANSWER };
                self.out = false;
            }
            ADDRESS_ANSWER if self.reading => self.begin_read(bytes),
            ADDRESS_ANSWER | WRITE_ANSWER => self.next_byte(WRITE),
            READ => {
                self.bits_done += 1;
                if self.bits_done < 8 {
                    self.out = self.shifter >> (7 - self.bits_done) & 1 != 0;
                } else {
                    // Release the line, for the console to acknowledge on.
                    self.phase = READ_ANSWER;
                    self.out = true;
                    self.wanted = false;
                }
            }
            READ_ANSWER if self.wanted => {
                self.address = (self.address + 1) & 0x7f;
                self.begin_read(bytes);
            }
            READ_ANSWER => {
                self.phase = STANDBY;
                self.out = true;
            }
            _ => {}
        }
    }

    fn begin_read(&mut self, bytes: &[u8]) {
        self.phase = READ;
        self.shifter = bytes[self.address as usize & (EEPROM_SIZE - 1)];
        self.bits_done = 0;
        self.out = self.shifter & 0x80 != 0;
    }
}

crate::state::keep!(SerialEeprom:
    clock, data, phase, address, reading, shifter, bits_done, out, wanted, waiting, written
);
