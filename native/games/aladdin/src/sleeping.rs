// SPDX-License-Identifier: GPL-3.0-only
//! The enemies and items of a level that the game has not made yet, each drawn as a still picture of the
//! first frame it will show, where it will appear.
//!
//! Read from the game's code (USA ROM):
//!   - the waiting list: one type byte per block number, at $FFAE87 + (layout word >> 1), so each
//!     block of the layout that holds a thing has a block number of its own. The spawner scans a
//!     column or row of the layout at the picture's edge (routines $1AE406 and $1AE47E), and for a
//!     non-zero byte calls the kind's maker from the long table at ROM $4154 (four bytes a kind),
//!     clears the byte, and writes the block number to the new object's +$32 and the kind to +$34;
//!   - where: the object's x is the block's left edge minus 16, its y the block's top plus 240 (the
//!     slots' coordinates); a maker may move it a few pixels (`addi.w`/`subi.w` to +2 and +4);
//!   - the maker loads a template with `lea (template).l,a6` ($1AE30A copies it): +2 the object's
//!     +6 to +9 (+5: mirrored), +$A the colour bits (+$1E), +$C its animation (+$20) unless the maker
//!     sets +$20 itself (`move.l #script,$20(a5)`);
//!   - the animation (routine $1AC7C2): its first word is a ROM address holding the frame's
//!     address; an $F7 byte right after it turns the thing to face Aladdin (mirrored when his x, at
//!     $FF7E02, is less than its own; routine $1AD138);
//!   - a frame (routine $1ABA0A draws it): word +0 the pieces less one; 12 bytes a piece from +6:
//!     a word pointing at the piece's shape (+6 the sprite size bits, +8 width, +9 height), the x
//!     and y bytes (128 added; mirrored as 256 minus x minus width), the piece's DMA source as
//!     written to registers 21-23 (+5, +7, +9) and the piece's tile count (+$A). The tiles are
//!     sent from the ROM as they are (unpacked).

use shared::Bytes;
use widescreen::{Bank, Sprite};

/// Work-RAM offsets.
pub const WAITING: i32 = 0xae87;
pub const SLOTS: i32 = 0x7e40;
pub const SLOT_SIZE: i32 = 0x42;
pub const SLOT_COUNT: i32 = 32;
pub const ALADDIN_X: i32 = 0x7e02;
/// The kinds' makers in the ROM, four bytes a kind.
pub const MAKERS: i32 = 0x4154;
/// The animation command that turns a thing to face Aladdin. Bytes from here up are commands, not frames.
pub const FACE_ALADDIN: i32 = 0xf7;
/// Sprites the margins show at most.
const MOST: usize = 512;

/// What the game shows of a kind the moment it wakes: the frame's address, the maker's offset, and how it faces.
#[derive(Clone, Copy)]
pub struct KindArt {
    pub frame: i32,
    pub dx: i32,
    pub dy: i32,
    /// The colour and priority bits of its pieces.
    attr: i32,
    mirrored: bool,
    faces_aladdin: bool,
}

impl KindArt {
    /// Its palette line, 0 to 3.
    pub fn line(&self) -> usize {
        (self.attr >> 13 & 3) as usize
    }
}

/// The first frame of a kind, read from its maker and template, or None where the maker is not one of the plain shapes
/// read here.
pub fn kind_art(rom: &[u8], kind: i32) -> Option<KindArt> {
    let inside = |at: i32, bytes: i32| (0x200..=rom.len() as i32 - bytes).contains(&at);
    let maker = rom.address(MAKERS + kind * 4);
    if !inside(maker, 0x40) {
        return None;
    }
    let (mut template, mut script) = (None, None);
    let (mut dx, mut dy) = (0, 0);
    // Reads only straight-line makers, up to their first rts; a kind made elsewhere is not drawn.
    for p in (maker..maker + 0x40).step_by(2) {
        let (op, to) = (rom.u16(p), rom.u16(p + 4));
        match op {
            0x4e75 => break,
            0x4df9 => template = template.or(Some(rom.address(p + 2))),
            0x2b7c if rom.u16(p + 6) == 0x20 => script = script.or(Some(rom.address(p + 2))),
            0x066d | 0x046d => {
                let v = if op == 0x066d { rom.u16(p + 2) } else { -rom.u16(p + 2) };
                match to {
                    2 => dx += v,
                    4 => dy += v,
                    _ => {}
                }
            }
            _ => {}
        }
    }
    let template = template.filter(|&t| inside(t, 0x13))?;
    // +2 is the object's +6: bit 3 there draws it on the screen's own coordinates (not a thing in the level).
    // +$11 is the object's +$35 (upside down); none of the things read so far is.
    if rom.u8(template + 2) & 8 != 0 || rom.u8(template + 0x11) != 0 {
        return None;
    }
    let script = script.unwrap_or(rom.address(template + 0x0c));
    if !inside(script, 3) || !inside(rom.u16(script), 4) {
        return None;
    }
    let frame = rom.address(rom.u16(script));
    inside(frame, 6).then(|| KindArt {
        frame,
        dx,
        dy,
        attr: rom.u16(template + 0x0a) & 0xe000,
        mirrored: rom.u8(template + 5) != 0,
        faces_aladdin: rom.u8(script + 2) == FACE_ALADDIN,
    })
}

/// Where a frame's pieces stand in the cartridge; none if the frame does not read.
pub fn pieces(rom: &[u8], frame: i32) -> impl DoubleEndedIterator<Item = i32> {
    let count = rom.u16(frame) + 1;
    let reads = count <= 64 && frame + 6 + count * 12 <= rom.len() as i32;
    (0..if reads { count } else { 0 }).map(move |n| frame + 6 + n * 12)
}

/// A frame's tiles as the game sends them to video memory, piece after piece.
pub fn frame_tiles(rom: &[u8], frame: i32) -> Option<Vec<u8>> {
    if pieces(rom, frame).map(|p| rom.u16(p + 10)).sum::<i32>() > 256 {
        return None;
    }
    let mut out = Vec::new();
    for p in pieces(rom, frame) {
        let from = (rom.u8(p + 9) & 0x7f) << 17 | rom.u8(p + 7) << 9 | rom.u8(p + 5) << 1;
        out.extend_from_slice(rom.get(from as usize..)?.get(..rom.u16(p + 10) as usize * 32)?);
    }
    Some(out)
}

struct View<'a> {
    rom: &'a [u8],
    ram: &'a [u8],
    camera: (i32, i32),
}

/// One frame to draw, at a place in the slots' coordinates.
struct Figure {
    frame: i32,
    x: i32,
    y: i32,
    mirrored: bool,
    flipped: bool,
    attr: i32,
}

impl View<'_> {
    /// Adds a figure's pieces as the game's routine writes them, or with `culled` only those that routine leaves out.
    fn add(&self, f: &Figure, culled: bool, bank: &mut Bank, out: &mut Vec<Sprite>) {
        let rom = self.rom;
        let (shake_y, shake_x) = (self.ram.u16(0xf080), self.ram.u16(0xf082));
        let mut base = None;
        let mut tile = 0;
        for p in pieces(rom, f.frame) {
            let shape = rom.u16(p);
            let (mut px, mut py) = (rom.u8(p + 2), rom.u8(p + 3));
            if f.mirrored {
                px = (-px - rom.u8(shape + 8)) & 0xff;
            }
            if f.flipped {
                py = (-py - rom.u8(shape + 9)) & 0xff;
            }
            let x = (px + f.x - self.camera.0) & 0xffff;
            let y = (py + f.y - self.camera.1 - 0x100) & 0xffff;
            let first = tile;
            tile += rom.u16(p + 10);
            if culled && x < 0x1bf && y < 0x15f {
                continue;
            }
            base = base.or_else(|| bank.place(f.frame as u32, || frame_tiles(rom, f.frame)));
            let Some(base) = base.filter(|_| out.len() < MOST) else { return };
            out.push(Sprite {
                x: (x - shake_x) as i16 as i32 - 128,
                y: (y + shake_y) as i16 as i32 - 128,
                size: rom.u8(shape + 6) & 0x0f,
                attr: f.attr | (f.mirrored as i32) << 11 | (f.flipped as i32) << 12 | (base + first) & 0x7ff,
                bank: true,
            });
        }
    }
}

/// The object slots in use, but for Aladdin's own.
pub fn objects(ram: &[u8]) -> impl Iterator<Item = i32> + '_ {
    (1..SLOT_COUNT).map(|n| SLOTS + n * SLOT_SIZE).filter(|&at| ram.u8(at) != 0)
}

/// The kinds' first frames, by kind, each looked up once.
#[derive(Default)]
pub struct Sleeping(Vec<Option<Option<KindArt>>>);

impl Sleeping {
    fn art(&mut self, rom: &[u8], kind: i32) -> Option<KindArt> {
        self.0.resize(256, None);
        *self.0[kind as usize].get_or_insert_with(|| kind_art(rom, kind))
    }

    /// Adds the pieces of every thing that waits in or near `area` (left, top, right, bottom, from the picture's top-left).
    /// `stride` and `rows` are the layout's: bytes in a row of blocks, and rows.
    #[allow(clippy::too_many_arguments)]
    pub fn place(
        &mut self,
        (rom, ram): (&[u8], &[u8]),
        (stride, rows): (i32, i32),
        camera: (i32, i32),
        area: [i32; 4],
        bank: &mut Bank,
        out: &mut Vec<Sprite>,
    ) {
        const MARGIN: i32 = 64;
        // The picture's top-left is the camera plus 16.
        let first = |camera: i32, edge: i32| ((camera + 16 + edge - MARGIN) >> 4).max(0);
        let end = |camera: i32, edge: i32| ((camera + 16 + edge + MARGIN) >> 4) + 1;
        let columns = first(camera.0, area[0])..end(camera.0, area[2]).min(stride >> 1);
        let view = View { rom, ram, camera };
        for row in first(camera.1, area[1])..end(camera.1, area[3]).min(rows) {
            for column in columns.clone() {
                let block = ram.u16(row * stride + column * 2) >> 1;
                let kind = ram.u8(WAITING + block);
                if kind == 0 {
                    continue;
                }
                let Some(art) = self.art(rom, kind) else { continue };
                // The game draws it already.
                if objects(ram).any(|at| ram.u8(at + 0x34) != 0 && ram.u16(at + 0x32) == block) {
                    continue;
                }
                let (x, y) = (column * 16 - 16 + art.dx, row * 16 + 240 + art.dy);
                let mirrored = art.mirrored || art.faces_aladdin && ram.u16(ALADDIN_X) < x;
                view.add(&Figure { frame: art.frame, x, y, mirrored, flipped: false, attr: art.attr }, false, bank, out);
            }
        }
    }
}

/// Adds the pieces of the game's live objects that its sprite writer leaves out because they start beyond its range, from
/// 319 pixels right of the picture's left edge or 128 left of it: a thing just woken in the right margin.
pub fn place_culled(rom: &[u8], ram: &[u8], camera: (i32, i32), bank: &mut Bank, out: &mut Vec<Sprite>) {
    // Bit 0 of $FFF0F2: the game draws no objects this frame.
    if ram.u8(0xf0f2) & 1 != 0 {
        return;
    }
    let view = View { rom, ram, camera };
    for at in objects(ram).filter(|&at| ram.u8(at + 6) & 8 == 0 && ram.u8(at + 7) & 0x20 == 0) {
        let frame = ram.address(at + 0x14);
        if frame < 0x200 {
            continue;
        }
        let figure = Figure {
            frame,
            x: ram.u16(at + 2),
            y: ram.u16(at + 4),
            mirrored: ram.u8(at + 9) != 0,
            flipped: ram.u8(at + 0x35) != 0,
            attr: ram.u16(at + 0x1e) & 0xe000,
        };
        view.add(&figure, true, bank, out);
    }
}
