// SPDX-License-Identifier: GPL-3.0-only
//! Test helpers: small LevelDB stores, written after the published format descriptions.

use std::fs;
use std::path::{Path, PathBuf};

use crate::sums;

/// A folder of its own for one test, below `target`.
pub fn folder(name: &str) -> PathBuf {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("target/made").join(name);
    fs::create_dir_all(&path).unwrap();
    path
}

pub fn varint(out: &mut Vec<u8>, mut value: u64) {
    while value > 0x7f {
        out.push(value as u8 | 0x80);
        value >>= 7;
    }
    out.push(value as u8);
}

pub fn sized(out: &mut Vec<u8>, bytes: &[u8]) {
    varint(out, bytes.len() as u64);
    out.extend(bytes);
}

/// Appends a record to a log, split where it crosses a block.
pub fn record(log: &mut Vec<u8>, mut body: &[u8]) {
    let mut first = true;
    loop {
        let mut left = 32768 - log.len() % 32768;
        if left < 7 {
            log.extend(vec![0; left]);
            left = 32768;
        }
        let part = body.len().min(left - 7);
        let last = part == body.len();
        let kind = [match (first, last) {
            (true, true) => 1,
            (true, false) => 2,
            (false, false) => 3,
            (false, true) => 4,
        }];
        log.extend(sums::leveldb(&[&kind, &body[..part]]).to_le_bytes());
        log.extend((part as u16).to_le_bytes());
        log.extend(kind);
        log.extend(&body[..part]);
        body = &body[part..];
        first = false;
        if last {
            return;
        }
    }
}

pub type Change<'a> = (&'a [u8], Option<&'a [u8]>);

/// Changes made together, the first with this sequence number.
pub fn batch(sequence: u64, changes: &[Change]) -> Vec<u8> {
    let mut out = sequence.to_le_bytes().to_vec();
    out.extend((changes.len() as u32).to_le_bytes());
    for (key, value) in changes {
        out.push(value.is_some() as u8);
        sized(&mut out, key);
        if let Some(value) = value {
            sized(&mut out, value);
        }
    }
    out
}

fn inner(key: &[u8], sequence: u64, there: bool) -> Vec<u8> {
    [key, &(sequence << 8 | u64::from(there)).to_le_bytes()].concat()
}

fn block(out: &mut Vec<u8>, entries: &[(Vec<u8>, Vec<u8>)]) -> Vec<u8> {
    let mut body = Vec::new();
    let mut before: &[u8] = &[];
    for (key, value) in entries {
        let shared = key.iter().zip(before).take_while(|(a, b)| a == b).count();
        varint(&mut body, shared as u64);
        varint(&mut body, (key.len() - shared) as u64);
        varint(&mut body, value.len() as u64);
        body.extend(&key[shared..]);
        body.extend(value);
        before = key;
    }
    body.extend([0, 0, 0, 0, 1, 0, 0, 0]);
    let mut place = Vec::new();
    varint(&mut place, out.len() as u64);
    varint(&mut place, body.len() as u64);
    out.extend(&body);
    out.push(0);
    out.extend(sums::leveldb(&[&body, &[0]]).to_le_bytes());
    place
}

/// A store with one table (sequence numbers from 1, two entries to a block) and one log after it.
pub fn store(folder: &Path, comparator: &str, table: &[Change], batches: &[&[Change]]) {
    let mut entries: Vec<_> = (1..)
        .zip(table)
        .map(|(sequence, (key, value))| (inner(key, sequence, value.is_some()), value.unwrap_or_default().to_vec()))
        .collect();
    entries.sort();
    let mut file = Vec::new();
    let index: Vec<_> =
        entries.chunks(2).map(|part| (part[part.len() - 1].0.clone(), block(&mut file, part))).collect();
    let names = block(&mut file, &[]);
    let index = block(&mut file, &index);
    let end = file.len() + 40;
    file.extend(names);
    file.extend(index);
    file.resize(end, 0);
    file.extend(0xdb47_7524_8b80_fb57u64.to_le_bytes());

    let mut manifest = Vec::new();
    let mut edit = vec![1];
    sized(&mut edit, comparator.as_bytes());
    record(&mut manifest, &edit);
    let mut edit = vec![2, 6, 9, 0, 3, 7, 4, 40, 7, 0, 5];
    varint(&mut edit, file.len() as u64);
    sized(&mut edit, &entries[0].0);
    sized(&mut edit, &entries[entries.len() - 1].0);
    record(&mut manifest, &edit);

    let mut log = Vec::new();
    let mut sequence = table.len() as u64 + 1;
    for changes in batches {
        record(&mut log, &batch(sequence, changes));
        sequence += changes.len() as u64;
    }
    fs::write(folder.join("000005.ldb"), file).unwrap();
    fs::write(folder.join("000006.log"), log).unwrap();
    fs::write(folder.join("MANIFEST-000001"), manifest).unwrap();
    fs::write(folder.join("CURRENT"), "MANIFEST-000001\n").unwrap();
}
