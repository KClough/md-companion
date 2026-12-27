// SPDX-License-Identifier: GPL-3.0-only
//! Local folders behind the calls for Android's picked folders. As there, a file never replaces another one: if its
//! name is taken, it gets a new one.

use mdhost::{Entry, How};
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

fn entry(path: &Path) -> io::Result<Entry> {
    let about = fs::metadata(path)?;
    let modified = about.modified()?.duration_since(UNIX_EPOCH).map(|t| t.as_millis() as u64).ok();
    let name = path.file_name().unwrap().to_string_lossy().into_owned();
    Ok(Entry { place: path.to_string_lossy().into_owned(), name, folder: about.is_dir(), size: Some(about.len()), modified })
}

fn free(folder: &Path, name: &str) -> PathBuf {
    let wanted = folder.join(name);
    if wanted.exists() { folder.join(format!("{name} (1)")) } else { wanted }
}

pub fn list(folder: &str) -> io::Result<Vec<Entry>> {
    fs::read_dir(folder)?.map(|e| entry(&e?.path())).collect()
}

pub fn open(file: &str, how: How) -> io::Result<File> {
    match how {
        How::Read => File::open(file),
        How::Write => File::options().write(true).truncate(true).create(true).open(file),
    }
}

pub fn make(folder: &str, name: &str, is_folder: bool) -> io::Result<Entry> {
    let path = free(Path::new(folder), name);
    if is_folder { fs::create_dir(&path)? } else { File::create(&path).map(drop)? }
    entry(&path)
}

pub fn rename(place: &str, name: &str) -> io::Result<Entry> {
    let to = free(Path::new(place).parent().unwrap(), name);
    fs::rename(place, &to)?;
    entry(&to)
}

pub fn remove(place: &str) -> io::Result<()> {
    fs::remove_file(place)
}
