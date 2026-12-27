// SPDX-License-Identifier: GPL-3.0-only
//! Prints the contents of a saved state, a backup or a WebView store, one line per item.
//!
//! `show state FILE` · `show backup FILE`
//! `show store INDEXEDDB_FOLDER ORIGIN` · `show web-settings PROFILE_FOLDER ORIGIN`

use std::io::{self, BufWriter, Write};
use std::path::Path;

use mdarchive::{backup::Backup, kept::Kept, state::State, web_settings, web_store::WebStore, Refusal, Tail, Value};

fn hex(bytes: impl IntoIterator<Item = u8>) -> String {
    let digits = bytes.into_iter().flat_map(|byte| [byte >> 4, byte & 15]);
    digits.map(|digit| char::from(b"0123456789abcdef"[usize::from(digit)])).collect()
}

fn show(out: &mut dyn Write, path: &str, value: &Value) -> io::Result<()> {
    match value {
        Value::U8(all) => writeln!(out, "{path} u8 {}", hex(all.iter().copied())),
        Value::U16(all) => writeln!(out, "{path} u16 {}", hex(all.iter().flat_map(|n| n.to_be_bytes()))),
        Value::U32(all) => writeln!(out, "{path} u32 {}", hex(all.iter().flat_map(|n| n.to_be_bytes()))),
        Value::I32(all) => writeln!(out, "{path} i32 {}", hex(all.iter().flat_map(|n| n.to_be_bytes()))),
        Value::Null => writeln!(out, "{path} null"),
        Value::Bool(on) => writeln!(out, "{path} {on}"),
        Value::Number(number) => writeln!(out, "{path} number {:016x}", number.to_bits()),
        Value::Text(text) => writeln!(out, "{path} text {}", hex(text.bytes())),
        Value::List(items) => {
            writeln!(out, "{path} list {}", items.len())?;
            items.iter().enumerate().try_for_each(|(i, item)| show(out, &format!("{path}/{i}"), item))
        }
        Value::Record(entries) => {
            writeln!(out, "{path} record {}", entries.len())?;
            entries.iter().try_for_each(|(name, item)| show(out, &format!("{path}/{name}"), item))
        }
    }
}

fn file(kept: Kept) -> String {
    let at = kept.saved_at.map_or("-".to_owned(), |at| at.to_string());
    format!("file {} {at} {}", kept.key, hex(kept.bytes))
}

fn settings(all: Vec<(String, String)>) -> Vec<String> {
    all.into_iter().map(|(name, value)| format!("setting {name} {}", hex(value.bytes()))).collect()
}

fn run(args: &[&str], out: &mut dyn Write) -> Result<(), Refusal> {
    let mut lines = Vec::new();
    match args {
        ["state", path] => show(out, "", State::read(&std::fs::read(path)?)?.all())?,
        ["backup", path] => {
            let mut backup = Backup::open(std::fs::File::open(path)?)?;
            backup.each(|kept| {
                lines.push(file(kept));
                Ok(())
            })?;
            lines.extend(settings(backup.settings));
        }
        ["store", root, origin] => WebStore::open(Path::new(root), origin, Tail::Refuse)?.each(
            |_| true,
            |_, kept| Ok(lines.push(file(kept?))),
        )?,
        ["web-settings", root, origin] => lines = settings(web_settings::read(Path::new(root), origin, Tail::Refuse)?),
        _ => return Err(Refusal::NotThis("a use of this tool; its first lines say how")),
    }
    lines.sort();
    for line in lines {
        writeln!(out, "{line}")?;
    }
    Ok(())
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let mut out = BufWriter::new(io::stdout().lock());
    if let Err(why) = run(&args, &mut out).and_then(|()| Ok(out.flush()?)) {
        eprintln!("{why}");
        std::process::exit(1);
    }
}
