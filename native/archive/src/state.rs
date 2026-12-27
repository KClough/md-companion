// SPDX-License-Identifier: GPL-3.0-only
//! Saved states of format version 2.
//!
//! "SFRS", the version, the header's length (little-endian, 32 bits each), the header, then the raw
//! bytes of every number array in the order the header names them. The header is JSON in which
//! `{"$kind":"u16","$at":64,"$count":32}` stands for an array and `{"$infinity":true}` for infinity.
//! The format has no checksum: a changed byte inside an array goes undetected.

use crate::bytes::Bytes;
use crate::json::{Json, Value};
use crate::{damaged, Refusal, Result};

pub const VERSION: u32 = 2;
/// The app wrote none larger.
pub const LARGEST: u64 = 8 << 20;

const WHAT: &str = "the saved state";
const MAGIC: &[u8] = b"SFRS";

/// Whether these bytes claim to be a saved state of the app, of whatever version.
pub fn is_state(bytes: &[u8]) -> bool {
    bytes.starts_with(MAGIC)
}

pub struct State {
    all: Value,
}

impl State {
    pub fn read(bytes: &[u8]) -> Result<State> {
        if bytes.len() as u64 > LARGEST {
            return Err(Refusal::TooLarge(WHAT));
        }
        let mut from = Bytes::new(bytes, WHAT);
        if !from.skip(MAGIC) {
            return Err(Refusal::NotThis("a saved state"));
        }
        let version = from.u32()?;
        if version != VERSION {
            return Err(Refusal::OtherVersion(WHAT, u64::from(version)));
        }
        let length = from.u32()?;
        let mut json = Json::new(from.take(u64::from(length))?, "the saved state's header");
        let header = json.value(LARGEST as usize)?;
        json.end()?;
        if !matches!(header, Value::Record(_)) {
            return damaged("the saved state's header is no record");
        }
        let size = from.left();
        let all = arrays(header, &mut from, size)?;
        if from.left() > 0 {
            return damaged("the saved state has more bytes than its header names");
        }
        Ok(State { all })
    }

    pub fn all(&self) -> &Value {
        &self.all
    }

    /// A value by its path, such as `machine/vdp/vram`.
    pub fn part(&self, path: &str) -> Option<&Value> {
        path.split('/').try_fold(&self.all, |value, name| value.get(name))
    }
}

/// Replaces each array's description in the header with the array.
fn arrays(value: Value, from: &mut Bytes, size: usize) -> Result<Value> {
    Ok(match value {
        Value::List(items) => Value::List(items.into_iter().map(|item| arrays(item, from, size)).collect::<Result<_>>()?),
        Value::Record(entries) => {
            let special = |name: &str| entries.iter().any(|(key, _)| key == name);
            if special("$infinity") {
                if entries.len() != 1 || entries[0].1 != Value::Bool(true) {
                    return damaged("an unknown mark in the saved state");
                }
                return Ok(Value::Number(f64::INFINITY));
            }
            if special("$kind") {
                return array(&entries, from, size);
            }
            let entries = entries.into_iter().map(|(name, value)| Ok((name, arrays(value, from, size)?)));
            Value::Record(entries.collect::<Result<_>>()?)
        }
        plain => plain,
    })
}

fn array(entries: &[(String, Value)], from: &mut Bytes, size: usize) -> Result<Value> {
    let [(kind_name, Value::Text(kind)), (at_name, Value::Number(at)), (count_name, Value::Number(count))] = entries else {
        return damaged("an array in the saved state is not described as it should be");
    };
    if kind_name != "$kind" || at_name != "$at" || count_name != "$count" {
        return damaged("an array in the saved state is not described as it should be");
    }
    // The arrays are contiguous, so each must begin where the last one ended.
    if *at != (size - from.left()) as f64 || count.fract() != 0.0 || !(0.0..=LARGEST as f64).contains(count) {
        return damaged("an array in the saved state is not where it should be");
    }
    let count = *count as u64;
    fn each<T, const N: usize>(from: &mut Bytes, count: u64, read: fn([u8; N]) -> T) -> Result<Vec<T>> {
        let bytes = from.take(count * N as u64)?;
        Ok(bytes.chunks_exact(N).map(|chunk| read(std::array::from_fn(|i| chunk[i]))).collect())
    }
    Ok(match kind.as_str() {
        "u8" => Value::U8(from.take(count)?.to_vec()),
        "u16" => Value::U16(each(from, count, u16::from_le_bytes)?),
        "u32" => Value::U32(each(from, count, u32::from_le_bytes)?),
        "i32" => Value::I32(each(from, count, i32::from_le_bytes)?),
        _ => return damaged("an unknown kind of array in the saved state"),
    })
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub fn made(version: u32, header: &str, body: &[u8]) -> Vec<u8> {
        let mut out = MAGIC.to_vec();
        out.extend(version.to_le_bytes());
        out.extend((header.len() as u32).to_le_bytes());
        out.extend(header.as_bytes());
        out.extend(body);
        out
    }

    pub const HEADER: &str = concat!(
        r#"{"machine":{"ram":{"$kind":"u8","$at":0,"$count":3},"z":[{"$kind":"i32","$at":3,"$count":1},{"$infinity":true}],"#,
        r#""w":{"$kind":"u16","$at":7,"$count":2},"none":{"$kind":"u32","$at":11,"$count":0}},"tag":"a"}"#
    );
    pub const BODY: &[u8] = &[1, 2, 3, 0xfe, 0xff, 0xff, 0xff, 0x34, 0x12, 0xff, 0xff];

    #[test]
    fn named_parts() {
        let state = State::read(&made(2, HEADER, BODY)).unwrap();
        assert_eq!(state.part("machine/ram"), Some(&Value::U8(vec![1, 2, 3])));
        assert_eq!(state.part("machine/z"), Some(&Value::List(vec![Value::I32(vec![-2]), Value::Number(f64::INFINITY)])));
        assert_eq!(state.part("machine/w"), Some(&Value::U16(vec![0x1234, 0xffff])));
        assert_eq!(state.part("machine/none"), Some(&Value::U32(vec![])));
        assert_eq!(state.part("tag").and_then(Value::text), Some("a"));
        assert_eq!(state.part("machine/no"), None);
    }

    #[test]
    fn refuses_every_shorter_file_and_any_longer_one() {
        let whole = made(2, HEADER, BODY);
        for length in 0..whole.len() {
            assert!(State::read(&whole[..length]).is_err(), "{length}");
        }
        let longer = [&whole[..], &[0]].concat();
        assert!(matches!(State::read(&longer), Err(Refusal::Damaged(_))));
    }

    #[test]
    fn refuses_other_versions_and_false_arrays() {
        assert!(matches!(State::read(&made(1, HEADER, BODY)), Err(Refusal::OtherVersion(_, 1))));
        assert!(matches!(State::read(&made(3, HEADER, BODY)), Err(Refusal::OtherVersion(_, 3))));
        assert!(matches!(State::read(b"PK\x03\x04 and more"), Err(Refusal::NotThis(_))));
        assert!(matches!(State::read(&vec![0; LARGEST as usize + 1]), Err(Refusal::TooLarge(_))));
        for wrong in [
            r#"{"a":{"$kind":"u8","$at":1,"$count":2}}"#,
            r#"{"a":{"$kind":"u8","$at":0,"$count":-3}}"#,
            r#"{"a":{"$kind":"u8","$at":0,"$count":2.5}}"#,
            r#"{"a":{"$kind":"u8","$at":0,"$count":1e15}}"#,
            r#"{"a":{"$kind":"f64","$at":0,"$count":3}}"#,
            r#"{"a":{"$kind":"u8","$at":0}}"#,
            r#"{"a":{"$infinity":1}}"#,
            "[]",
        ] {
            assert!(State::read(&made(2, wrong, &[1, 2, 3])).is_err(), "{wrong}");
        }
        let mut huge = made(2, "{}", &[]);
        huge[8..12].fill(0xff);
        assert!(matches!(State::read(&huge), Err(Refusal::CutShort(_))));
    }
}
