// SPDX-License-Identifier: GPL-3.0-only
//! Saved states, format version 3: named parts, each a row of numbers of one kind.
//!
//! In memory a state is its parts, one after another (a *body*). A file is a header, a body and a trailer. `FORMAT.txt`
//! describes both.
#![no_std]

extern crate alloc;

use alloc::string::String;
use alloc::vec::Vec;

const MAGIC: &[u8; 8] = b"MDSTATE\0";
/// Version 2 had another magic number; the crate `mdarchive` reads it.
pub const VERSION: u32 = 3;
/// Flag in the kind byte: a reader that does not know this part must refuse the state.
const NEEDED: u8 = 0x80;
/// Size of what lies between a part's name and its values: the kind, the count of the values and their checksum.
const DESCRIPTOR: usize = 1 + 4 + 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Kind {
    U8 = 1,
    U16,
    U32,
    U64,
    I32,
    I64,
    F32,
    F64,
    /// UTF-8, counted in bytes.
    Text,
}

impl Kind {
    pub const fn size(self) -> usize {
        match self {
            Kind::U8 | Kind::Text => 1,
            Kind::U16 => 2,
            Kind::U32 | Kind::I32 | Kind::F32 => 4,
            Kind::U64 | Kind::I64 | Kind::F64 => 8,
        }
    }

    fn of(byte: u8) -> Option<Kind> {
        const ALL: [Kind; 9] =
            [Kind::U8, Kind::U16, Kind::U32, Kind::U64, Kind::I32, Kind::I64, Kind::F32, Kind::F64, Kind::Text];
        ALL.into_iter().find(|kind| *kind as u8 == byte)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Part<'a> {
    pub name: &'a [u8],
    pub kind: Kind,
    pub needed: bool,
    /// Little-endian.
    pub values: &'a [u8],
}

/// Why a file is refused.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// It is not a file of this format.
    NotThis,
    /// A later program made it.
    Newer,
    /// It is cut short, or something in it has changed.
    Damaged,
}

/// Appends a part to a body. `fill` writes its `count` values. A name has at most 255 bytes. The checksum is left 0:
/// `file` fills it in.
pub fn put(body: &mut Vec<u8>, name: &[u8], kind: Kind, needed: bool, count: usize, fill: impl FnOnce(&mut [u8])) {
    debug_assert!((1..=255).contains(&name.len()));
    body.push(name.len() as u8);
    body.extend_from_slice(name);
    body.push(kind as u8 | if needed { NEEDED } else { 0 });
    body.extend_from_slice(&(count as u32).to_le_bytes());
    body.extend_from_slice(&[0; 4]);
    let from = body.len();
    body.resize(from + count * kind.size(), 0);
    fill(&mut body[from..]);
}

/// The same for values that are bytes already.
pub fn put_bytes(body: &mut Vec<u8>, name: &str, kind: Kind, needed: bool, values: &[u8]) {
    put(body, name.as_bytes(), kind, needed, values.len() / kind.size(), |out| out.copy_from_slice(values));
}

/// The part that begins at `at`, and where the next one begins. None when there is no complete part.
#[inline]
pub fn part(body: &[u8], at: usize) -> Option<(Part<'_>, usize)> {
    let rest = body.get(at..)?;
    let length = *rest.first()? as usize;
    let descriptor: &[u8; DESCRIPTOR] = rest.get(1 + length..)?.first_chunk()?;
    let kind = Kind::of(descriptor[0] & !NEEDED).filter(|_| length > 0)?;
    let count = u32::from_le_bytes([descriptor[1], descriptor[2], descriptor[3], descriptor[4]]) as usize;
    let from = 1 + length + DESCRIPTOR;
    let values = rest.get(from..from.checked_add(count.checked_mul(kind.size())?)?)?;
    let needed = descriptor[0] & NEEDED != 0;
    Some((Part { name: &rest[1..1 + length], kind, needed, values }, at + from + values.len()))
}

/// The parts of a body, up to its end or to the first incomplete one.
pub fn parts(body: &[u8]) -> impl Iterator<Item = Part<'_>> {
    let mut at = 0;
    core::iter::from_fn(move || {
        let (found, next) = part(body, at)?;
        at = next;
        Some(found)
    })
}

/// Makes a file of these bodies. `copy` identifies the copy of the game; `program` is the version of the program that
/// made it, for people to read.
pub fn file(copy: &str, program: &str, bodies: &[&[u8]]) -> Vec<u8> {
    let mut out = Vec::with_capacity(64 + bodies.iter().map(|body| body.len()).sum::<usize>());
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(&VERSION.to_le_bytes());
    for text in [copy, program] {
        out.extend_from_slice(&(text.len() as u32).to_le_bytes());
        out.extend_from_slice(text.as_bytes());
    }
    let mut sums = Crc::new();
    sums.add(&out);
    let mut count = 0u32;
    for body in bodies {
        let mut at = 0;
        while let Some((found, next)) = part(body, at) {
            let head = out.len();
            let values = next - found.values.len();
            out.extend_from_slice(&body[at..values - 4]);
            out.extend_from_slice(&crc32c(found.values).to_le_bytes());
            sums.add(&out[head..]);
            out.extend_from_slice(found.values);
            count += 1;
            at = next;
        }
        debug_assert_eq!(at, body.len(), "a body is whole parts");
    }
    // A zero byte ends the list of parts: no part has an empty name.
    let end = out.len();
    out.push(0);
    out.extend_from_slice(&count.to_le_bytes());
    sums.add(&out[end..]);
    out.extend_from_slice(&sums.sum().to_le_bytes());
    out
}

pub struct File<'a> {
    pub copy: &'a str,
    pub program: &'a str,
    pub body: &'a [u8],
}

/// Checks the whole file before returning anything of it.
pub fn read(bytes: &[u8]) -> Result<File<'_>, Refusal> {
    use Refusal::Damaged;
    let rest = bytes.strip_prefix(MAGIC).ok_or(Refusal::NotThis)?;
    let (version, mut rest) = rest.split_first_chunk().ok_or(Damaged)?;
    if u32::from_le_bytes(*version) != VERSION {
        return Err(Refusal::Newer);
    }
    let mut text = || {
        let (length, after) = rest.split_first_chunk()?;
        let (text, after) = after.split_at_checked(u32::from_le_bytes(*length) as usize)?;
        rest = after;
        core::str::from_utf8(text).ok()
    };
    let (copy, program) = (text().ok_or(Damaged)?, text().ok_or(Damaged)?);
    let mut sums = Crc::new();
    sums.add(&bytes[..bytes.len() - rest.len()]);
    let (mut at, mut count) = (0, 0u32);
    while let Some((found, next)) = part(rest, at) {
        let values = next - found.values.len();
        if rest[values - 4..values] != crc32c(found.values).to_le_bytes() {
            return Err(Damaged);
        }
        sums.add(&rest[at..values]);
        count += 1;
        at = next;
    }
    let (body, end) = rest.split_at(at);
    let mut wanted = [0; 9];
    wanted[1..5].copy_from_slice(&count.to_le_bytes());
    sums.add(&wanted[..5]);
    wanted[5..].copy_from_slice(&sums.sum().to_le_bytes());
    if end != wanted {
        return Err(Damaged);
    }
    Ok(File { copy, program, body })
}

/// The text of the part with this name. None when there is no such part, or it is not a text.
pub fn text(body: &[u8], name: &str) -> Option<String> {
    let found = parts(body).find(|p| p.name == name.as_bytes() && p.kind == Kind::Text)?;
    core::str::from_utf8(found.values).ok().map(String::from)
}

/// CRC-32C (Castagnoli), eight bytes at a time.
struct Crc(u32);

const TABLES: [[u32; 256]; 8] = {
    let mut tables = [[0; 256]; 8];
    let mut n = 0;
    while n < 256 {
        let mut c = n as u32;
        let mut bit = 0;
        while bit < 8 {
            c = if c & 1 != 0 { 0x82f6_3b78 ^ (c >> 1) } else { c >> 1 };
            bit += 1;
        }
        tables[0][n] = c;
        n += 1;
    }
    let mut table = 1;
    while table < 8 {
        let mut n = 0;
        while n < 256 {
            let before = tables[table - 1][n];
            tables[table][n] = tables[0][(before & 0xff) as usize] ^ (before >> 8);
            n += 1;
        }
        table += 1;
    }
    tables
};

impl Crc {
    fn new() -> Crc {
        Crc(!0)
    }

    fn add(&mut self, bytes: &[u8]) {
        let mut c = self.0;
        let mut eights = bytes.chunks_exact(8);
        for eight in &mut eights {
            let first = (c ^ u32::from_le_bytes([eight[0], eight[1], eight[2], eight[3]])).to_le_bytes();
            c = TABLES[7][first[0] as usize]
                ^ TABLES[6][first[1] as usize]
                ^ TABLES[5][first[2] as usize]
                ^ TABLES[4][first[3] as usize]
                ^ TABLES[3][eight[4] as usize]
                ^ TABLES[2][eight[5] as usize]
                ^ TABLES[1][eight[6] as usize]
                ^ TABLES[0][eight[7] as usize];
        }
        for byte in eights.remainder() {
            c = TABLES[0][((c ^ *byte as u32) & 0xff) as usize] ^ (c >> 8);
        }
        self.0 = c;
    }

    fn sum(&self) -> u32 {
        !self.0
    }
}

pub fn crc32c(bytes: &[u8]) -> u32 {
    let mut crc = Crc::new();
    crc.add(bytes);
    crc.sum()
}

#[cfg(test)]
mod tests {
    use super::*;
    use alloc::vec;

    fn body() -> Vec<u8> {
        let mut body = Vec::new();
        put_bytes(&mut body, "machine/ram", Kind::U8, true, &[1, 2, 3]);
        put_bytes(&mut body, "machine/cpu/pc", Kind::U32, true, &0x200u32.to_le_bytes());
        put_bytes(&mut body, "tag", Kind::Text, false, "é".as_bytes());
        put_bytes(&mut body, "none", Kind::I64, false, &[]);
        body
    }

    #[test]
    fn a_file_comes_back_whole() {
        // The published check value of CRC-32C.
        assert_eq!(crc32c(b"123456789"), 0xe306_9283);
        let (first, second) = (body(), body());
        let made = file("COPY-1", "0.71", &[&first, &second]);
        let read = read(&made).unwrap();
        assert_eq!((read.copy, read.program), ("COPY-1", "0.71"));
        let same = |body: &[u8]| parts(body).map(|p| (p.name.to_vec(), p.kind, p.needed, p.values.to_vec())).collect::<Vec<_>>();
        assert_eq!(same(read.body), [same(&first), same(&second)].concat());
        assert_eq!(text(read.body, "tag").as_deref(), Some("é"));
        assert_eq!(text(read.body, "machine/ram"), None);
    }

    #[test]
    fn every_change_and_every_cut_is_noticed() {
        let made = file("COPY-1", "0.71", &[&body()]);
        for at in 0..made.len() {
            assert!(read(&made[..at]).is_err(), "cut at {at}");
            let mut changed = made.clone();
            changed[at] ^= 0x10;
            assert!(read(&changed).is_err(), "changed at {at}");
        }
        assert!(read(&[&made[..], &[0]].concat()).is_err());
        let mut later = made;
        later[8] = VERSION as u8 + 1;
        assert_eq!(read(&later).err(), Some(Refusal::Newer));
        assert_eq!(read(b"SFRS").err(), Some(Refusal::NotThis));
    }

    #[test]
    fn a_body_that_makes_no_sense_ends_early() {
        let whole = body();
        for at in 0..whole.len() {
            assert!(parts(&whole[..at]).count() < 4);
        }
        assert_eq!(parts(&vec![0xff; 300]).count(), 0);
    }

    /// A state of version 3 written by hand from the description. Later programs must still read it.
    #[test]
    fn a_state_of_version_3_stays_readable() {
        let mut made = b"MDSTATE\0\x03\0\0\0\x01\0\0\0C\x01\0\0\0P".to_vec();
        made.extend(b"\x01a\x82\x02\0\0\0");
        made.extend(crc32c(&[1, 0, 2, 0]).to_le_bytes());
        let mut sums = made.clone();
        made.extend([1, 0, 2, 0]);
        made.extend([0, 1, 0, 0, 0]);
        sums.extend([0, 1, 0, 0, 0]);
        made.extend(crc32c(&sums).to_le_bytes());
        let read = read(&made).unwrap();
        assert_eq!(
            parts(read.body).collect::<Vec<_>>(),
            [Part { name: b"a", kind: Kind::U16, needed: true, values: &[1, 0, 2, 0] }]
        );
        assert_eq!(file("C", "P", &[read.body]), made);
    }
}
