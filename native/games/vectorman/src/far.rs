// SPDX-License-Identifier: GPL-3.0-only
//! What stands beside the console's picture. The game keeps an object going a good way outside, but every routine that
//! draws one leaves out the pieces past an edge, each with limits of its own. So the whole drawing pass ($846A) is run
//! again on copies, from the same work RAM, with the camera one picture further right and then left. What comes back is
//! drawn round the console's picture.

use shared::twin::Twin;
use shared::Bytes;
use widescreen::Sprite;

/// The drawing pass.
pub const DRAW: u32 = 0x846a;
/// Its end: the list is closed and put in the queue for the next blank.
pub const CLOSE: u32 = 0x7682;
/// Set when the queue may be sent ($899A).
const QUEUED: i32 = 0xe80a;
const LIST: i32 = 0xa83c;
const LIST_COUNT: i32 = 0xaabc;
/// The low word of the pointer to the layer the player is on, and the camera word in that layer the drawing uses.
const PLAYER_LAYER: i32 = 0xbe5e;
const CAMERA_X: i32 = 0x2a;
const SHIFT: i32 = 352;
/// The objects to draw: a list of nodes, each twelve bytes into its object, whose drawing routine is at +$12.
const DRAWN: i32 = 0xc4fe;
/// A body of balls is drawn by the first; one that has left the picture is given the second, which only keeps it moving.
const BODY: u16 = 0x82c0;
const BODY_UNSEEN: i32 = 0x82b8;
/// The objects the game keeps going: a list of nodes, each two bytes into its object, whose routine is at +8.
const OBJECTS: i32 = 0xc4f2;
/// The routine of a list of things to start: count less one at +$E, the list at +$10, a byte for each thing at +$1C, set
/// once it is started.
const STARTER: u32 = 0x6bd3a;
/// The routines of those that stand still until the player comes.
const RESTING: [u32; 7] = [0x45898, 0x569b2, 0x55634, 0x723f2, 0x43612, 0x6e8c0, 0x6ed4c];
/// Pictures wait here to be sent to video memory: 16 bytes each, as the chip's own register words.
const QUEUE: i32 = 0xe49e;
const QUEUE_END: i32 = 0xe7fe;
const QUEUE_COUNT: i32 = 0xe806;
/// The bank holds this many tiles.
const TILES: usize = 2048;
const MOST: usize = 160;
const STEPS: usize = 60000;

fn put(ram: &mut [u8; 0x10000], at: i32, value: u16) {
    ram[at as usize..][..2].copy_from_slice(&value.to_be_bytes());
}

#[derive(Default)]
struct Pieces {
    sprites: Vec<Sprite>,
    /// Tiles of pieces whose object the game has not started, so that they are not in video memory.
    tiles: Vec<u8>,
}

#[derive(Default)]
pub struct Far {
    twin: Option<Twin>,
    /// Pixels beside the console's picture.
    pub left: i32,
    pub right: i32,
    /// What the pass of this frame found, each with the attribute word as the game would write it.
    caught: Vec<(Sprite, i32)>,
    tiles: Vec<u8>,
    finished: bool,
    /// The pieces for the picture about to be drawn.
    shown: Pieces,
}

impl Far {
    /// Whether the cartridge holds the code this was read from.
    pub fn power_on(&mut self, rom: &[u8]) -> bool {
        let holds = |at: u32, word: i32| rom.u16(at as i32) == word;
        let known = holds(DRAW, 0x41f9) && holds(DRAW + 4, 0xc4fe) && holds(CLOSE, 0x2078) && holds(CLOSE + 2, 0xa838);
        *self = Far { twin: known.then(|| Twin::new(rom.to_vec())), ..Far::default() };
        known
    }

    /// The lists belong to another moment.
    pub fn forget(&mut self) {
        self.caught.clear();
        self.finished = false;
        self.shown.sprites.clear();
    }

    /// Before each frame: a finished list goes to the chip in the blank the frame begins with. True when the pieces
    /// have changed.
    pub fn step(&mut self, ram: &[u8]) -> bool {
        if !self.finished || ram.u8(QUEUED) == 0 {
            return false;
        }
        self.finished = false;
        self.shown.sprites.clear();
        self.shown.sprites.extend(self.caught.iter().map(|&(s, _)| s));
        self.shown.tiles.clone_from(&self.tiles);
        true
    }

    pub fn sprites(&self) -> &[Sprite] {
        &self.shown.sprites
    }

    pub fn tiles(&self) -> &[u8] {
        &self.shown.tiles
    }

    /// The game has come to `DRAW`: `stack` is its stack pointer.
    pub fn ask(&mut self, rom: &[u8], ram: &[u8; 0x10000], stack: u32) {
        self.caught.clear();
        self.tiles.clear();
        self.finished = false;
        if self.right > 0 {
            self.pass(rom, ram, stack, SHIFT);
        }
        if self.left > 0 {
            self.pass(rom, ram, stack, -SHIFT);
        }
    }

    /// The drawing pass with the camera moved: its pieces, counted from the console's picture.
    fn pass(&mut self, rom: &[u8], live: &[u8; 0x10000], stack: u32, shift: i32) {
        let Some(twin) = &mut self.twin else { return };
        let ram = twin.ram_mut();
        ram.copy_from_slice(live);
        let camera = ram.u16(PLAYER_LAYER) + CAMERA_X;
        let x = ram.u16(camera) + shift;
        put(ram, camera, x as u16);
        // An empty queue, so that whatever is sent from here on is this pass's own.
        put(ram, QUEUE_COUNT, 0);
        ram[QUEUE_END as usize..][..4].copy_from_slice(&(0x00ff_0000 | QUEUE as u32).to_be_bytes());
        // Below the game's own stack.
        let stack = stack.wrapping_sub(0x104) & !1 | 0xffff_0000;
        start(twin, rom, live, stack, shift, if shift > 0 { self.right } else { self.left });
        let ram = twin.ram_mut();
        let mut node = ram.u16(DRAWN + 4);
        for _ in 0..200 {
            if node <= 0x100 || ram.u16(node + 2) == 0 {
                break;
            }
            if ram.u16(node + 6) == 6 && ram.u16(node + 8) == BODY_UNSEEN {
                put(ram, node + 8, BODY);
            }
            node = ram.u16(node + 2);
        }
        if !call(twin, DRAW, twin.cpu.r, stack) {
            return;
        }
        let ram = twin.ram();
        let (sent, fresh) = receive(rom, ram);
        for at in (LIST..).step_by(8).take(ram.u8(LIST_COUNT).min(80) as usize) {
            if self.caught.len() >= MOST {
                return;
            }
            let size = ram.u8(at + 2) & 15;
            let attr = ram.u16(at + 4);
            let x = ram.s16(at + 6) - 128 + shift;
            let mut sprite = Sprite { x, y: ram.u16(at) - 128, size, attr, bank: false };
            let tile = attr as usize & 2047;
            if fresh[tile] && (if shift > 0 { x >= 320 } else { x <= -32 }) {
                let used = self.tiles.len() / 32;
                let count = ((sprite.width() / 8) * (sprite.height() / 8)) as usize;
                if used + count > TILES || (tile + count) * 32 > sent.len() {
                    return;
                }
                self.tiles.extend_from_slice(&sent[tile * 32..(tile + count) * 32]);
                sprite.attr = attr & 0xf800 | used as i32;
                sprite.bank = true;
            }
            self.caught.push((sprite, attr));
        }
    }

    /// The game's own list is finished: keeps what is not in it, nor fixed to the picture (the status bar, the seam's
    /// cover).
    pub fn sift(&mut self, ram: &[u8]) {
        let key = |x: i32, y: i32, size: i32, attr: i32| (x, y, size & 15, attr);
        let own: Vec<_> = (LIST..)
            .step_by(8)
            .take(ram.u8(LIST_COUNT).min(80) as usize)
            .map(|at| key(ram.s16(at + 6) - 128, ram.u16(at) - 128, ram.u8(at + 2), ram.u16(at + 4)))
            .collect();
        let (from, to) = (-self.left - 32, 320 + self.right);
        self.caught.retain(|&(s, attr)| {
            let inside = s.x > -32 && s.x < 320;
            let shift = if s.x < 0 { -SHIFT } else { SHIFT };
            !(inside || s.x < from || s.x >= to)
                && !own.contains(&key(s.x, s.y, s.size, attr))
                && !own.contains(&key(s.x - shift, s.y, s.size, attr))
        });
        self.finished = true;
    }
}

/// Runs a routine of the game on the copies until it returns.
fn call(twin: &mut Twin, pc: u32, mut r: [u32; 16], stack: u32) -> bool {
    // A return address of 0.
    twin.ram_mut()[(stack & 0xffff) as usize..][..4].fill(0);
    r[15] = stack;
    twin.start(pc, r);
    twin.run(0, STEPS, |_, _| {})
}

/// Starts what the day's lists have still to start in the `width` pixels on this side, as the game's own loop does
/// ($6BE68).
fn start(twin: &mut Twin, rom: &[u8], live: &[u8; 0x10000], stack: u32, shift: i32, width: i32) {
    let camera = live.u16(PLAYER_LAYER) + CAMERA_X;
    let from = live.u16(camera) + if shift > 0 { 320 } else { -width };
    let to = from + width;
    let top = live.u16(camera + 4);
    let mut node = live.u16(OBJECTS + 4);
    for _ in 0..200 {
        if node <= 0x100 || live.u16(node + 2) == 0 {
            return;
        }
        let object = node - 2;
        node = live.u16(node + 2);
        if live.u32(object + 8) != STARTER {
            continue;
        }
        let list = live.address(object + 0x10) & 0xff_ffff;
        let count = live.u16(object + 0xe) + 1;
        if count > 256 || list + count * 16 > rom.len() as i32 {
            continue;
        }
        for i in 0..count {
            let at = list + i * 16;
            if live.u8(object + 0x1c + i) != 0 || rom.u16(at) >= to || rom.u16(at + 4) <= from {
                continue;
            }
            if rom.u16(at + 2) > top + 256 || rom.u16(at + 6) < top - 32 {
                continue;
            }
            let kind = rom.u32(at + 8);
            if !RESTING.contains(&kind) {
                continue;
            }
            let mut r = twin.cpu.r;
            r[0] = at as u32;
            r[1] = ((i * 16) << 16 | object) as u32;
            r[8] = rom.u32(at + 12);
            r[12] = 0xffff_0000 | object as u32;
            if !call(twin, kind, r, stack) {
                return;
            }
        }
    }
}

/// The tiles the pass has queued for video memory, and which of them it has.
fn receive(rom: &[u8], ram: &[u8; 0x10000]) -> (Vec<u8>, Vec<bool>) {
    let mut sent = vec![0; 0x10000];
    let mut fresh = vec![false; TILES];
    let many = ram.u16(QUEUE_COUNT).min((QUEUE_END - QUEUE) / 16);
    for at in (QUEUE..).step_by(16).take(many as usize) {
        // Each register word holds its byte in the low half: the length, then the source, in words.
        let byte = |i: i32| ram.u8(at + i);
        let length = ((byte(3) | byte(5) << 8) * 2) as usize;
        let source = ((byte(11) << 16 | byte(9) << 8 | byte(7)) * 2) as usize;
        let target = (ram.u16(at + 12) & 0x3fff | (byte(15) & 3) << 14) as usize;
        let (bytes, first): (&[u8], usize) = if source >= 0xff0000 { (ram, source & 0xffff) } else { (rom, source) };
        let (Some(from), Some(to)) = (bytes.get(first..first + length), sent.get_mut(target..target + length)) else { continue };
        to.copy_from_slice(from);
        fresh[target >> 5..(target + length + 31) >> 5].fill(true);
    }
    (sent, fresh)
}
