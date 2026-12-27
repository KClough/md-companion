// SPDX-License-Identifier: GPL-3.0-only
//! The value the app stored for a file, `{ bytes: Uint8Array, savedAt: number }`, as the WebView serialises it:
//! Blink's envelope around V8's format. V8's `value-serializer.cc` lists its tags and versions.

use crate::bytes::Bytes;
use crate::{damaged, kept, Refusal, Result};

const WHAT: &str = "a stored value";

/// Blink's versions: 17 is older than the app, 21 added the offset and size of a trailer.
const BLINK: std::ops::RangeInclusive<u64> = 17..=21;
/// V8's versions: 13 to 16 write these values alike, except that an array buffer view has flags since 14.
const V8: std::ops::RangeInclusive<u64> = 13..=16;

/// The file's bytes and its time.
pub fn read(data: &[u8]) -> Result<(Vec<u8>, Option<u64>)> {
    let mut from = Bytes::new(data, WHAT);
    let blink = version(&mut from, "the web view's form of values", BLINK)?;
    if blink >= 21 {
        // The trailer lists the interfaces a page needs to read the value; plain data needs none.
        if !from.skip(&[0xfe]) || from.take(12)?.iter().any(|b| *b != 0) {
            return unknown();
        }
    }
    let v8 = version(&mut from, "the script engine's form of values", V8)?;
    if from.u8()? != b'o' {
        return unknown();
    }
    let (mut bytes, mut saved_at) = (None, None);
    for _ in 0..2 {
        if from.u8()? != b'"' {
            return unknown();
        }
        match from.sized()? {
            b"bytes" if bytes.is_none() => bytes = Some(view(&mut from, v8)?),
            b"savedAt" if saved_at.is_none() => saved_at = Some(number(&mut from)?),
            _ => return unknown(),
        }
    }
    // The end tag `{` is followed by the number of properties.
    match (bytes, saved_at) {
        (Some(bytes), Some(saved_at)) if from.skip(b"{\x02") && from.left() == 0 => Ok((bytes, kept::time(Some(saved_at)))),
        _ => unknown(),
    }
}

fn unknown<T>() -> Result<T> {
    damaged("a stored value is not one the app wrote")
}

fn version(from: &mut Bytes, what: &'static str, known: std::ops::RangeInclusive<u64>) -> Result<u64> {
    if from.u8()? != 0xff {
        return unknown();
    }
    let found = from.varint()?;
    if !known.contains(&found) {
        return Err(Refusal::OtherVersion(what, found));
    }
    Ok(found)
}

/// A `Uint8Array`: its buffer, then the offset and length of the view.
fn view(from: &mut Bytes, v8: u64) -> Result<Vec<u8>> {
    if from.u8()? != b'B' {
        return unknown();
    }
    let buffer = from.sized()?;
    if !from.skip(b"VB") {
        return unknown();
    }
    let (start, length) = (from.varint()?, from.varint()?);
    // Flags mark resizable buffers.
    if v8 >= 14 && from.varint()? != 0 {
        return unknown();
    }
    let mut shown = Bytes::new(buffer, WHAT);
    shown.take(start)?;
    Ok(shown.take(length)?.to_vec())
}

fn number(from: &mut Bytes) -> Result<f64> {
    Ok(match from.u8()? {
        b'N' => f64::from_bits(from.u64()?),
        b'U' => from.varint()? as f64,
        b'I' => {
            let zigzag = from.varint()?;
            (zigzag >> 1) as f64 * if zigzag & 1 == 0 { 1.0 } else { -1.0 }
        }
        _ => return unknown(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// As V8 writes it, inside the envelope of these versions.
    pub fn made(blink: u8, v8: u8, start: u8, bytes: &[u8]) -> Vec<u8> {
        let mut out = vec![0xff, blink];
        if blink >= 21 {
            out.extend([0xfe, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        }
        out.extend([0xff, v8, b'o', b'"', 5]);
        out.extend(b"bytesB");
        out.push(bytes.len() as u8);
        out.extend(bytes);
        out.extend([b'V', b'B', start, bytes.len() as u8 - start]);
        if v8 >= 14 {
            out.push(0);
        }
        out.extend(b"\"\x07savedAtN");
        out.extend(1_766_620_800_000f64.to_le_bytes());
        out.extend(b"{\x02");
        out
    }

    #[test]
    fn every_known_version() {
        for (blink, v8) in [(17, 13), (20, 14), (20, 15), (21, 15), (21, 16)] {
            let found = read(&made(blink, v8, 0, &[1, 2, 3])).unwrap();
            assert_eq!(found, (vec![1, 2, 3], Some(1_766_620_800_000)));
        }
        assert_eq!(read(&made(21, 16, 1, &[1, 2, 3])).unwrap().0, [2, 3]);
    }

    #[test]
    fn refuses() {
        let good = made(21, 16, 0, &[1, 2, 3]);
        for length in 0..good.len() {
            assert!(read(&good[..length]).is_err(), "{length}");
        }
        assert!(read(&[&good[..], &[0]].concat()).is_err());
        assert!(matches!(read(&made(22, 16, 0, &[1])), Err(Refusal::OtherVersion(_, 22))));
        assert!(matches!(read(&made(21, 17, 0, &[1])), Err(Refusal::OtherVersion(_, 17))));
        // A changed byte outside the save itself never gives other contents.
        let own: Vec<usize> = (0..good.len()).filter(|at| good[*at..].starts_with(&[1, 2, 3])).collect();
        for at in 0..good.len() {
            let mut bad = good.clone();
            bad[at] ^= 0x80;
            if let Ok((bytes, _)) = read(&bad) {
                assert!(bytes == [1, 2, 3] || (own[0]..own[0] + 3).contains(&at), "{at}");
            }
        }
    }
}
