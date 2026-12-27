// SPDX-License-Identifier: GPL-3.0-only
//! The cartridge's own names. Each table is a run of entries, each a length byte and that many letters, ended by $FF. Items
//! (128) and classes (32) lie one after the other with two longs that point at them ($10084); spells (44), members (30) and
//! enemies (103) likewise with three ($82C4). They are found by that structure, so that another version either matches or
//! gives no names.

use crate::romdata::titled;
use shared::Bytes;

#[derive(Default)]
pub struct Names {
    items: Vec<String>,
    spells: Vec<String>,
    allies: Vec<String>,
    enemies: Vec<String>,
}

/// The entries from `at` on, and where they end.
fn run(rom: &[u8], mut at: i32) -> (Vec<i32>, i32) {
    let mut entries = Vec::new();
    while entries.len() < 256 {
        let length = rom.u8(at);
        let has_letter = |n: i32| (1..=n).any(|i| (0x20..0x7f).contains(&rom.u8(at + i)));
        if !(1..=20).contains(&length) || !has_letter(length) {
            break;
        }
        entries.push(at);
        at += length + 1;
    }
    (entries, at)
}

/// Item names are laid out for a narrow column: $0D stands for a space, $0B splits a word.
fn read(rom: &[u8], entries: &[i32]) -> Vec<String> {
    let letter = |c: i32| match c {
        0x0d => Some(' '),
        0x20..=0x7e => Some(c as u8 as char),
        _ => None,
    };
    let name = |at: i32| (1..=rom.u8(at)).filter_map(|i| letter(rom.u8(at + i))).collect::<String>();
    entries.iter().map(|&at| titled(&name(at))).collect()
}

impl Names {
    pub fn read(rom: &[u8]) -> Names {
        let ended = |(entries, end): (Vec<i32>, i32), count: usize| (entries.len() == count && rom.u8(end) == 0xff).then_some(entries);
        let mut names = Names::default();
        for at in (0..rom.len() as i32 - 12).step_by(2) {
            let [p, q, r] = [0, 4, 8].map(|n| rom.address(at + n));
            if p < 0x200 || q <= p || q >= rom.len() as i32 {
                continue;
            }
            let (first, end) = run(rom, p);
            if names.items.is_empty() && end + 1 == q {
                if let (Some(items), Some(_)) = (ended((first.clone(), end), 128), ended(run(rom, q), 32)) {
                    names.items = read(rom, &items);
                }
            }
            if names.spells.is_empty() && first.get(44) == Some(&q) && first.get(74) == Some(&r) {
                if let Some(enemies) = ended(run(rom, r), 103) {
                    names.spells = read(rom, &first[..44]);
                    names.allies = read(rom, &first[44..74]);
                    names.enemies = read(rom, &enemies);
                }
            }
            if !names.items.is_empty() && !names.spells.is_empty() {
                break;
            }
        }
        names
    }

    pub fn item(&self, n: i32) -> String {
        self.items.get(n as usize).cloned().unwrap_or_else(|| format!("Item {n}"))
    }

    pub fn spell(&self, n: i32) -> String {
        self.spells.get(n as usize).cloned().unwrap_or_else(|| format!("Spell {n}"))
    }

    pub fn ally(&self, n: i32) -> String {
        self.allies.get(n as usize).cloned().unwrap_or_else(|| format!("Member {n}"))
    }

    pub fn enemy(&self, n: i32) -> String {
        self.enemies.get(n as usize).cloned().unwrap_or_else(|| format!("Enemy {n}"))
    }
}
