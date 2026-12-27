// SPDX-License-Identifier: GPL-3.0-only
//! What a game that follows the play (`shared::follow`) is given: its records among the program's saves, and random
//! numbers.

use mdprogram::saves::Notebook;
use shared::follow::{Around, Notes};
use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};

struct Records(Notebook);

impl Notes for Records {
    fn note(&self, name: &str) -> Result<Option<Vec<u8>>, ()> {
        self.0.note(name).map_err(|_| ())
    }

    fn keep_note(&mut self, name: &str, bytes: Vec<u8>) {
        self.0.keep_note(name, bytes);
    }
}

pub fn around(notes: Notebook) -> Around {
    Around { notes: Box::new(Records(notes)), random: Box::new(random) }
}

/// Taken from the random seeds of the standard library's hash tables: good for names, not for secrets.
fn random(bytes: &mut [u8]) {
    for part in bytes.chunks_mut(8) {
        let number = RandomState::new().build_hasher().finish().to_le_bytes();
        part.copy_from_slice(&number[..part.len()]);
    }
}
