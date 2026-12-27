// SPDX-License-Identifier: GPL-3.0-only
//! The sprites around the console's picture, at the places the game works out for them before it cuts them to the console's
//! screen.
//!
//! Once a turn the game builds a list of 80 sprites at $FF9400 (y, size and link, tile word, x): the ship and its shield,
//! 22 of the player's shots and Claws, 16 enemy bullets, then 40 for enemies, pick-ups and explosions. $5936 sends the list
//! to the chip in the next vertical blank.
//!
//! The enemy part comes from the records at $FF8A00, through $50CA (top view) or $5198 (side view): an object of one sprite
//! is put at x = 1 when its x leaves 1-$1FF. A larger one goes through $524E, a sprite for every 4 by 4 cells, and each
//! piece past x $1C0 (the console's right edge), left of the chip's range or outside y 0-$1FF gets x = 1 or y = 0.
//!
//! So every enemy sprite has its number in the list, its tiles and its colours, and only the place is lost. It is taken from
//! the same registers and records at the moment the game writes the sprite, and the margins draw it there, in the game's
//! own order.

use crate::ground::Ground;
use crate::status::MODE;
use mdengine::game::Watches;
use mdengine::genesis::Board;
use mdengine::m68k::M68k;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::Sprite;

/// The sprite list in work RAM, and how many sprites it holds.
const LIST: i32 = 0x9400;
const SPRITES: usize = 80;
/// The shield's sprite. Without a shield it is a mask at x 0, for the lines of the status bar only: not for the margins.
pub const MASK: usize = 1;
/// A height at which a sprite is not seen.
pub const OUT_OF_SIGHT: i32 = 0x4000;

/// The instructions watched, in the US release: the start of the enemy part in either view, a single sprite and a piece just
/// written, and the list about to be sent.
const BUILD_START: [u32; 2] = [0x50ca, 0x5198];
const SINGLE_DONE: [u32; 2] = [0x516e, 0x5224];
const PIECE_DONE: u32 = 0x5348;
const LIST_SENT: u32 = 0x5936;
/// The first bytes at each of them, to know the release by.
const SIGNS: [(u32, &[u8]); 6] = [
    (0x50ca, &[0x20, 0x7c, 0x00, 0xff, 0x8a, 0x00, 0x22, 0x7c, 0x00, 0xff, 0x95, 0x40]),
    (0x5198, &[0x20, 0x7c, 0x00, 0xff, 0x8a, 0x00, 0x22, 0x7c, 0x00, 0xff, 0x95, 0x40]),
    (0x516e, &[0x32, 0xc0, 0x53, 0x46, 0x52, 0x68, 0x00, 0x08]),
    (0x5224, &[0x32, 0xc0, 0x53, 0x46, 0x52, 0x68, 0x00, 0x08]),
    (0x5348, &[0x50, 0x89, 0x53, 0x46, 0x52, 0x45, 0x51, 0xc8]),
    (0x5936, &[0x32, 0x3c, 0xa8, 0x00, 0x61, 0x00]),
];

const CAMERA_Y: i32 = 0x99a0;
/// The width and height in pixels of an object of several pieces, as the builder keeps them.
const SIZE: [i32; 2] = [0x97c0, 0x97c2];

/// How many bytes earlier than in the US release the watched code lies in this cartridge. None where it is not found.
pub fn code_earlier(rom: &[u8]) -> Option<u32> {
    let there = |&(at, bytes): &(u32, &[u8]), earlier: u32| rom.get((at - earlier) as usize..).is_some_and(|rom| rom.starts_with(bytes));
    [0, 6].into_iter().find(|&earlier| SIGNS.iter().all(|sign| there(sign, earlier)))
}

/// Pixels from an object's corner to one of its pieces in a row or column, `n` from the first and `left` from the last. A
/// mirrored object is filled from its far side, and its last, narrower piece starts at the corner.
fn piece_offset(n: i32, left: i32, size: i32, mirrored: bool) -> i32 {
    match (mirrored, left) {
        (false, _) => n * 32,
        (true, 0) => 0,
        _ => size - left * 32,
    }
}

/// The true place of an enemy's sprite, and what the game wrote for it.
#[derive(Clone, Copy)]
struct True {
    x: i32,
    y: i32,
    wrote: [i32; 2],
}

/// Where a sprite of the list on show is.
#[derive(Clone, Copy, Default, PartialEq)]
pub enum State {
    /// An empty place in the list.
    #[default]
    Empty,
    /// Where the chip has it.
    Chip,
    /// Elsewhere.
    Elsewhere,
}

pub struct FieldSprites {
    /// The list on show, by sprite number.
    pub list: [(Sprite, State); SPRITES],
    /// The same as the game sent it. None before the first.
    sent: Option<Box<[u8; SPRITES * 8]>>,
    /// The enemy sprites in the list being built.
    known: [Option<True>; SPRITES],
    /// The ground enemies, taken when the list on show was built.
    pub ground: Ground,
    /// The list being built is a top view's.
    top: bool,
}

impl Default for FieldSprites {
    fn default() -> Self {
        let list = [(Sprite::default(), State::Empty); SPRITES];
        FieldSprites { list, sent: None, known: [None; SPRITES], ground: Ground::default(), top: false }
    }
}

fn signed(word: i32) -> i32 {
    word as i16 as i32
}

impl FieldSprites {
    pub fn watch(earlier: u32, watches: &mut Watches) {
        let all = BUILD_START.into_iter().chain(SINGLE_DONE).chain([PIECE_DONE, LIST_SENT]);
        all.for_each(|at| watches.code(at - earlier));
    }

    /// The processor is at `at`, counted as in the US release.
    pub fn reached(&mut self, at: u32, cpu: &M68k, board: &Board) {
        let ram = &board.mem.ram[..];
        let register = |n: usize| (cpu.r[n] & 0xffff) as i32;
        if BUILD_START.contains(&at) {
            self.known.fill(None);
            self.top = at == BUILD_START[0];
            if self.top {
                self.ground.build(board.mem.rom(), ram);
            }
        } else if SINGLE_DONE.contains(&at) {
            self.note(ram, register(8), register(9) - 6, register(0), [0, 0]);
        } else if at == PIECE_DONE {
            let flips = ram.u8((register(8) + 4) & 0xffff);
            let dx = piece_offset(register(5), register(0), ram.u16(SIZE[0]), flips & 0x08 != 0);
            let dy = piece_offset(register(4), register(1), ram.u16(SIZE[1]), flips & 0x10 != 0);
            self.note(ram, register(8), register(9), ram.u16(register(9) + 6), [dx, dy]);
        } else if at == LIST_SENT {
            self.send(ram);
        }
    }

    /// The place of the sprite written at `at` with `x`, from its object's record.
    fn note(&mut self, ram: &[u8], record: i32, at: i32, x: i32, [dx, dy]: [i32; 2]) {
        // Past the end of the list it is never sent to the chip.
        let Some(known) = self.known.get_mut(((at - LIST) >> 3) as usize) else { return };
        let camera = if ram.u16(MODE) == 0 { 16 } else { ram.s16(CAMERA_Y) };
        let (x_true, y_true) = (ram.u16(record + 0x10) + dx, ram.u16(record + 0x12) + dy + camera);
        *known = Some(True { x: signed(x_true), y: signed(y_true), wrote: [x, ram.u16(at)] });
    }

    /// The list goes to the chip: what it shows from now on.
    fn send(&mut self, ram: &[u8]) {
        self.sent = ram[LIST as usize..].first_chunk().map(|list| Box::new(*list));
        if std::mem::take(&mut self.top) {
            self.ground.send();
        }
        // Taken once: a guardian's arrival puts the enemies' sprites away in the same list (y 0) and sends it again.
        let known = std::mem::replace(&mut self.known, [None; SPRITES]);
        for (n, (known, (sprite, state))) in known.into_iter().zip(&mut self.list).enumerate() {
            let at = LIST + n as i32 * 8;
            let (x, y) = (ram.u16(at + 6), ram.u16(at));
            let own = Sprite { x: signed(x - 128), y: signed(y - 128), size: ram.u8(at + 2) & 0x0f, attr: ram.u16(at + 4), bank: false };
            // A list from another moment does not match.
            if let Some(known) = known.filter(|k| k.wrote == [x, y]) {
                *sprite = Sprite { x: known.x, y: known.y, ..own };
            } else if y == 0 || n == MASK && x == 0 {
                // Put away, or the mask. With x 1 as well it is an empty place in the list, and needs nothing.
                *sprite = Sprite { y: OUT_OF_SIGHT, ..own };
                *state = if y == 0 && x <= 1 { State::Empty } else { State::Elsewhere };
                continue;
            } else {
                *sprite = own;
            }
            // The chip keeps nine bits of y, and takes a sprite whose nine bits of x are 0 as a mask.
            let same = sprite.x == signed(x) - 128 && sprite.y == y - 128 && y <= 0x1ff && x & 0x1ff != 0;
            *state = if same { State::Chip } else { State::Elsewhere };
        }
    }

    /// Whether the chip shows the list kept here: not after a saved state was loaded, or when something else wrote the
    /// table. The first sprite's size and link are not compared: in the top view of stages 2 and 4 the game changes them
    /// part-way down the picture.
    pub fn shown(&self, vdp: &Vdp) -> bool {
        let table = (vdp.reg[5] as usize & 0x7e) << 9;
        let on_chip = vdp.vram.get(table..table + SPRITES * 8);
        let same = |sent: &[u8; SPRITES * 8], chip: &[u8]| sent[..2] == chip[..2] && sent[4..] == chip[4..];
        self.sent.as_ref().zip(on_chip).is_some_and(|(sent, chip)| same(sent, chip))
    }

    /// Another moment of play: nothing is known until the game builds its next list.
    pub fn clear(&mut self) {
        self.sent = None;
        self.known.fill(None);
        self.ground.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_piece_put_away_keeps_its_true_place() {
        let mut ram = vec![0; 0x10000];
        let mut set = |at: i32, words: &[u16]| {
            for (n, word) in words.iter().enumerate() {
                ram[at as usize + n * 2..][..2].copy_from_slice(&word.to_be_bytes());
            }
        };
        // An enemy's second piece, past the console's right edge, which the game put at x 1.
        set(0x8a00 + 0x10, &[330, 50]);
        set(LIST + 40 * 8, &[194, 0x0f00, 0x2345, 1]);
        let mut sprites = FieldSprites::default();
        sprites.note(&ram, 0x8a00, LIST + 40 * 8, 1, [32, 0]);
        sprites.send(&ram);
        let (sprite, state) = &sprites.list[40];
        assert_eq!((sprite.x, sprite.y, sprite.size, sprite.attr), (362, 66, 15, 0x2345));
        assert!(*state == State::Elsewhere && sprites.list[41].1 == State::Empty);
        assert_eq!([piece_offset(1, 0, 48, false), piece_offset(1, 0, 48, true), piece_offset(0, 1, 48, true)], [32, 0, 16]);
    }
}
