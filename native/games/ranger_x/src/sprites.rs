// SPDX-License-Identifier: GPL-3.0-only
//! What stands past the edges of the console's picture. The game keeps nearly every object of a stage moving far outside
//! it (512 pixels from the picture's middle for most) and hands each piece of each one to one of two short routines, which
//! throw away what lies more than 32 pixels outside. The pieces are caught there, with the game's own place, pose and
//! colours, and belong to the picture the game sends the rest of the list for. A few kinds of thing stand still nearer than
//! that, and the game draws nothing of them while they are more than 200 or 256 pixels from the picture's middle. They are
//! drawn here where they stand: three kinds from their own records, the others by their own routine, run on copies.

use crate::memory::*;
use mdengine::game::Watches;
use mdengine::m68k::M68k;
use mdengine::state::{Keep, Stream};
use mdengine::vdp::Vdp;
use shared::twin::Twin;
use shared::Bytes;
use widescreen::Sprite;

const MOST: usize = 320;
/// The great beam breaks out after so many turns of its count; its tiles are the last ones of video memory.
const FIRES: i32 = 0x40;
const BEAM_TILES: i32 = 0x7d0;
/// Pieces in the game's list so far.
const COUNT: i32 = 0xc8aa;
/// That list, as the chip will have it.
const LIST: i32 = 0xc8ac;
/// The chip counts from 128 pixels outside the picture.
const BIAS: i32 = 128;
/// The least and most the routines take, up and down.
const TOP: i32 = 0x60;
const BOTTOM: i32 = 0x160;
/// Pieces of a wreck may fly off much farther than any picture reaches.
const FARTHEST: i32 = 1200;

/// The picture's middle, and its corner as the chip counts, as this turn of the things takes them.
const MIDDLE_X: i32 = 0xc822;
const MIDDLE_Y: i32 = 0xc824;
const CORNER_X: i32 = 0xc120;
const CORNER_Y: i32 = 0xc122;
/// The turns played, and the first tile of each kind's drawings (all ones: none).
const TURNS: i32 = 0xc14e;
const DRAWINGS: i32 = 0xd4be;
const NO_TILES: i32 = 0xffff;
/// The kinds that stand still so near: a lamp that swings, a walker, a crawler on wheels.
const LAMP: i32 = 4;
const WALKER: i32 = 5;
const CRAWLER: i32 = 28;
/// Kinds that stand still from 256 pixels on: in sight on a very wide screen, and at the ends of a stage.
const FARTHER: [i32; 4] = [68, 98, 152, 202];
/// Three more are never passed over, but draw nothing from so far on: kinds 118 and 120, and 100 until its state is 3.
const NEAR: i32 = 0x100;
const STATE: i32 = 0x1e;
/// How far a thing is from the picture's middle, across and down, for its routine.
const AWAY: [i32; 2] = [0xd6f4, 0xd6f6];
/// No picture reaches farther from the middle than this.
const SEEN: i32 = 512;
/// The copies' picture stands so far to the left that every piece is left out, and so caught.
const ASIDE: i32 = 4096;
const STEPS: usize = 20000;

/// The routine for one piece, the end of the one for several, the start of a list, the sending, and the turn of the things.
const PIECE: [u16; 5] = [0x48e7, 0x1020, 0x0c40, 0x0060, 0x6d4c];
const SEVERAL: [u16; 2] = [0x5849, 0x60e2];
const START: [u16; 7] = [0x45f9, 0x00ff, 0xc8ac, 0x34fc, 0x0001, 0x34fc, 0x0000];
const SENT: [u16; 7] = [0x207c, 0x00ff, 0xc8ac, 0x7000, 0x3038, 0xc8aa, 0x5240];
const TURN: [u16; 7] = [0x4bf9, 0x00ff, 0x7e04, 0x383c, 0x00ff, 0x3015, 0x6700];
/// In the turn of the things: where it takes the address of the table of their routines, and where every routine ends.
const TABLE: i32 = 0x46;
const DONE: i32 = 0x50;
/// Where three routines take their drawings and three compare the distance, and the words there: a cartridge with other code
/// there keeps them out.
const KNOWN: [(i32, i32, [u16; 5]); 6] = [
    (LAMP, 0x44, [0x3639, 0x00ff, 0xd4c4, 0x0643, 0x901b]),
    (WALKER, 0x368, [0xd679, 0x00ff, 0xd4c8, 0x9e78, 0xc120]),
    (CRAWLER, 0x198, [0x3079, 0x00ff, 0xd4f6, 0xd0fc, 0x0020]),
    (100, 0x22, [0x0c78, 0x0100, 0xd6f4, 0x6c00, 0x03fc]),
    (118, 0x18, [0x0c79, 0x0100, 0x00ff, 0xd6f4, 0x6c00]),
    (120, 0x1e0, [0x0c79, 0x0100, 0x00ff, 0xd6f4, 0x6c00]),
];

/// Where this cartridge has the code that is watched.
pub struct Places {
    piece: u32,
    several: u32,
    start: u32,
    sent: u32,
    /// The turn of the things, the table of their routines, and the kinds that are as expected.
    turn: Option<u32>,
    table: i32,
    known: Vec<i32>,
}

pub fn places(rom: &[u8]) -> Option<Places> {
    let at = |code: &[u16]| find(rom, code, 0x7000, 0xc000).map(|at| at as u32);
    let turn = find(rom, &TURN, 0xc000, 0x14000).filter(|turn| rom.u16(turn + TABLE) == 0x41fa);
    let table = turn.map_or(0, |turn| turn + TABLE + 2 + rom.s16(turn + TABLE + 2));
    Some(Places {
        // The first routine leaves at one place with every piece it does not take.
        piece: at(&PIECE)? + 0x56,
        several: at(&SEVERAL)?,
        start: at(&START)?,
        sent: at(&SENT)?,
        turn: turn.map(|turn| turn as u32),
        table,
        known: if turn.is_some() { known(rom, table) } else { Vec::new() },
    })
}

fn known(rom: &[u8], table: i32) -> Vec<i32> {
    let known = |&(kind, at, words): &(i32, i32, [u16; 5])| {
        let routine = rom.u32(table + kind * 4) as usize;
        (routine < rom.len() - 0x1000).then(|| find(rom, &words, routine as i32 + at, routine as i32 + at + 2)).flatten().map(|_| kind)
    };
    KNOWN.iter().filter_map(known).collect()
}

/// The piece that one of the two routines is about to leave out, as the chip counts: x, y, depth, size and look.
fn left_out(at: &Places, cpu: &M68k, rom: &[u8], ram: &[u8]) -> Option<[i32; 5]> {
    let d = |n: usize| cpu.r[n] as i16 as i32;
    let [size, look] = if cpu.pc == at.piece {
        [(cpu.r[9] >> 8) as i32 & 0xff, d(8)]
    } else if cpu.pc == at.several {
        let list = (cpu.r[9] & 0xff_ffff) as i32;
        let read = |at: i32| if at >= 0xff_0000 { ram.u16(at & 0xffff) } else { rom.u16(at) };
        // A piece's tile, then its size.
        [(read(list + 2) >> 8) & 0xff, read(list) + d(8)]
    } else {
        return None;
    };
    Some([d(0), d(1), d(2) & 0xffff, size, look])
}

fn put(ram: &mut [u8; 0x10000], at: i32, word: i32) {
    ram[at as usize..][..2].copy_from_slice(&(word as u16).to_be_bytes());
}

/// A number for the first `count` pieces of a list: their places and looks.
fn mark(bytes: &[u8], at: i32, count: i32) -> i32 {
    (1..=count).flat_map(|i| [0, 4, 6].map(|word| bytes.u16(at + i * 8 + word))).fold(count, |sum, word| sum.wrapping_mul(31).wrapping_add(word))
}

/// The pieces caught for one list that was sent, and the mark of the game's own list they belong to.
#[derive(Clone, Copy)]
struct List {
    mark: i32,
    count: i32,
    /// x and y as the console's picture counts them, size, and the look.
    pieces: [[u16; 4]; MOST],
}

impl Default for List {
    fn default() -> List {
        List { mark: -1, count: 0, pieces: [[0; 4]; MOST] }
    }
}

#[derive(Default)]
pub struct Pieces {
    places: Option<Places>,
    /// Those of the list being made, with the game's own order: the least in front.
    making: Vec<(i32, [u16; 4])>,
    /// The last two sent, the newest first.
    sent: Box<[List; 2]>,
    copies: Option<Twin>,
}

impl Pieces {
    pub fn known(&self) -> bool {
        self.places.is_some()
    }

    pub fn power_on(&mut self, rom: &[u8], watches: &mut Watches) {
        *self = Pieces { places: places(rom), copies: Some(Twin::new(rom.to_vec())), ..Pieces::default() };
        let Some(at) = &self.places else { return };
        for at in [at.piece, at.several, at.start, at.sent].into_iter().chain(at.turn) {
            watches.code(at);
        }
    }

    pub fn reached(&mut self, cpu: &M68k, rom: &[u8], ram: &[u8]) {
        let Some(at) = &self.places else { return };
        if cpu.pc == at.start {
            self.making.clear();
        } else if let Some([x, y, depth, size, look]) = left_out(at, cpu, rom, ram) {
            self.add(x, y, depth, size, look);
        } else if at.turn == Some(cpu.pc) {
            self.standing(cpu, rom, ram);
        } else if cpu.pc == at.sent {
            self.send(ram);
        }
    }

    /// A piece at a place as the chip counts.
    fn add(&mut self, x: i32, y: i32, depth: i32, size: i32, look: i32) {
        if !(TOP..=BOTTOM).contains(&y) || x.abs() > FARTHEST || self.making.len() >= MOST {
            return;
        }
        self.making.push((depth, [(x - BIAS) as u16, (y - BIAS) as u16, size as u16, look as u16]));
    }

    fn send(&mut self, ram: &[u8]) {
        self.making.sort_by_key(|&(depth, _)| depth);
        self.sent[1] = self.sent[0];
        let list = &mut self.sent[0];
        list.mark = mark(ram, LIST, ram.u16(COUNT));
        list.count = self.making.len() as i32;
        for (to, (_, piece)) in list.pieces.iter_mut().zip(self.making.drain(..)) {
            *to = piece;
        }
    }

    /// The things the turn about to begin will pass over or not draw, by its own tests, each in the pose its routine would
    /// give it. Every one is so far from the middle that no piece of it touches the console's picture.
    fn standing(&mut self, cpu: &M68k, rom: &[u8], ram: &[u8]) {
        let mut copy = Some(ram);
        let [middle_x, middle_y] = [ram.u16(MIDDLE_X), ram.u16(MIDDLE_Y)];
        let signed = |v: i32| v as i16 as i32;
        for n in 0..THING_COUNT {
            let at = THINGS + n * THING_SIZE;
            let kind = ram.u16(at);
            let kept = self.places.as_ref().is_some_and(|places| FARTHER.contains(&kind) || places.known.contains(&kind));
            // One without health is on its way out.
            if !kept || ram.s16(at + 0x3e) <= 0 {
                continue;
            }
            let [x, y] = [ram.u16(at + 2), ram.u16(at + 6)];
            let away = signed(x - middle_x).abs();
            let drawn = match kind {
                100 if ram.u16(at + STATE) >= 3 => true,
                100 | 118 | 120 => away < NEAR,
                _ => away <= ram.u16(at + 0x38) && signed(y - middle_y).abs() <= ram.u16(at + 0x3a),
            };
            if drawn || away > SEEN {
                continue;
            }
            let across = signed(x - ram.u16(CORNER_X));
            let down = signed(y - ram.u16(CORNER_Y));
            let tiles = ram.u16(DRAWINGS + if kind == LAMP { LAMP - 1 } else { kind } * 2);
            if tiles == NO_TILES {
                continue;
            }
            match kind {
                LAMP => self.lamp(ram, at, tiles, across, down),
                WALKER => self.walker(ram, at, tiles, across, down),
                CRAWLER => self.crawler(ram, at, tiles, across, down),
                _ => self.itself(cpu, rom, copy.take(), kind, at),
            }
        }
    }

    /// A thing drawn by its own routine, on copies of the console's memory (made where `ram` is given), as if it were near.
    fn itself(&mut self, cpu: &M68k, rom: &[u8], ram: Option<&[u8]>, kind: i32, at: i32) {
        let (Some(places), Some(twin)) = (&self.places, &mut self.copies) else { return };
        let Some(turn) = places.turn else { return };
        let copy = twin.ram_mut();
        if let Some(ram) = ram {
            copy.copy_from_slice(ram);
            put(copy, CORNER_X, ram.u16(CORNER_X) - ASIDE);
        }
        AWAY.iter().for_each(|&away| put(copy, away, NEAR - 1));
        let mut r = cpu.r;
        r[13] = 0x00ff_0000 | at as u32;
        let mut caught = Vec::new();
        twin.start(rom.u32(places.table + kind * 4) as u32, r);
        let done = twin.run(turn + DONE as u32, STEPS, |cpu, ram| caught.extend(left_out(places, cpu, rom, ram)));
        for [x, y, depth, size, look] in caught.into_iter().filter(|_| done) {
            self.add(x - ASIDE, y, depth, size, look);
        }
    }

    /// The lamp swings with the turns played, or holds still for a while. Its drawings are those of the kind before it, its
    /// twin. Its light is the game's to cast, once it is awake.
    fn lamp(&mut self, ram: &[u8], at: i32, tiles: i32, x: i32, y: i32) {
        let swing = ((ram.u16(TURNS) >> 1) + ram.u16(at + 0x14)) & 0x7f;
        let angle = if ram.u16(at + 0x32) != 0 { ram.u16(at + 0x12) } else { swing.min(0x7f - swing) + 0x60 };
        // Nine poses from side to side; the first four are the last four turned round.
        let pose = (((0xa0 - angle) & 0xff) >> 3).min(8) - 4;
        self.add(x - 8, y, 0x0004, 0x0d, tiles + 0x902f);
        self.add(x, y + 2, 0x2100, 0x05, tiles + 0x901b + pose.abs() * 4 + if pose < 0 { 0x800 } else { 0 });
    }

    /// The walker: turning round, in the air, crouching, or at the step it stopped at. An upper and a lower half.
    fn walker(&mut self, ram: &[u8], at: i32, tiles: i32, x: i32, y: i32) {
        let pose = match () {
            _ if ram.u16(at + 0x34) != 0 => 5,
            _ if ram.u16(at + 0x0e) != 0 => 7,
            _ if ram.u16(at + 0x32) != 0 => 6,
            _ => (ram.u16(at + 0x14) & 0x1f) >> 3,
        };
        let look = (tiles + pose * 12) | if ram.u16(at + 0x12) != 0 { 0x800 } else { 0 };
        self.add(x, y - 16, 0x2100, 0x0e, look);
        self.add(x, y + 8, 0x2100, 0x0e, look + 0x60);
    }

    /// The crawler: its body, and three wheels, the outer two at the height of the ground under each.
    fn crawler(&mut self, ram: &[u8], at: i32, tiles: i32, x: i32, y: i32) {
        for (across, ground) in [(-16, 0x16), (16, 0x22)] {
            let lower = if ram.s16(at + ground) > 0 { (ram.u16(at + ground) - ram.u16(CORNER_Y)) as i16 as i32 } else { y };
            self.add(x + across, lower + 18, 0x2200, 0x05, tiles + 0x20);
        }
        let turned = if ram.u16(at + 0x12) != 0 { 0x800 } else { 0 };
        self.add(x - 8, y, 0x2300, 0x0f, (tiles | turned) + if ram.u16(at + 0x14) != 0 { 0x10 } else { 0 });
        self.add(x, y + 18, 0x2200, 0x05, tiles + 0x20);
    }

    /// Puts into `to` what the game left out of the list the chip shows now.
    pub fn show(&self, ram: &[u8], vdp: &Vdp, to: &mut Vec<Sprite>) {
        to.clear();
        let vram = &vdp.vram[..];
        let table = i32::from(vdp.reg[5] & 0x7e) << 9;
        let (mut last, mut next) = (0, 0);
        for _ in 0..80 {
            next = vram.u8(table + next * 8 + 3) & 0x7f;
            if next == 0 {
                break;
            }
            last = last.max(next);
        }
        let shown = mark(vram, table, last);
        if let Some(list) = self.sent.iter().find(|list| list.mark == shown) {
            to.extend(list.pieces[..list.count as usize].iter().map(|&[x, y, size, attr]| Sprite {
                x: i32::from(x as i16),
                y: i32::from(y as i16),
                size: i32::from(size),
                attr: i32::from(attr),
                bank: false,
            }));
        }
        self.beam(ram, vram, table, last, to);
    }

    /// The great beam is ten pieces side by side from edge to edge, row upon row: each row goes on to both sides.
    fn beam(&self, ram: &[u8], vram: &[u8], table: i32, last: i32, to: &mut Vec<Sprite>) {
        if ram.u16(WEAPON) != BEAM || ram.u16(USING) < FIRES {
            return;
        }
        for i in 1..=last {
            let at = table + i * 8;
            let x = (vram.u16(at + 6) & 511) - BIAS;
            let attr = vram.u16(at + 4);
            let size = vram.u8(at + 2);
            if size >> 2 != 3 || (attr & 0x7ff) < BEAM_TILES || (x != 0 && x != 288) {
                continue;
            }
            let step = if x == 0 { -32 } else { 32 };
            let y = (vram.u16(at) & 511) - BIAS;
            to.extend((1..=9).map(|n| Sprite { x: x + step * n, y, size, attr, bank: false }));
        }
    }

    /// The lists belong to the moment: with them a state that is loaded has its pieces at once.
    pub fn keep(&mut self, s: &mut Stream) {
        s.field("pieces", |s| {
            for list in self.sent.iter_mut() {
                list.mark.keep(s);
                list.count.keep(s);
                list.pieces.keep(s);
            }
        });
        if s.reading() {
            self.making.clear();
            self.sent.iter_mut().for_each(|list| list.count = list.count.clamp(0, MOST as i32));
        }
    }
}
