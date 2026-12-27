// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show, read from work RAM.

use crate::facts::{fighter_of, foes, in_hand, on_ground, scene, to_next_life, Find, Foe, Weapon, CHOICE, PLAYERS, STREET};
use crate::wideview::{P2_LIVES, TWO_PLAYERS};
use shared::streetpages::Status;
use shared::{Bytes, View};

const GONE: i32 = 0xffff;

pub struct Side {
    /// 0 or 1.
    pub player: usize,
    pub fighter: usize,
    pub weapon: Option<Weapon>,
}
say::fields!(Side { player, fighter, weapon });

pub struct Street {
    pub foes: Vec<Foe>,
    pub sides: Vec<Side>,
    pub ground: Vec<Find>,
    /// The player asked how a guardian is beaten, and what is hidden.
    pub help: bool,
}
say::fields!(Street { foes, sides, ground, help });

pub struct Seen {
    pub status: Option<Status>,
    /// The fighters under the players' marks while they choose.
    pub choosing: Option<Vec<usize>>,
    pub street: Option<Street>,
}
say::fields!(Seen { status, choosing, street });

#[derive(Default)]
pub struct Reader {
    pub help: bool,
    /// Who stood in each place of the game's list, and the most strength seen there: the game keeps no full figure.
    pub(crate) seen: [Option<(String, i32)>; 6],
}

fn status(ram: &[u8]) -> Option<Status> {
    let (lives, health) = (ram.u16(0xef82), ram.u16(0xef80));
    let alone = ram.u16(TWO_PLAYERS) == 0 && ram.u16(P2_LIVES) == GONE;
    (alone && lives != GONE && health != 0).then(|| Status {
        lives: lives + 1,
        health,
        score: format!("{:x}", ram.u32(0xef96) >> 8).parse().unwrap_or(0),
        next: Some(to_next_life(ram, PLAYERS[0]).map_or("No more".into(), |missing| format!("{missing} points"))),
        special: Some("8 HP normally".into()),
    })
}

fn sides(ram: &[u8]) -> Vec<Side> {
    let there = |(_, base): &(usize, i32)| ram.u16(*base) != 0 && ram.u16(base + 0x82) != GONE;
    let side = |(player, base)| Side { player, fighter: fighter_of(ram, base), weapon: in_hand(ram, base) };
    PLAYERS.into_iter().enumerate().filter(there).map(side).collect()
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let scene = scene(ram);
        let mut foes = if scene == STREET { foes(ram) } else { Vec::new() };
        let mut before = std::mem::take(&mut self.seen);
        for foe in &mut foes {
            let most = before[foe.slot].take().filter(|(who, _)| *who == foe.who).map_or(0, |(_, full)| full);
            foe.full = most.max(foe.left);
            self.seen[foe.slot] = Some((foe.who.clone(), foe.full));
        }
        let sides = if scene == STREET { sides(ram) } else { Vec::new() };
        let players = if ram.u16(TWO_PLAYERS) != 0 { 2 } else { 1 };
        Seen {
            status: status(ram),
            choosing: (scene == CHOICE).then(|| PLAYERS[..players].iter().map(|&base| fighter_of(ram, base)).collect()),
            street: (!sides.is_empty()).then(|| Street { foes, sides, ground: on_ground(ram), help: self.help }),
        }
    }
}
