// SPDX-License-Identifier: GPL-3.0-only
//! A streaming JSON parser, so that a backup of a whole library is never in memory at once. Stricter than
//! a browser: duplicate names, invalid UTF-8 and deep nesting are refused.

use std::collections::HashSet;
use std::io::Read;

use crate::{damaged, Refusal, Result};

/// A JSON value, or a number array of a saved state (see `state`).
#[derive(Clone, Debug, PartialEq)]
pub enum Value {
    Null,
    Bool(bool),
    Number(f64),
    Text(String),
    List(Vec<Value>),
    /// In the order it was written.
    Record(Vec<(String, Value)>),
    U8(Vec<u8>),
    U16(Vec<u16>),
    U32(Vec<u32>),
    I32(Vec<i32>),
}

impl Value {
    pub fn get(&self, name: &str) -> Option<&Value> {
        match self {
            Value::Record(entries) => entries.iter().find(|(key, _)| key == name).map(|(_, value)| value),
            _ => None,
        }
    }

    pub fn text(&self) -> Option<&str> {
        match self {
            Value::Text(text) => Some(text),
            _ => None,
        }
    }

    pub fn number(&self) -> Option<f64> {
        match self {
            Value::Number(number) => Some(*number),
            _ => None,
        }
    }
}

const DEPTH: u32 = 64;
const BUFFER: usize = 64 << 10;
/// Bytes that the names of one object may take in memory, and the values of a whole file. Real ones stay far below both.
const MOST_NAMES: usize = 32 << 20;
const MOST_VALUES: usize = 1 << 20;

pub struct Json<R> {
    from: R,
    buffer: Vec<u8>,
    at: usize,
    depth: u32,
    /// How many more values may be kept in memory.
    values: usize,
    what: &'static str,
}

impl<R: Read> Json<R> {
    pub fn new(from: R, what: &'static str) -> Self {
        Json { from, buffer: Vec::new(), at: 0, depth: 0, values: MOST_VALUES, what }
    }

    fn wrong<T>(&self) -> Result<T> {
        damaged(format!("{} is not proper JSON", self.what))
    }

    /// Peeks at the next byte; `None` at the end.
    fn peek(&mut self) -> Result<Option<u8>> {
        if self.at == self.buffer.len() {
            self.buffer.clear();
            self.at = 0;
            self.from.by_ref().take(BUFFER as u64).read_to_end(&mut self.buffer)?;
        }
        Ok(self.buffer.get(self.at).copied())
    }

    fn next(&mut self) -> Result<u8> {
        let byte = self.peek()?.ok_or(Refusal::CutShort(self.what))?;
        self.at += 1;
        Ok(byte)
    }

    /// Skips white space and peeks at the next byte.
    pub fn begins(&mut self) -> Result<u8> {
        while let Some(byte) = self.peek()? {
            if !matches!(byte, b' ' | b'\n' | b'\r' | b'\t') {
                return Ok(byte);
            }
            self.at += 1;
        }
        Err(Refusal::CutShort(self.what))
    }

    fn mark(&mut self, wanted: u8) -> Result<()> {
        if self.begins()? != wanted {
            return self.wrong();
        }
        self.at += 1;
        Ok(())
    }

    /// Nothing but space may follow.
    pub fn end(&mut self) -> Result<()> {
        match self.begins() {
            Err(Refusal::CutShort(_)) => Ok(()),
            Err(other) => Err(other),
            Ok(_) => damaged(format!("{} has more after its end", self.what)),
        }
    }

    /// Reads an object. Calls `each` with every name; it must read the value.
    pub fn record(&mut self, mut each: impl FnMut(&mut Self, String) -> Result<()>) -> Result<()> {
        let (mut names, mut room) = (HashSet::new(), MOST_NAMES);
        self.items(b'{', b'}', |json| {
            json.begins()?;
            let name = json.string(1 << 16)?;
            room = room.checked_sub(name.len() + 64).ok_or(Refusal::TooLarge(json.what))?;
            if !names.insert(name.clone()) {
                return damaged(format!("{} names \"{name}\" twice", json.what));
            }
            json.mark(b':')?;
            each(json, name)
        })
    }

    fn items(&mut self, open: u8, close: u8, mut each: impl FnMut(&mut Self) -> Result<()>) -> Result<()> {
        self.mark(open)?;
        self.depth += 1;
        if self.depth > DEPTH {
            return damaged(format!("{} is nested too deeply", self.what));
        }
        if self.begins()? == close {
            self.at += 1;
        } else {
            loop {
                each(self)?;
                self.begins()?;
                match self.next()? {
                    b',' => {}
                    byte if byte == close => break,
                    _ => return self.wrong(),
                }
            }
        }
        self.depth -= 1;
        Ok(())
    }

    /// A text of at most `limit` bytes.
    pub fn string(&mut self, limit: usize) -> Result<String> {
        self.mark(b'"')?;
        let mut out = Vec::new();
        loop {
            // Copied in runs: a save's base64 is long and has no escapes.
            self.peek()?;
            let ready = &self.buffer[self.at..];
            let plain = ready.iter().position(|b| matches!(b, b'"' | b'\\' | 0..=0x1f)).unwrap_or(ready.len());
            out.extend_from_slice(&ready[..plain]);
            self.at += plain;
            if out.len() > limit {
                return Err(Refusal::TooLarge(self.what));
            }
            if plain == ready.len() && self.peek()?.is_some() {
                continue;
            }
            match self.next()? {
                b'"' => break,
                b'\\' => {
                    let c = self.escape()?;
                    out.extend_from_slice(c.encode_utf8(&mut [0; 4]).as_bytes());
                }
                _ => return self.wrong(),
            }
        }
        String::from_utf8(out).or_else(|_| damaged(format!("{} holds broken text", self.what)))
    }

    fn escape(&mut self) -> Result<char> {
        Ok(match self.next()? {
            b'n' => '\n',
            b't' => '\t',
            b'r' => '\r',
            b'b' => '\u{8}',
            b'f' => '\u{c}',
            byte @ (b'"' | b'\\' | b'/') => byte as char,
            b'u' => {
                let mut code = self.hex4()?;
                if (0xd800..0xdc00).contains(&code) {
                    if self.next()? != b'\\' || self.next()? != b'u' {
                        return self.wrong();
                    }
                    let low = self.hex4()?;
                    if !(0xdc00..0xe000).contains(&low) {
                        return self.wrong();
                    }
                    code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
                }
                match char::from_u32(code) {
                    Some(c) => c,
                    None => return self.wrong(),
                }
            }
            _ => return self.wrong(),
        })
    }

    fn hex4(&mut self) -> Result<u32> {
        let mut code = 0;
        for _ in 0..4 {
            match char::from(self.next()?).to_digit(16) {
                Some(digit) => code = code << 4 | digit,
                None => return self.wrong(),
            }
        }
        Ok(code)
    }

    pub fn number(&mut self) -> Result<f64> {
        self.begins()?;
        let mut text = String::new();
        while let Some(byte @ (b'0'..=b'9' | b'-' | b'+' | b'.' | b'e' | b'E')) = self.peek()? {
            text.push(byte as char);
            self.at += 1;
            if text.len() > 64 {
                return self.wrong();
            }
        }
        match text.parse::<f64>() {
            Ok(number) if number.is_finite() && json_number(&text) => Ok(number),
            _ => self.wrong(),
        }
    }

    /// Reads past any value and keeps nothing of it.
    pub fn skip(&mut self) -> Result<()> {
        match self.begins()? {
            b'{' => self.items(b'{', b'}', |json| {
                json.begins()?;
                json.string(1 << 16)?;
                json.mark(b':')?;
                json.skip()
            }),
            b'[' => self.items(b'[', b']', Self::skip),
            _ => self.value(64 << 20).map(drop),
        }
    }

    /// Any value; no text in it longer than `limit` bytes.
    pub fn value(&mut self, limit: usize) -> Result<Value> {
        Ok(match self.begins()? {
            b'{' => {
                let mut entries = Vec::new();
                self.record(|json, name| {
                    json.one_more()?;
                    entries.push((name, json.value(limit)?));
                    Ok(())
                })?;
                Value::Record(entries)
            }
            b'[' => {
                let mut items = Vec::new();
                self.items(b'[', b']', |json| {
                    json.one_more()?;
                    items.push(json.value(limit)?);
                    Ok(())
                })?;
                Value::List(items)
            }
            b'"' => Value::Text(self.string(limit)?),
            b't' => self.word(b"true", Value::Bool(true))?,
            b'f' => self.word(b"false", Value::Bool(false))?,
            b'n' => self.word(b"null", Value::Null)?,
            _ => Value::Number(self.number()?),
        })
    }

    fn one_more(&mut self) -> Result<()> {
        self.values = self.values.checked_sub(1).ok_or(Refusal::TooLarge(self.what))?;
        Ok(())
    }

    fn word(&mut self, wanted: &[u8], value: Value) -> Result<Value> {
        for byte in wanted {
            if self.next()? != *byte {
                return self.wrong();
            }
        }
        Ok(value)
    }
}

/// Rust reads more forms of a number than JSON has: "+1", ".5", "1." and "01".
fn json_number(text: &str) -> bool {
    let digits = text.strip_prefix('-').unwrap_or(text);
    let whole = digits.split(['.', 'e', 'E']).next().unwrap_or("");
    let fraction = digits.split_once('.').map(|(_, rest)| rest);
    !whole.is_empty()
        && whole.bytes().all(|b| b.is_ascii_digit())
        && (whole.len() == 1 || !whole.starts_with('0'))
        && fraction.is_none_or(|rest| rest.starts_with(|c: char| c.is_ascii_digit()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(text: &str) -> Result<Value> {
        let mut json = Json::new(text.as_bytes(), "a test");
        let value = json.value(100)?;
        json.end()?;
        Ok(value)
    }

    #[test]
    fn values() {
        assert_eq!(
            read(r#" {"a":[1,-0.5,6.547004282474518,1e3],"b":"\u00e9\ud83c\udfae\n","c":[null,true,false,{}]} "#).unwrap(),
            Value::Record(vec![
                ("a".into(), Value::List([1.0, -0.5, 6.547004282474518, 1000.0].map(Value::Number).to_vec())),
                ("b".into(), Value::Text("é🎮\n".into())),
                ("c".into(), Value::List(vec![Value::Null, Value::Bool(true), Value::Bool(false), Value::Record(vec![])])),
            ])
        );
    }

    #[test]
    fn refuses() {
        for text in [
            "+1", ".5", "1.", "01", "-", "1e999", "NaN", "tru", "[1,]", "{,}", "[1 2]", "{\"a\" 1}", "{a:1}", "\"\\x\"",
            "\"\\ud800\"", "\"\n\"", "1 1", "{\"a\":1,\"a\":2}", "'a'", "",
        ] {
            assert!(read(text).is_err(), "{text}");
        }
        assert!(read(&"[".repeat(1000)).is_err());
        assert!(matches!(read(&format!("\"{}\"", "a".repeat(101))), Err(Refusal::TooLarge(_))));
        assert!(matches!(read("{\"a\":[1,2"), Err(Refusal::CutShort(_))));
    }
}
