// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show, read from work RAM and the game's own table of shots.

use shared::weaponcards::{harm_text, Arms, Card, Seen};
use shared::{Bytes, View};

const PLANETS: [&str; 5] = ["Hydra", "Gorgon", "Seiren", "Haides", "Ellis"];

pub const STAGE: i32 = 0xf2a0;
const SCORE: i32 = 0xf2a4;
const LIVES: i32 = 0xf2b4;
/// The score that gives the next life; 0 before a game.
const NEXT_LIFE: i32 = 0xf2b6;
/// The slot in use.
const USING: i32 = 0xf2ba;
/// A bit for each weapon slot, in a byte of their own.
const WEAPONS: i32 = 0xf2bd;
/// 0 for Normal; Hard and Mania have others.
const DIFFICULTY: i32 = 0xf10e;
/// 1 with the claws.
const CLAWS: i32 = 0xa802;

/// The five weapon slots in the order the C button cycles them. Slots 0 and 1 are always held; their bits mean the
/// upgrade. Slots 2 to 4 are held when their bit is set.
fn weapon_name(slot: i32, bits: i32) -> &'static str {
    match slot {
        0 if bits & 1 != 0 => "Sever",
        0 => "Twin Shot",
        1 if bits & 2 != 0 => "Lancer",
        1 => "Back Fire",
        2 => "Wave",
        3 => "Fire",
        4 => "Hunter",
        _ => "",
    }
}

/// What a weapon does and the kinds of shot it fires, in the game's own firing order (ROM table at $1954).
fn fires(weapon: &str) -> (&'static str, &'static [i32]) {
    match weapon {
        "Twin Shot" => ("Two shots ahead", &[4]),
        "Back Fire" => ("Ahead and behind", &[6, 7]),
        "Sever" => ("Lasers ahead", &[5]),
        "Lancer" => ("Lasers ahead and behind", &[8, 9]),
        "Wave" => ("Waves ahead", &[10, 11]),
        "Fire" => ("Fire ahead, up and down", &[4, 14, 15]),
        _ => ("Seeks targets", &[18]),
    }
}

/// A kind's harm is read from the ROM's shot table ($1FFA, 16 bytes a kind from kind 4, fifth word), which a hit takes off
/// the target's strength ($437A).
fn harm(rom: &[u8], ram: &[u8], kinds: &[i32]) -> Option<String> {
    // Only where the code that takes a hit off a target is the one that was read.
    if rom.u16(0x437e) != 0x936a {
        return None;
    }
    // The game adds half again in this case when it makes a shot ($1FD6).
    let more = ram.u8(0xf1ed) & 0x80 != 0 && ram.u16(0xf29e) == 0;
    let of = |kind: &i32| {
        let base = rom.u16(0x1ffa + (kind - 4) * 16 + 8);
        if more { base + (base >> 1) } else { base }
    };
    harm_text(kinds.iter().map(of).collect())
}

fn arms(rom: &[u8], ram: &[u8]) -> Arms {
    let (bits, using) = (ram.u8(WEAPONS), ram.u16(USING));
    let card = |slot: i32| {
        if slot > 1 && bits & 1 << slot == 0 {
            return Card::NOT_FOUND;
        }
        let name = weapon_name(slot, bits);
        let (does, kinds) = fires(name);
        Card { name: Some(name), using: slot == using, does, harm: harm(rom, ram, kinds) }
    };
    // Normal takes the weapon in use; Hard and Mania take every one ($41C2-$41E4).
    let gone = if ram.u16(DIFFICULTY) != 0 {
        (bits != 0).then(|| "Every weapon you found".to_string())
    } else if using > 1 {
        Some(weapon_name(using, bits).to_string())
    } else {
        (bits & 1 << using != 0).then(|| format!("{} (back to {})", weapon_name(using, bits), weapon_name(using, 0)))
    };
    let claws = (ram.u16(CLAWS) == 1).then(|| "the claws".to_string());
    let kept = if gone.is_some() { " With the Keep weapons Tweak, weapons stay." } else { "" };
    let lost: Vec<String> = gone.into_iter().chain(claws).collect();
    let lost = match &lost[..] {
        [] => "A lost ship takes no weapon.".into(),
        lost => format!("A lost ship takes: {}.{kept}", lost.join(" and ")),
    };
    Arms { cards: (0..5).map(card).collect(), lost }
}

pub struct Reader;

impl View for Reader {
    type Seen = Option<Seen>;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Option<Seen> {
        let next = ram.u32(NEXT_LIFE);
        let (stage, bits) = (ram.u16(STAGE), ram.u8(WEAPONS));
        let held = |slot: &i32| *slot < 2 || bits & 1 << slot != 0;
        (next != 0).then(|| Seen {
            place: PLANETS.get(stage as usize).map_or_else(|| format!("Stage {}", stage + 1), |name| name.to_string()),
            lives: ram.u16(LIVES),
            score: ram.u32(SCORE).wrapping_mul(10),
            next: next.wrapping_mul(10),
            claws: None,
            weapon: weapon_name(ram.u16(USING), bits),
            held: (0..5).filter(held).map(|slot| weapon_name(slot, bits)).collect(),
            arms: arms(rom, ram),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_lost_ship_takes_the_upgrade_in_use() {
        let mut ram = vec![0; 0x10000];
        ram[NEXT_LIFE as usize + 3] = 100;
        ram[WEAPONS as usize] = 0b01001;
        let seen = Reader.read(&[], &ram, 0).unwrap();
        assert_eq!((seen.weapon, &seen.held[..]), ("Sever", &["Sever", "Back Fire", "Fire"][..]));
        assert_eq!(seen.arms.lost, "A lost ship takes: Sever (back to Twin Shot). With the Keep weapons Tweak, weapons stay.");
        ram[USING as usize + 1] = 1;
        assert_eq!(Reader.read(&[], &ram, 0).unwrap().arms.lost, "A lost ship takes no weapon.");
    }
}
