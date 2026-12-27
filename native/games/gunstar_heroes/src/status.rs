// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show of a stage: the players, what the first one holds, the guardian, the palace and the ground.

use crate::guardians::{boss_meter, guardian, palace, Guardian, Palace};
use crate::map::{ground, Ground};
use crate::weapons::{arms, figure, known_shots, Arms, Figure, NAMES, SHOTS};
use crate::wideview::{playing, ACTIVE, STAGE};
use shared::{Bytes, View};

pub struct Gear {
    pub score: i64,
    pub first: &'static str,
    pub second: &'static str,
    pub active: String,
    pub boss: Option<i32>,
}
say::fields!(Gear { score, first, second, active, boss });

/// $AD98 reads the low digit then four packed pairs. $AEFA and $AF28
/// select the two icons by $6E and $70 and test bits 0 and 1 at $72.
pub fn equipment(ram: &[u8]) -> Option<Gear> {
    if ram.u8(ACTIVE) & 1 == 0 || !playing(ram) {
        return None;
    }
    let pair = |at: i32| (ram.u8(at) >> 4) * 10 + (ram.u8(at) & 15);
    let score = (0xa465..=0xa468).fold(ram.u8(0xa464) as i64 & 15, |all, at| all * 100 + pair(at) as i64);
    let name = |at: i32| NAMES.get(ram.u16(at) as usize / 4).filter(|_| ram.u16(at) % 4 == 0).copied().unwrap_or("");
    let (first, second) = (name(0xa46e), name(0xa470));
    let mode = ram.u8(0xa472);
    let firing = [(1, first), (2, second)].into_iter().filter(|(bit, name)| mode & bit != 0 && !name.is_empty());
    let active = firing.map(|(_, name)| name).collect::<Vec<_>>().join(" + ");
    Some(Gear { score, first, second, active, boss: boss_meter(ram) })
}

pub struct Status {
    pub stage: i32,
    pub vitality: i32,
    /// Some(true) when player one is not in the game, else None.
    pub first_out: Option<bool>,
    /// Player two's vitality.
    pub second: Option<i32>,
}
say::fields!(Status { stage, vitality, first_out, second });

pub fn status(ram: &[u8]) -> Option<Status> {
    let index = ram.u16(STAGE);
    if !playing(ram) || index % 4 != 0 || index > 24 {
        return None;
    }
    let plays = |bit: i32| ram.u8(ACTIVE) & bit != 0;
    Some(Status {
        stage: 1 + index / 4,
        vitality: if plays(1) { ram.s16(0xa424).max(0) } else { 0 },
        first_out: (!plays(1)).then_some(true),
        second: plays(2).then(|| ram.s16(0xa624).max(0)),
    })
}

pub struct Seen {
    pub gear: Option<Gear>,
    pub player: Option<Status>,
    pub arms: Option<Arms>,
    /// Every shot at the difficulty being played.
    pub figures: Vec<Figure>,
    pub guardian: Option<Guardian>,
    pub palace: Option<Palace>,
    /// The ground of the part the player is in.
    pub ground: Option<Ground>,
}
say::fields!(Seen { gear, player, arms, figures, guardian, palace, ground });

#[derive(Default)]
pub struct Reader {
    /// The guardian of the last look.
    foe: Option<Guardian>,
    /// The strength was not counting at the last look, so a guardian met now is at the start.
    fresh: bool,
    last: u64,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Seen {
        // The frame number jumped (a saved state, a rewind): how this fight began is not known.
        if !(self.last..=self.last + 120).contains(&frame) {
            *self = Reader::default();
        }
        self.last = frame;
        let known = known_shots(rom);
        let player = status(ram);
        let mut foe = if known && player.is_some() { guardian(rom, ram) } else { None };
        if let Some(foe) = &mut foe {
            let number = |g: &Guardian| g.form.as_ref().map(|f| f.number);
            let same = self.foe.as_ref().filter(|last| last.name == foe.name && number(last) == number(foe));
            // Some win strength back, never more than they began with.
            foe.full = match same {
                Some(last) => last.full,
                None => self.fresh.then_some(foe.strength),
            };
        }
        self.fresh = foe.is_none() && playing(ram);
        self.foe = foe.clone();
        let arms = if known { arms(ram) } else { None };
        let figures = arms.iter().flat_map(|a| SHOTS.iter().map(|shot| figure(rom, shot, a.level))).collect();
        Seen {
            gear: player.as_ref().and_then(|_| equipment(ram)),
            ground: player.as_ref().and_then(|_| ground(ram)),
            player,
            arms,
            figures,
            guardian: foe,
            palace: if known { palace(ram) } else { None },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::wideview::{SCENE, STAGE_PLAY};

    #[test]
    fn the_part_after_the_core_is_a_stage_too() {
        let mut ram = vec![0; 0x10000];
        for (at, word) in [(SCENE, STAGE_PLAY), (ACTIVE, 0x100), (0xa414, 200), (STAGE, 24)] {
            ram[at as usize..][..2].copy_from_slice(&(word as u16).to_be_bytes());
        }
        assert_eq!(status(&ram).map(|s| s.stage), Some(7));
    }
}
