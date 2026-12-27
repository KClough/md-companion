// SPDX-License-Identifier: GPL-3.0-only
//! Applies the Tweaks that the settings name to the console, and removes all others.
//!
//! A Tweak is applied or removed before a frame, as soon as the 68000 is outside the places it changes. A reset
//! leaves them as they are. A saved state records which were on and goes on with those, because the 68000 may be in
//! the middle of one; then the settings count again.

use mdengine::game::Game;
use mdengine::genesis::Genesis;
use mdengine::patch::{Patch, Refused};
use mdprogram::settings::{GameTraits, Settings};
use mdprogram::tweaks::{self, Choice, Choosing, Tweak, REFUSED};
use mdstate::Kind;
use shared::facts::{Change, Edit};

/// The part of a saved state that names the patches that were on.
const PART: &str = "program/tweaks";

#[derive(Default)]
pub struct Tweaks {
    pub all: &'static [Tweak],
    /// Those that do not fit this copy.
    pub refused: Vec<&'static str>,
    /// The others, with the patch for each value.
    patches: Vec<(&'static Tweak, Vec<(&'static str, Patch)>)>,
    wanted: Vec<(&'static Tweak, Patch)>,
    /// The console has the patches in `wanted` and no others.
    settled: bool,
    /// A Tweak is on that marks something in the picture.
    pub marks: bool,
}

/// The values of a Tweak but "off".
fn values(tweak: &'static Tweak) -> impl Iterator<Item = &'static str> {
    tweak.choices().into_iter().skip(1).map(|(value, _)| value)
}

/// Whether a Tweak may have put `word` at `address` of the cartridge `rom`. If so, that word in a saved state does not
/// show that the state is from another copy. Where a copy has a Tweak at places that are not known, the words are
/// compared instead: `rom` holds one that the Tweak replaces, and `word` is what it puts there.
pub fn change(all: &'static [Tweak], rom: &[u8], address: u32, word: u16) -> bool {
    let here = rom.get(address as usize..address as usize + 2);
    let elsewhere = |change: &Change| {
        let Edit { expect, put, .. } = *change else { return false };
        // Past the end of `expect`, what was there is not known.
        let was = |i: usize| expect.get(i * 2..i * 2 + 2);
        put.chunks_exact(2).enumerate().any(|(i, put)| put == word.to_be_bytes() && (was(i).is_none() || was(i) == here))
    };
    let there = |at: u32, length: usize| (at..at + length as u32).any(|at| at & !1 == address & !1);
    let mut choices = all.iter().flat_map(|t| values(t).map(move |value| (t, value)));
    choices.any(|(t, value)| match (shared::fitting(t, value, rom), t.choice(value)) {
        (Some(patch), _) => patch.edits.iter().any(|e| there(e.at, e.expect.len())),
        (None, Some(c)) if c.moves => c.patch.edits.iter().any(elsewhere),
        (None, c) => c.is_some_and(|c| c.patch.edits.iter().any(|e| there(e.at(), e.length()))),
    })
}

impl Tweaks {
    /// `rom`: the cartridge without patches.
    pub fn new(all: &'static [Tweak], rom: &[u8]) -> Tweaks {
        let mut tweaks = Tweaks { all, ..Default::default() };
        for t in all.iter().filter(|t| !t.is_mark()) {
            let fitting: Option<Vec<_>> = values(t).map(|value| Some((value, shared::fitting(t, value, rom)?))).collect();
            match fitting {
                Some(patches) => tweaks.patches.push((t, patches)),
                None => tweaks.refused.push(t.id),
            }
        }
        tweaks
    }

    pub fn choose(&mut self, settings: &Settings, game: &GameTraits) {
        let on = tweaks::on(self.all, settings, game, &self.refused);
        self.marks = on.iter().any(|(t, _)| t.is_mark());
        let patch = |(t, choice): (&'static Tweak, &Choice)| {
            let (_, all) = self.patches.iter().find(|(with, _)| with.id == t.id)?;
            Some((t, all.iter().find(|(value, _)| *value == choice.value)?.1.clone()))
        };
        self.wanted = on.into_iter().filter_map(patch).collect();
        self.settled = false;
    }

    fn patches(&self) -> impl Iterator<Item = &Patch> {
        self.patches.iter().flat_map(|(_, all)| all).map(|(_, patch)| patch)
    }

    /// Those that are on.
    pub fn on(&self) -> impl Iterator<Item = &'static Tweak> + use<'_> {
        self.wanted.iter().map(|(t, _)| *t)
    }

    /// To be called before each frame. Returns a line for the player for each Tweak that cannot be on.
    pub fn apply<G: Game>(&mut self, console: &mut Genesis<G>) -> Vec<String> {
        if self.settled {
            return Vec::new();
        }
        let others = self.patches().filter(|p| !self.wanted.iter().any(|(_, w)| w.id == p.id));
        let busy = others.filter(|p| console.remove_patch(p.id) == Err(Refused::Busy)).count();
        self.settled = busy == 0;
        let mut refused = Vec::new();
        for (tweak, patch) in &self.wanted {
            match console.apply_patch(patch.clone()) {
                Ok(()) | Err(Refused::Already) => {}
                Err(Refused::Busy) => self.settled = false,
                // It overlaps another choice of the same Tweak that is still to be removed.
                Err(Refused::Overlap) if !self.settled => {}
                Err(_) => refused.push(*tweak),
            }
        }
        self.wanted.retain(|(t, _)| !refused.iter().any(|r| r.id == t.id));
        self.refused.extend(refused.iter().map(|t| t.id));
        refused.iter().map(|t| format!("{}: {}", t.label, REFUSED.to_lowercase())).collect()
    }

    /// Records in a saved state which patches are on.
    pub fn record<G: Game>(&self, console: &Genesis<G>, state: &mut Vec<u8>) {
        let on: Vec<_> = self.patches().map(|p| p.id).filter(|id| console.has_patch(id)).collect();
        mdstate::put_bytes(state, PART, Kind::Text, false, on.join("\n").as_bytes());
    }

    /// To be called before a state is loaded: puts on the patches that were on when it was made, wherever the 68000
    /// is now. A state without that record leaves them as they are.
    pub fn restore<G: Game>(&mut self, console: &mut Genesis<G>, state: &[u8]) {
        self.settled = false;
        if let Some(on) = mdstate::text(state, PART) {
            let patches = self.patches().filter(|p| on.lines().any(|id| id == p.id));
            console.set_patches(patches.cloned().collect());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::older;
    use mdprogram::saves::other_copy;
    use shared::facts;

    /// A state of the versions before that does not say its copy, made as the 68000 read `word` at `at`.
    fn old_state(at: u32, word: u16) -> String {
        let head = format!(r#"{{"machine":{{"cpu":{{"opcodePc":{at},"opcode":{word}}}}}}}"#);
        let file = [&b"SFRS"[..], &2u32.to_le_bytes(), &(head.len() as u32).to_le_bytes(), head.as_bytes()].concat();
        older::moment(&file).unwrap().copy
    }

    const fn choice(patch: facts::Patch, moves: bool) -> Choice {
        Choice { value: "on", label: "Fast", suggest: None, patch, moves }
    }
    const fn tweak(id: &'static str, choices: &'static [Choice]) -> Tweak {
        Tweak { id, label: "", normal: "", hint: "", six_button: false, pad: facts::Table(&[]), keys: facts::Table(&[]), choices }
    }
    const fn edit(at: u32) -> Change {
        Edit { at, expect: &[0x30, 0x04], put: &[0x60, 0x04] }
    }
    const FIRST: facts::Patch = facts::Patch { id: "walk", edits: &[edit(0x100), edit(0x180)] };
    const SECOND: facts::Patch = facts::Patch { id: "walk", edits: &[edit(0x200), edit(0x280)] };
    static TWO_COPIES: &[Tweak] = &[tweak("walking", &[choice(FIRST, false), choice(SECOND, false)])];
    static MOVES: &[Tweak] = &[tweak("walking", &[choice(FIRST, true)])];

    /// A cartridge that holds what the Tweak replaces at these places.
    fn rom(places: &[usize]) -> Vec<u8> {
        let mut rom = vec![0; 0x1000];
        places.iter().for_each(|&at| rom[at..at + 2].copy_from_slice(&[0x30, 0x04]));
        rom
    }

    #[test]
    fn the_patch_that_fits_whole() {
        let patched = |places: &[usize]| Tweaks::new(TWO_COPIES, &rom(places)).patches().map(|p| p.edits[0].at).collect::<Vec<_>>();
        assert_eq!(patched(&[0x100, 0x180]), [0x100]);
        assert_eq!(patched(&[0x200, 0x280]), [0x200]);
        assert!(patched(&[0x100, 0x280]).is_empty(), "half of each");
        assert_eq!(Tweaks::new(TWO_COPIES, &rom(&[0x100, 0x280])).refused, ["walking"]);
        assert_eq!(TWO_COPIES[0].choices(), [("off", ""), ("on", "Fast")]);
    }

    #[test]
    fn the_rest_of_what_is_replaced_is_read_from_the_cartridge() {
        const DOUBLED: facts::Patch = facts::Patch { id: "gold", edits: &[facts::Times { at: 0x10, expect: &[0, 1], words: 3, by: 2 }] };
        const ROUTINE: facts::Patch = facts::Patch { id: "code", edits: &[Edit { at: 0x10, expect: &[0, 1], put: &[7; 6] }] };
        let mut rom = vec![0; 0x20];
        rom[0x10..0x16].copy_from_slice(&[0, 1, 0, 200, 3, 4]);
        let edit = |of, rom: &[u8]| shared::patch(of, rom).edits.remove(0);
        for (of, put) in [(&DOUBLED, [0, 2, 1, 144, 6, 8]), (&ROUTINE, [7; 6])] {
            assert_eq!((edit(of, &rom).expect, edit(of, &rom).put), (rom[0x10..0x16].to_vec(), put.to_vec()));
            assert!(shared::patch(of, &rom).check(&rom).is_ok());
            assert!(shared::patch(of, &rom).check(&[9; 0x20]).is_err(), "another revision");
            assert!(shared::patch(of, &rom[..0x14]).check(&rom[..0x14]).is_err(), "past the end");
        }
    }

    #[test]
    fn a_state_with_a_tweak_on_in_another_release() {
        let other = |all, rom: &[u8], at: u32, word| other_copy(&old_state(at, word), "", rom, &|at, word| change(all, rom, at, word));
        let second = rom(&[0x200, 0x280]);
        assert!(!other(TWO_COPIES, &second, 0x200, 0x3004), "played without the Tweak");
        assert!(!other(TWO_COPIES, &second, 0x200, 0x6004), "played with it");
        assert!(other(TWO_COPIES, &second, 0x100, 0x6004), "played with it in the first release");
        let elsewhere = rom(&[0x300]);
        assert!(!other(MOVES, &elsewhere, 0x300, 0x6004), "played with a Tweak at places that are not known");
        assert!(other(MOVES, &elsewhere, 0x300, 0x6006), "neither: another copy");
        assert!(other(MOVES, &elsewhere, 0x400, 0x6004), "no Tweak changes this place");
    }
}
