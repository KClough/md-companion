// SPDX-License-Identifier: GPL-3.0-only
//! Who stands beside the console's picture. The game keeps everybody's place (townspeople from a list in the cartridge,
//! passers-by, foes and the party in work RAM), but the routines that put them in the list of things to draw leave out
//! whoever is outside the console's picture. The same routines are asked again on a second processor, from the same work
//! RAM, with a copy of the cartridge that leaves nobody out. The game itself is not touched.

use mdengine::game::Watches;
use mdengine::genesis::{Genesis, Settings};
use mdengine::m68k::M68k;
use mdengine::renderer::Renderer;
use shared::Bytes;
use widescreen::{Bank, Sprite};

const TOWN: u32 = 0xe282;
const FOES: u32 = 0x4556;
const PARTY: u32 = 0x65aa;
const FIRES: u32 = 0xf8bc;
/// 0 in a menu or a shop, where the party and the townspeople are not drawn.
const WALKING: i32 = 0x8f45;
/// The routines that leave people out, the code each begins with, and the branches it takes for somebody outside the
/// picture.
const ROUTINES: [(u32, u32, &[usize]); 4] = [
    // The castle's townspeople ($E2FC, 28 bytes each) and the four who walk about ($8EFC, 16 bytes each).
    (TOWN, 0x4a388f3d, &[0xe2c8, 0xe2cc, 0xe2d2, 0xe2d6, 0xe97e, 0xe984, 0xe98c, 0xe992]),
    // The foes ($8F76 and $9384).
    (FOES, 0x4a78a324, &[0x45b4, 0x45ba, 0x45c6, 0x45cc]),
    // The four of the party.
    (
        PARTY,
        0x4a389153,
        &[
            0x65c0, 0x65c6, 0x65ce, 0x65d4, 0x660a, 0x6610, 0x6618, 0x661e, 0x6654, 0x665a, 0x6662, 0x6668, 0x669e, 0x66a4, 0x66ac,
            0x66b2,
        ],
    ),
    (FIRES, 0x48e73e30, &[0xf8ee, 0xf8f2, 0xf8f8, 0xf8fc]),
];
/// Puts one thing in the list: d0 its place, d1 its order and attribute, a0 its pieces, a1 the camera if it has its own.
const ADD: u32 = 0xac16;
/// Asks for a transfer to video memory: d0 the kind (2 for tiles), d1 where and how many words, a0 from where.
const SEND: u32 = 0xab9e;
/// Given with a thing fixed to the picture (a hand, a cursor), whose place is not in the world.
const FIXED: u32 = 0x659e;
/// Empty the list of things to draw.
const EMPTIES: [u32; 2] = [0x6308, 0x6324];
/// The list becomes the chip's sprites; a0 is the camera.
const BUILD: u32 = 0xb126;
const CAMERA: i32 = 0x8648;
const COUNT: i32 = 0x8826;
const ORDER: i32 = 0x882a;
/// A passer-by who meets the party speaks, and waits for a button: not in the copy.
const GREET: u32 = 0xeac8;
/// Which of five idlers are about, a bit each from the lowest: chosen from the camera's place when the first of them
/// comes near, 0 until then. Nobody can know it sooner, so until then the copy is told that none of them is.
const IDLERS: i32 = 0x8ee0;
const NOP: u16 = 0x4e71;
const RTS: u16 = 0x4e75;
const TILES: usize = 2048;
/// The most sprites kept, and the most the game's own list has.
const MOST: usize = 256;
const OWN: usize = 79;
/// Instructions after which a routine that does not come back is given up.
const STEPS: u32 = 40_000;

struct Thing {
    x: i32,
    y: i32,
    /// The game draws from the least up: the lower somebody stands, the further in front.
    order: i32,
    attr: i32,
    pieces: u32,
    /// Its pieces, copied from where `pieces` points.
    data: Vec<u8>,
}

/// Tiles the game sends only for somebody in its picture.
struct Sent {
    to: usize,
    bytes: Vec<u8>,
}

/// One finished list.
#[derive(Default)]
struct Shot {
    /// The game's own sprites as the chip should have them (y, size, attribute, x), and whether each is of somebody in
    /// the world, not of a hand or a cursor fixed to the picture.
    own: Vec<([i32; 4], bool)>,
    /// Everybody, those the game drew too, so that who stands before whom is right.
    all: Vec<Sprite>,
    sent: Vec<Sent>,
}

/// The part of the console's memory `address` lies in, and where in it.
fn memory<'a>(rom: &'a [u8], ram: &'a [u8], address: u32) -> (&'a [u8], i32) {
    let address = address & 0xff_ffff;
    if address >= 0xff_0000 { (ram, address as i32 & 0xffff) } else { (rom, address as i32) }
}

/// A list of pieces: their count less one, the whole's width and height, and four words for each.
fn pieces_at(rom: &[u8], ram: &[u8], address: u32) -> Vec<u8> {
    let (from, at) = memory(rom, ram, address);
    let count = (from.s16(at) + 1).clamp(0, 79);
    let end = from.len().min((at + 6 + 8 * count) as usize);
    from[(at as usize).min(end)..end].to_vec()
}

/// The pieces of one thing (y, size, attribute, x), as the game's own builder ($B05E) makes them.
fn put(thing: &Thing, [camera_x, camera_y]: [i32; 2], mut piece: impl FnMut([i32; 4])) {
    let from = &thing.data[..];
    let (width, height) = (from.u16(2), from.u16(4));
    let added = thing.attr & 0xf800;
    for at in (6..from.len() as i32 - 7).step_by(8) {
        let (size, word) = (from.u8(at + 2), from.u16(at + 4));
        let (mut dy, mut dx) = (from.u16(at), from.u16(at + 6));
        if added & 0x1000 != 0 {
            dy = height - dy - ((size & 3) + 1) * 8;
        }
        if added & 0x800 != 0 {
            dx = width - dx - ((size >> 2 & 3) + 1) * 8;
        }
        let mut attr = word & 0x9fff ^ added;
        if word & 0x6000 != 0 {
            attr = attr & 0x9fff | word & 0x6000;
        }
        let x = thing.x - camera_x + 128 + dx & 0xffff;
        piece([thing.y - camera_y + 128 + dy & 0xffff, size, attr, if x == 0 { 1 } else { x }]);
    }
}

#[derive(Default)]
pub struct People {
    shown: Shot,
    sent: Shot,
    next: Shot,
    /// What each routine named, in the order they were first asked for this list.
    found: Vec<(u32, Vec<Thing>)>,
    uploads: Vec<Sent>,
    finished: bool,
    /// `sent` holds a list that has not been seen on the chip yet.
    arrived: bool,
    on_screen: bool,
    watching: bool,
    /// The lists belong to another moment.
    jumped: bool,
    /// The cartridge holds the code this was read from.
    known: bool,
    twin: Option<Box<Genesis<Renderer>>>,
}

impl People {
    pub fn power_on(&mut self, rom: &[u8], watches: &mut Watches) {
        let begins = |at: u32, code: u32| rom.u32(at as i32) == code;
        self.known = ROUTINES.iter().all(|&(at, code, _)| begins(at, code))
            && begins(ADD, 0x48e73030)
            && begins(SEND, 0x48e73c00)
            && begins(GREET, 0x2f084a38);
        self.jumped = true;
        if self.known {
            ROUTINES.iter().map(|r| r.0).chain(EMPTIES).chain([BUILD]).for_each(|at| watches.code(at));
        }
    }

    /// The processor has come to a watched address.
    pub fn reached(&mut self, cpu: &M68k, rom: &[u8], ram: &[u8]) {
        if EMPTIES.contains(&cpu.pc) {
            self.found.clear();
            self.uploads.clear();
        } else if !self.watching {
        } else if cpu.pc == BUILD {
            if cpu.r[8] & 0xffff == CAMERA as u32 {
                self.build(rom, ram);
            }
        } else if ROUTINES.iter().any(|r| r.0 == cpu.pc) {
            self.ask(cpu.pc, cpu.r, rom, ram);
        }
    }

    /// A saved state was loaded, or play was rewound.
    pub fn jump(&mut self) {
        self.jumped = true;
    }

    /// Before each frame: a list finished by now goes to the chip in the blank the frame begins with.
    pub fn step(&mut self, watching: bool, rom: &[u8], ram: &[u8]) {
        let began = watching && self.known && !self.watching;
        self.watching = watching && self.known;
        // The lists are made again from the memory as it is.
        if self.watching && (began || self.jumped) {
            self.jumped = false;
            self.found.clear();
            self.uploads.clear();
            self.shown.own.clear();
            let mut r = [0; 16];
            r[15] = rom.u32(0);
            if ram.u8(WALKING) != 0 {
                self.ask(TOWN, r, rom, ram);
                self.ask(PARTY, r, rom, ram);
            }
            self.ask(FOES, r, rom, ram);
            self.build(rom, ram);
        }
        if std::mem::take(&mut self.finished) {
            std::mem::swap(&mut self.sent, &mut self.next);
            self.arrived = true;
        }
    }

    /// As the first line is drawn: finds the list whose sprites the chip has now in its table at `table`, and puts
    /// everybody in `extras`, with the tiles that are not in video memory in `bank`. False when there is none.
    pub fn settle(&mut self, vram: &[u8], table: i32, extras: &mut Vec<Sprite>, bank: &mut Bank) -> bool {
        let matches = |shot: &Shot| {
            let last = shot.own.len().wrapping_sub(1);
            !shot.own.is_empty()
                && shot.own.iter().enumerate().all(|(i, &([y, size, attr, x], _))| {
                    let at = table + 8 * i as i32;
                    [vram.u16(at), vram.u8(at + 2), vram.u16(at + 4), vram.u16(at + 6)] == [y, size, attr, x]
                        && (vram.u8(at + 3) == 0) == (i == last)
                })
        };
        self.on_screen = false;
        extras.clear();
        if !self.watching {
            return false;
        }
        if self.arrived && matches(&self.sent) {
            std::mem::swap(&mut self.shown, &mut self.sent);
            self.arrived = false;
            self.on_screen = true;
            for Sent { to, bytes } in &self.shown.sent {
                if bank.tiles()[*to..][..bytes.len()] != bytes[..] {
                    bank.tiles_mut()[*to..][..bytes.len()].copy_from_slice(bytes);
                }
            }
        } else {
            self.on_screen = matches(&self.shown);
        }
        if self.on_screen {
            extras.extend_from_slice(&self.shown.all);
        }
        self.on_screen
    }

    /// Whether sprite `i` of the chip's list is somebody the extras hold too.
    pub fn covers(&self, i: usize) -> bool {
        self.on_screen && self.shown.own.get(i).is_some_and(|own| own.1)
    }

    /// Runs one of the routines on the second processor and keeps everybody it names.
    fn ask(&mut self, at: u32, r: [u32; 16], rom: &[u8], ram: &[u8]) {
        let Genesis { cpu, board, .. } = &mut **self.twin.get_or_insert_with(|| twin(rom));
        board.mem.ram.copy_from_slice(ram);
        if ram.u32(IDLERS) == 0 {
            board.mem.ram[IDLERS as usize] = 0x80;
        }
        *cpu = M68k::new();
        cpu.r = r;
        // A return address of 0 on the stack, below the game's own.
        let sp = (r[15] & 0xffff).wrapping_sub(0x104) & 0xfffe;
        board.mem.ram[sp as usize..].iter_mut().take(4).for_each(|b| *b = 0);
        cpu.r[15] = 0xffff_0000 | sp;
        cpu.set_sr(0x2700);
        cpu.pc = at;
        let mut caught = Vec::new();
        for _ in 0..STEPS {
            if cpu.pc == 0 || cpu.halted {
                break;
            }
            let word = |r: u32| r as i16 as i32;
            if cpu.pc == ADD {
                let [d0, d1, a0] = [cpu.r[0], cpu.r[1], cpu.r[8] & 0xff_ffff];
                let data = pieces_at(rom, &board.mem.ram[..], a0);
                let attr = (d1 & 0xffff) as i32;
                caught.push(Thing { x: word(d0 >> 16), y: word(d0), order: word(d1 >> 16), attr, pieces: a0, data });
            } else if cpu.pc == SEND && cpu.r[0] & 0xffff == 2 {
                let (from, first) = memory(rom, &board.mem.ram[..], cpu.r[8]);
                let bytes = from.iter().skip(first as usize).take((cpu.r[1] & 0xffff) as usize * 2).copied().collect();
                self.uploads.push(Sent { to: (cpu.r[1] >> 16) as usize, bytes });
            }
            cpu.step(board);
        }
        if cpu.pc == 0 {
            match self.found.iter_mut().find(|f| f.0 == at) {
                Some(found) => found.1 = caught,
                None => self.found.push((at, caught)),
            }
        }
    }

    /// The game's list is finished: the same list with those it left out, each at the place it would have had.
    fn build(&mut self, rom: &[u8], ram: &[u8]) {
        let shot = &mut self.next;
        shot.own.clear();
        shot.all.clear();
        shot.sent = std::mem::take(&mut self.uploads);
        shot.sent.retain(|s| s.to + s.bytes.len() <= TILES * 32);
        let mut fresh = [false; TILES];
        for s in &shot.sent {
            fresh[s.to >> 5..(s.to + s.bytes.len()).div_ceil(32)].fill(true);
        }
        let camera = [ram.u16(CAMERA), ram.u16(CAMERA + 2)];
        let mut everybody = Vec::new();
        for i in 0..ram.u16(COUNT).min(40) {
            let at = ram.u16(ORDER + i * 2);
            let own = ram.u32(at + 12);
            if own != 0 && own != FIXED {
                return;
            }
            let pieces = ram.u32(at + 8) & 0xff_ffff;
            let data = pieces_at(rom, ram, pieces);
            let thing = Thing { x: ram.s16(at), y: ram.s16(at + 2), order: ram.s16(at + 6), attr: ram.u16(at + 4), pieces, data };
            let world = own != FIXED;
            put(&thing, if world { camera } else { [128, 128] }, |piece| {
                if shot.own.len() < OWN {
                    shot.own.push((piece, world));
                }
            });
            if world {
                everybody.push(thing);
            }
        }
        // Everybody has pieces of their own, so where those are says who it is.
        let drawn: Vec<u32> = everybody.iter().map(|t| t.pieces).collect();
        // The game puts a newcomer after those of the same order, and so does this sort.
        let mut all: Vec<&Thing> = everybody.iter().collect();
        all.extend(self.found.iter().flat_map(|f| &f.1).filter(|t| !drawn.contains(&t.pieces)));
        all.sort_by_key(|t| t.order);
        for thing in all {
            put(thing, camera, |[y, size, attr, x]| {
                if shot.all.len() < MOST {
                    let bank = fresh[attr as usize & (TILES - 1)];
                    shot.all.push(Sprite { x: x as i16 as i32 - 128, y: y as i16 as i32 - 128, size, attr, bank });
                }
            });
        }
        self.finished = true;
    }
}

/// The console the routines are asked on, with a copy of the cartridge in which they leave nobody out.
fn twin(rom: &[u8]) -> Box<Genesis<Renderer>> {
    let mut rom = rom.to_vec();
    let put = |rom: &mut [u8], at: usize, word: u16| rom[at..at + 2].copy_from_slice(&word.to_be_bytes());
    for &at in ROUTINES.iter().flat_map(|r| r.2) {
        // A short branch carries its distance in the word; a long one in the next.
        if rom[at + 1] == 0 {
            put(&mut rom, at + 2, NOP);
        }
        put(&mut rom, at, NOP);
    }
    for at in [ADD, SEND, GREET] {
        put(&mut rom, at as usize, RTS);
    }
    Box::new(Genesis::new(rom, Settings::default(), Renderer::new()))
}
