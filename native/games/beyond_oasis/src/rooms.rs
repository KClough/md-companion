// SPDX-License-Identifier: GPL-3.0-only
//! A room's ground and what is put in it (chests, doors with their locks, switches, the places a spirit comes from), read
//! from the cartridge. Every room has a record, with its packed ground at +4, and a list of byte orders that fills it. Both
//! are found by the code that looks them up, which is the same in all six builds.

use shared::Bytes;

/// A bit in one of the game's three banks: kept for good, until the place is left, or until the room is left.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Flag {
    pub bank: i32,
    pub bit: i32,
}

impl Flag {
    pub fn is_set(self, ram: &[u8]) -> bool {
        let bank = [0x0dbc, 0x0e1c, 0x0e2c][self.bank as usize - 1];
        ram.u8(bank + (self.bit >> 3)) & 1 << (self.bit & 7) != 0
    }
}

/// Something put in a room.
#[derive(Clone, Debug, PartialEq)]
pub struct Thing {
    pub kind: i32,
    pub x: i32,
    pub y: i32,
    /// Whether it is done with: opened, unlocked.
    pub flag: Option<Flag>,
    /// A chest's item.
    pub item: i32,
    /// It comes only once the foes are beaten.
    pub after_foes: bool,
}

impl Thing {
    pub fn is_done(&self, ram: &[u8]) -> bool {
        self.flag.is_some_and(|flag| flag.is_set(ram))
    }
}

/// The ground, a byte for each 8 by 8 pixels.
pub struct Ground {
    pub width: usize,
    pub height: usize,
    pub cells: Vec<u8>,
}

/// The two tables of the rooms.
#[derive(Clone, Copy)]
pub struct Rooms {
    records: i32,
    lists: i32,
}

/// The code that finds a room's record, which lies straight before the table, and that finds its list.
const FIND_RECORD: [u8; 12] = [0xd0, 0x40, 0xd0, 0xc0, 0xd0, 0xd0, 0x4c, 0xdf, 0x00, 0x03, 0x4e, 0x75];
const FIND_LIST: [u8; 12] = [0x34, 0x00, 0xe0, 0x4a, 0xd4, 0x42, 0xd4, 0x42, 0x20, 0x70, 0x20, 0x00];
/// Bytes of each order in a room's list, by its number; 0 where that is not fixed.
const ORDERS: [i32; 31] = [1, 18, 0, 0, 6, 4, 4, 4, 2, 8, 8, 2, 4, 4, 18, 4, 4, 4, 8, 4, 1, 18, 18, 14, 14, 16, 10, 6, 4, 14, 1];
/// Cells of a layer at most.
const MOST: usize = 0x8000;

/// The place a room's entry leads to: a table of tables, whose words count from where they stand.
fn entry(rom: &[u8], table: i32, room: i32) -> i32 {
    let at = rom.address(table + (room >> 8) * 4) + (room & 0xff) * 2;
    at + rom.s16(at)
}

impl Rooms {
    pub fn find(rom: &[u8]) -> Option<Rooms> {
        let code = |bytes: [u8; 12]| (0xc000..0xe000).step_by(2).find(|&at| rom.get(at..at + 12) == Some(&bytes)).map(|at| at as i32);
        let (record, list) = (code(FIND_RECORD)?, code(FIND_LIST)?);
        (rom.u16(list - 6) == 0x41f9).then(|| Rooms { records: record + 12, lists: rom.address(list - 4) })
    }

    pub fn ground(self, rom: &[u8], room: i32) -> Option<Ground> {
        let record = entry(rom, self.records, room);
        let packed = usize::try_from(rom.address(record + 4)).ok()?;
        let unpack = if *rom.get(packed + 2)? != 0 { unpack_blocks } else { unpack_bits };
        let head: [u8; 4] = unpack(rom, packed, 4).get(..4)?.try_into().ok()?;
        let [w, h, w2, h2] = head.map(|b| usize::from(b & 0x7f) * 32);
        // Two layers, each a picture (two bytes a cell) and, where the first byte's top bit says so, its ground. Some rooms
        // walk on the second.
        let own = head[0] & 0x80 != 0;
        let second = !own || rom.u8(record + 0x18) & 0x80 != 0;
        if second && head[2] & 0x80 == 0 {
            return None;
        }
        let first = 4 + w * h * 2;
        let (at, width, height) = if second { (first + if own { w * h } else { 0 } + w2 * h2 * 2, w2, h2) } else { (first, w, h) };
        let size = width * height;
        if size == 0 || size > MOST {
            return None;
        }
        let cells = unpack(rom, packed, at + size).get(at..at + size)?.to_vec();
        Some(Ground { width, height, cells })
    }

    pub fn things(self, rom: &[u8], room: i32) -> Vec<Thing> {
        let mut out: Vec<Thing> = Vec::new();
        let mut seen = std::collections::HashSet::new();
        let mut todo = vec![(entry(rom, self.lists, room), None)];
        while let Some((mut at, mut after_foes)) = todo.pop() {
            while at > 0 && (at as usize) < rom.len() && seen.insert(at) {
                let order = rom.u8(at);
                match order {
                    0 | 0x14 | 0x1e.. => break,
                    // A list up to its end mark; the second kind is full after sixteen pairs, and then has none.
                    2 | 3 => {
                        let most = if order == 3 { 16 } else { i32::MAX };
                        let step = order * 2 - 2;
                        let long = (0..).find(|n| *n == most || rom.u16(at + 2 + n * step) == 0xffff || at + n * step > rom.len() as i32).unwrap_or(0);
                        at += 2 + long * step + if long == most { 0 } else { 2 };
                        continue;
                    }
                    4 if rom.u8(at + 2) == 0 => after_foes = Some(true),
                    4 => after_foes = after_foes.or(Some(false)),
                    5 => {
                        at += rom.s16(at + 2);
                        continue;
                    }
                    6 => todo.push((at + rom.s16(at + 2), after_foes)),
                    0x12 => todo.push((at + rom.s16(at + 6), after_foes)),
                    0x13 => todo.push((rom.u8(at + 1) << 16 | rom.u16(at + 2), after_foes)),
                    0x15 | 0x16 => {
                        let bank = rom.u8(at + 1);
                        let thing = Thing {
                            kind: rom.u16(at + 2),
                            x: rom.u16(at + 10),
                            y: rom.u16(at + 12),
                            flag: (1..=3).contains(&bank).then(|| Flag { bank, bit: rom.u16(at + 4) }),
                            item: rom.u8(at + 14),
                            after_foes: after_foes == Some(true),
                        };
                        let same = |o: &Thing| (o.kind, o.x, o.y, o.item) == (thing.kind, thing.x, thing.y, thing.item);
                        if !out.iter().any(same) {
                            out.push(thing);
                        }
                    }
                    _ => {}
                }
                at += ORDERS[order as usize];
            }
        }
        out
    }
}

/// Copies `count` bytes from `from` on, which may reach into what is being written.
fn repeat(out: &mut Vec<u8>, from: usize, count: usize) {
    (from..from + count).for_each(|i| out.push(out.get(i).copied().unwrap_or(0)));
}

/// The game's first packing: runs, repeats and copies in blocks that say their own length.
fn unpack_blocks(rom: &[u8], mut at: usize, limit: usize) -> Vec<u8> {
    let byte = |at: usize| usize::from(rom.get(at).copied().unwrap_or(0));
    let mut out = Vec::new();
    while at < rom.len() {
        let end = at + (byte(at) | byte(at + 1) << 8);
        at += 2;
        while at < end && out.len() < limit {
            let c = byte(at);
            at += 1;
            if c & 0x80 != 0 {
                let mut from = out.len().wrapping_sub((c & 0x1f) << 8 | byte(at));
                let mut count = (c >> 5 & 3) + 4;
                at += 1;
                if from > out.len() {
                    return out;
                }
                loop {
                    repeat(&mut out, from, count);
                    from += count;
                    if at >= end || byte(at) & 0xe0 != 0x60 {
                        break;
                    }
                    count = byte(at) & 0x1f;
                    count = if count == 0 { 256 } else { count };
                    at += 1;
                }
                continue;
            }
            let (long, high) = if c & 0x40 != 0 { (c & 0x10 != 0, c & 0x2f) } else { (c & 0x20 != 0, c & 0x1f) };
            let mut count = high;
            if long {
                count = high << 8 | byte(at);
                at += 1;
            }
            if c & 0x40 != 0 {
                out.resize(out.len() + count + 4, byte(at) as u8);
                at += 1;
            } else {
                out.extend((at..at + count).map(|at| byte(at) as u8));
                at += count;
            }
        }
        at += 1;
        if out.len() >= limit || byte(at - 1) == 0 {
            break;
        }
    }
    out
}

/// The bits between the bytes of the other packing: eight at first, then sixteen at a time, the lowest first.
struct Bits<'a> {
    rom: &'a [u8],
    at: usize,
    bits: usize,
    left: u32,
}

impl Bits<'_> {
    fn byte(&mut self) -> usize {
        self.at += 1;
        self.rom.get(self.at - 1).map_or(0, |&b| b.into())
    }

    fn bit(&mut self) -> bool {
        if self.left == 0 {
            self.bits = self.byte() | self.byte() << 8;
            self.left = 16;
        }
        let bit = self.bits & 1;
        self.bits >>= 1;
        self.left -= 1;
        bit != 0
    }

    fn take(&mut self, count: u32) -> usize {
        (0..count).fold(0, |all, _| all << 1 | usize::from(self.bit()))
    }
}

fn unpack_bits(rom: &[u8], at: usize, limit: usize) -> Vec<u8> {
    let mut out = Vec::new();
    let mut from = Bits { rom, at: at + 3, bits: 0, left: 8 };
    from.bits = from.byte();
    while out.len() < limit && from.at < rom.len() {
        if !from.bit() {
            out.push(from.byte() as u8);
            continue;
        }
        let wide = from.bit();
        let high = if wide { from.take(5) << 8 } else { 0 };
        let far = high | from.byte();
        match far {
            0 if wide => break,
            1 if wide => {
                let long = from.bit();
                let high = from.take(4);
                let count = if long { high << 8 | from.byte() } else { high } + 14;
                let byte = from.byte() as u8;
                out.resize(out.len() + count, byte);
            }
            _ => {
                let mut count = 2;
                while count < 6 && !from.bit() {
                    count += 1;
                }
                if count == 6 {
                    count = if from.bit() { from.take(3) + 6 } else { from.byte() + 14 };
                }
                let Some(start) = out.len().checked_sub(far) else { break };
                repeat(&mut out, start, count);
            }
        }
    }
    out
}
