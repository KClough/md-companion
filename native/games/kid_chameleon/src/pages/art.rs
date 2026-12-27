// SPDX-License-Identifier: GPL-3.0-only
//! The level as one picture in the game's own art, made again when a block breaks, and the letters of the opening story.

use crate::marks::list;
use crate::player::whereabouts;
use crate::wideview::{clear_pattern, layout_entry, level_ready, FAR_STILL, GAME_MODE, HEIGHT_BLOCKS, LAYOUT, LEVEL, WIDTH_BLOCKS};
use mdengine::genesis::Genesis;
use mdengine::vdp::Vdp;
use mdpages::artmap::{brightness, Facts};
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use mdpages::{Console, Kept};
use shared::blind::{self, Blind};
use shared::Bytes;
use widescreen::Machine;

const PAUSED: i32 = 0xfad0;
/// Ghost blocks: a list of rows of them, each with its first block, how many and whether they stand one under the other.
const GHOSTS: i32 = 0xf8da;
const GHOST: [u8; 2] = [0xe3, 0x04];
/// Frames from one look at the level to the next.
const EVERY: u32 = 16;

#[derive(Default)]
pub struct Land {
    asked: u32,
    key: String,
    /// The game's memory with every ghost block there: they come and go by themselves, and the map shows them all.
    still: Vec<u8>,
    clear: i32,
}

/// The beginning of the keys of a level's pictures.
pub fn key_of(level: i32) -> String {
    format!("kid {level} ")
}

fn steady(ram: &[u8]) -> Vec<u8> {
    let mut copy = ram.to_vec();
    for entry in list(ram, GHOSTS, 16) {
        let step = if ram.u8(entry + 15) != 0 { 2 * ram.u16(WIDTH_BLOCKS) } else { 2 };
        let from = ram.u16(entry + 8);
        for at in (0..ram.u8(entry + 14)).map(|i| from + i * step).filter(|at| (LAYOUT..0xfffe).contains(at)) {
            copy[at as usize..][..2].copy_from_slice(&GHOST);
        }
    }
    copy
}

fn key(ram: &[u8]) -> String {
    let end = (LAYOUT + 2 * ram.u16(WIDTH_BLOCKS) * ram.u16(HEIGHT_BLOCKS)).min(0x10000);
    // A block in the middle of its bounce has the number of the ground behind it, and some blocks turn without end.
    let moves = |entry: i32| entry >> 12 == 6 || entry >> 8 == 0x8d;
    let blocks = (LAYOUT..end).step_by(2).map(|at| (at, ram.u16(at))).filter(|&(_, entry)| !moves(entry));
    let sum = blocks.fold(0i32, |sum, (at, entry)| sum.wrapping_mul(31).wrapping_add(entry + at));
    format!("{}{sum}", key_of(ram.u16(LEVEL)))
}

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        if self.asked % EVERY == 0 || !self.key.starts_with(&key_of(c.ram.u16(LEVEL))) {
            self.still = steady(c.ram);
            self.key = key(&self.still);
        }
        self.asked = self.asked.wrapping_add(1);
        self.key.clone()
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        whereabouts(c.ram).map(|at| at.size.map(|n| n as usize))
    }

    /// Not in the pause, which is dim: the page keeps the picture it has.
    fn in_play(&mut self, c: &Console) -> bool {
        let m = Machine { rom: c.rom, ram: c.ram, vdp: c.vdp };
        level_ready(&m) && c.ram.u8(FAR_STILL) == 0 && c.ram.u8(PAUSED) == 0 && whereabouts(c.ram).is_some()
    }

    fn prepare(&mut self, c: &Console) -> bool {
        self.clear = clear_pattern(c.vdp, 0);
        true
    }

    /// The colours the ground keeps: the others glow, or flash when Kid is hurt.
    fn colours(&self, c: &Console) -> u32 {
        brightness(&c.vdp.cram[..7]) + brightness(&c.vdp.cram[11..32])
    }

    /// The far picture moves at speeds of its own: the map has the ground on the backdrop's colour.
    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        let entry = if layer == 0 { layout_entry(c.rom, &self.still, x, y) } else { 0 };
        (if entry != 0 { entry } else { self.clear }) as u16
    }
}

const LINE: usize = 2;
const LETTERS: [char; 42] = [
    'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y',
    'Z', '·', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '.', '\'', ',', '!', '?',
];
const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 0,
    edges: &[2],
    // The story has no window: nine clear tiles.
    frame: Some([0x100; 9]),
    frame_line: Some(LINE),
    ..StyleFacts::new(0x7d2, LETTERS.len(), |code| LETTERS.get(code.wrapping_sub(1)).copied())
};

/// The opening story's place in the game, and the frame from power-on by which its letters are there if nothing is pressed.
const STORY: i32 = 0x18;
const THERE: u64 = 650;
/// Frames of the second console to one of the player's.
const PACE: usize = 4;

fn read(ram: &[u8], vdp: &Vdp) -> Option<Look> {
    if ram.u16(GAME_MODE) != STORY {
        return None;
    }
    let mut vram = vec![0; 0x10000];
    let font = (FACTS.font_tile + 1) * 32..(FACTS.font_tile + 1 + LETTERS.len()) * 32;
    vram[font.clone()].copy_from_slice(&vdp.vram[font]);
    let look = read_from(&FACTS, &Source { vram: &vram, cram: &vdp.cram, reg: &[0; 24] })?;
    (look.back == [0, 0, 0, 255] && contrast(look.text, look.back) >= 4.5).then_some(look)
}

/// The look. The game writes over the letters after the story, so a second console runs to it when the player's was not
/// seen there.
pub struct LookWatch {
    look: Option<Look>,
    second: Option<Box<Genesis<Blind>>>,
    done: bool,
}

impl LookWatch {
    pub fn new(kept: &Kept) -> LookWatch {
        // A look kept from an earlier run makes the second console unnecessary.
        LookWatch { look: None, second: None, done: kept.get("look").is_some() }
    }

    pub fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    pub fn after_frame(&mut self, c: &Console) {
        if self.done || c.frame < THERE {
            return;
        }
        if c.frame == THERE {
            self.look = read(c.ram, c.vdp);
        } else {
            let second = self.second.get_or_insert_with(|| blind::console(c.rom));
            for _ in 0..PACE {
                blind::run_frame(second);
            }
            if second.frame < THERE {
                return;
            }
            self.look = read(&second.board.mem.ram[..], &second.board.vdp);
        }
        // The story is over when a player pressed Start before it.
        self.done = c.frame != THERE || self.look.is_some();
        self.second = None;
    }
}
