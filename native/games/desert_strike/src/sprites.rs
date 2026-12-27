// SPDX-License-Identifier: GPL-3.0-only
//! The moving things past the console's picture: enemies, people, pickups, shots, explosions. Found by following which code
//! writes the sprite table. Places are Desert Strike's; Jungle Strike has the same routines at others.
//!
//! The live objects are one list, each with the next one's address first. Once a frame a loop ($7400) marks as drawn those
//! in a box of the picture and 64 pixels round it; the others stay alive, up to about 650 pixels away. In the vertical blank
//! the draw loop ($7DC0) writes the pieces of the marked ones straight into the sprite table ($BF46).
//!
//! A sprite object: +0 a long to its frame record (+$12 the pieces less one, +$16 where they begin in the buffer); +$20 its
//! lift; +$22 flags (bit 2: on the ground, a shadow; bit 6: one test of priority for the whole object); +$2E a long to its
//! buffer, 8 bytes a piece: y, size and link, attribute, x, with 128 added to places. Each has its own tiles in video
//! memory, sent when its frame changes ($C16E), so those of a far one are still there.
//!
//! The priority of a piece is worked out whenever the object is placed ($C062): of four test points the last two put it
//! behind where the ground's height map has a line not below the point's ground line ($BFEA). A far object's buffer has the
//! priority of when it was placed last, often never, so it is worked out here in the same way.

use crate::facts::SpriteFacts;
use crate::level::in_rom;
use crate::objects::Thing;
use shared::Bytes;
use widescreen::Sprite;

const MAX_OBJECTS: usize = 128;
const MAX_SUBS: i32 = 16;
const MAX_PIECES: i32 = 64;
/// How many pieces are shown past the picture.
const MOST: usize = 512;

/// The console's memory and the facts to read it by.
#[derive(Clone, Copy)]
pub struct Source<'a> {
    pub rom: &'a [u8],
    pub ram: &'a [u8],
    pub facts: &'a SpriteFacts,
    /// Whether a structure stands on a world pixel. The height map holds the world modulo 512 pixels, so far from the camera
    /// its cell can be another place's.
    pub covered: &'a dyn Fn(i32, i32) -> bool,
}

pub struct Piece {
    /// Counted from the console picture's top-left corner.
    pub x: i32,
    pub y: i32,
    pub size: i32,
    pub attr: i32,
}

/// A live object as the draw loop began.
pub struct Object {
    pub at: i32,
    /// The game draws it itself, or puts it on the picture and not in the world.
    pub drawn: bool,
    /// Its pieces, the first in front.
    pub pieces: Vec<Piece>,
}

impl Source<'_> {
    /// Whether this is the cartridge the addresses were read from.
    pub fn is_known(rom: &[u8], facts: &SpriteFacts) -> bool {
        facts.expect.iter().all(|&(at, word)| rom.u16(at) == word)
    }

    fn in_window(&self, x: i32, y: i32) -> bool {
        let [top, left, bottom, right] = [0, 2, 4, 6].map(|n| self.ram.s16(self.facts.window + n));
        (top..bottom).contains(&y) && (left..right).contains(&x)
    }

    /// False where the game's own rule puts a point at world y behind.
    fn low_front(&self, y: i32) -> bool {
        let camera = self.ram.s16(self.facts.camera_y);
        self.facts.low_behind.is_none_or(|(at, least, line)| (self.ram.u32(at) as i32) < least || y - camera < line)
    }

    /// False when a building there stands in front ($BFEA).
    fn in_front(&self, x: i32, y: i32, ground: i32) -> bool {
        if !self.low_front(y) {
            return false;
        }
        let map = self.ram.u32(self.facts.heights);
        let nudge = self.facts.nudge.map_or([0; 3], |at| [0, 2, 4].map(|n| self.ram.s16(at + n)));
        let (wx, wy) = (x + nudge[0], y + nudge[1]);
        if map & 0xff0000 != 0xff0000 || !(self.covered)(wx, wy) && !self.in_window(wx, wy) {
            return true;
        }
        let at = (map & 0xffff) as i32 + ((wy & 0x1ff) >> 3) * 128 + ((wx & 0x1ff) >> 3) * 2;
        let line = self.ram.s16(at);
        line <= 0 || i32::from(((ground + nudge[2]) & 0xfffc) as i16) > line
    }

    /// The priority of a piece with its corner at a world place ($C062).
    fn piece_in_front(&self, size: i32, x: i32, y: i32, ground: i32) -> bool {
        (0..4).all(|k| {
            let at = self.facts.points + size * 16 + k * 4;
            let (tx, ty) = (self.rom.s16(at), self.rom.s16(at + 2));
            if k < 2 { self.low_front(y + ty) } else { self.in_front(x + tx, y + ty, ground + ty) }
        })
    }

    /// The pieces of an object as the game's routine would write them now. `unseen`: instead those it has never written yet,
    /// from the frame it will draw first; `give` gets each with its frame record.
    fn pieces(&self, at: i32, unseen: bool, mut give: impl FnMut(Piece, i32)) {
        let Source { rom, ram, facts, .. } = *self;
        let long = |at: i32| ram.u32(at);
        let position = long(at + facts.position);
        if position & 0xff0000 != 0xff0000 {
            return;
        }
        let p = (position & 0xffff) as i32;
        let (cam_x, cam_y) = (ram.s16(facts.camera_x), ram.s16(facts.camera_y));
        let flags = ram.u8(at + facts.flags);
        let on_picture = facts.on_picture && flags & 0x80 != 0;
        let (cx, cy) = if on_picture { (0, 0) } else { (cam_x, cam_y) };
        let (ox, ground, height) = (ram.s16(p) - cx, ram.s16(p + 4), ram.s16(p + 8));
        let oy = ground - cy;
        let one = facts.first_only.is_some_and(|field| ram.u8(at + field) & 1 != 0);
        let subs = if one { 0 } else { ram.u16(at + facts.subs) };
        if subs >= MAX_SUBS {
            return;
        }
        for i in 0..=subs {
            let sub = long(at + facts.subs_from + i * 4);
            let s = (sub & 0xffff) as i32;
            let (frame, buffer) = ((long(s) & 0xffffff) as i32, long(s + 0x2e));
            if sub & 0xff0000 != 0xff0000 || s + 0x46 > 0x10000 || frame + 0x28 > rom.len() as i32 || buffer & 0xff0000 != 0xff0000 {
                continue;
            }
            // One marked to be drawn gets its frame as it is written; read after the frame, it may already be marked for the next.
            if (facts.unseen && (unseen || flags & 4 == 0) && long(s + 0x14) == 0) != unseen {
                continue;
            }
            let own = ram.u8(s + 0x22);
            let y = if own & 4 != 0 { oy } else { oy - height - ram.s16(s + 0x20) };
            let lift = rom.s16(if facts.lift_in_frame { frame } else { facts.points } + 0xa);
            let front = own & 0x40 != 0 && (on_picture || self.in_front(ox + cam_x, y + cam_y, ground + lift));
            let each = own & 0x44 == 0 && !on_picture;
            let count = rom.u16(frame + 0x12);
            if count >= MAX_PIECES {
                continue;
            }
            let (from, first) = if unseen { (rom, frame + 0x28) } else { (ram, (buffer & 0xffff) as i32 + rom.u16(frame + 0x16)) };
            for b in (0..=count).map(|k| first + k * 8).take_while(|b| b + 8 <= from.len() as i32) {
                let (dx, dy, size) = (from.s16(b + 6) - 128, from.s16(b) - 128, from.u8(b + 2) & 15);
                let mut attr = from.u16(b + 4);
                if each {
                    let front = self.piece_in_front(size, ox + dx + cam_x, y + dy + cam_y, ground + dy);
                    attr = attr & 0x7fff | (front as i32) << 15;
                }
                give(Piece { x: ox + dx, y: y + dy, size, attr: attr | (front as i32) << 15 }, frame);
            }
        }
    }

    /// Every live object with its pieces, in the game's order.
    pub fn objects(&self) -> Vec<Object> {
        let mut out = Vec::new();
        let mut next = self.ram.u32(self.facts.list);
        while next & 0xff0000 == 0xff0000 && out.len() < MAX_OBJECTS {
            let at = (next & 0xffff) as i32;
            if at + self.facts.subs_from + 4 > 0x10000 {
                break;
            }
            let flags = self.ram.u8(at + self.facts.flags);
            let drawn = flags & 4 != 0 || self.facts.on_picture && flags & 0x80 != 0;
            let mut pieces = Vec::new();
            self.pieces(at, false, |piece, _| pieces.push(piece));
            out.push(Object { at, drawn, pieces });
            next = self.ram.u32(at);
        }
        out
    }

    /// The things of the level the game has not woken yet, each on the ground in the first frame of its kind: the long at
    /// +$36 of its kind's record leads to an animation, whose +$E is that frame. Its pieces are at +$28 as in a buffer, the
    /// tile counted from the frame's own. Of the few kinds with more than one sprite object only the first is shown.
    ///
    /// `bank` gives the first tile of a frame in the scene's bank. `view` is the picture: left, top, right and bottom.
    /// `objects` are the live ones: one that was never drawn (`SpriteFacts::unseen`) is placed here too.
    pub fn sleeping(&self, things: &[Thing], objects: &[Object], view: [i32; 4], mut bank: impl FnMut(i32) -> Option<i32>, out: &mut Vec<Sprite>) {
        const MARGIN: i32 = 64;
        let Source { rom, ram, facts, .. } = *self;
        let (cam_x, cam_y) = (ram.s16(facts.camera_x), ram.s16(facts.camera_y));
        let near = |x: i32, y: i32| (view[0] - MARGIN..=view[2] + MARGIN).contains(&x) && (view[1] - MARGIN..=view[3] + MARGIN).contains(&y);
        for t in things.iter().filter(|t| !t.taken && t.armour > 0 && t.wakes) {
            if let Some(at) = t.object {
                // One that is not in the list was made since the draw loop began.
                let seen = objects.iter().any(|o| o.at == at && (o.drawn || !o.pieces.is_empty()));
                if facts.unseen && !seen {
                    self.pieces(at, true, |p, frame| {
                        if out.len() < MOST && near(p.x, p.y) {
                            if let Some(base) = bank(frame) {
                                let attr = p.attr & 0xf800 | (p.attr + base) & 0x7ff;
                                out.push(Sprite { x: p.x, y: p.y, size: p.size, attr, bank: true });
                            }
                        }
                    });
                }
                continue;
            }
            let (x, y) = t.moved.unwrap_or((t.x, t.y));
            let (ox, oy) = (x - cam_x, y - cam_y);
            if !near(ox, oy) {
                continue;
            }
            let anim = rom.address(t.record + 0x36);
            let frame = rom.address(anim + 0xe);
            let count = rom.u16(frame + 0x12);
            if !in_rom(rom, t.record, 0x3a) || !in_rom(rom, anim, 0x12) || count >= MAX_PIECES || !in_rom(rom, frame, 0x30 + count * 8) {
                continue;
            }
            let Some(base) = bank(frame) else { continue };
            for b in (0..=count).map(|k| frame + 0x28 + k * 8) {
                if out.len() >= MOST {
                    return;
                }
                let (dx, dy, size, attr) = (rom.s16(b + 6) - 128, rom.s16(b) - 128, rom.u8(b + 2) & 15, rom.u16(b + 4));
                let front = self.piece_in_front(size, x + dx, y + dy, y + dy);
                let attr = attr & 0x7800 | (attr + base) & 0x7ff | (front as i32) << 15;
                out.push(Sprite { x: ox + dx, y: oy + dy, size, attr, bank: true });
            }
        }
    }
}

/// The pieces of the live objects the game does not draw itself; their tiles are in video memory.
pub fn far(objects: &[Object], out: &mut Vec<Sprite>) {
    let pieces = objects.iter().filter(|o| !o.drawn).flat_map(|o| &o.pieces);
    out.extend(pieces.take(MOST).map(|p| Sprite { x: p.x, y: p.y, size: p.size, attr: p.attr, bank: false }));
}

/// A frame's tiles as $C16E sends them, from the long at +$24: packed when the word at +$1E is $16 (+$1C bytes; $64EA: for
/// each tile a word of sixteen flags, the lowest first, a set one a zero word, a clear one the next word), else the bytes as
/// they are, as many as the long at +$20 says.
pub fn frame_tiles(rom: &[u8], frame: i32) -> Vec<u16> {
    let packed = rom.u16(frame + 0x1e) == 0x16;
    let size = if packed { rom.u16(frame + 0x1c) as u32 } else { rom.u32(frame + 0x20) };
    let words = (size >> 1).min(0x8000) as usize & !15;
    let mut out = Vec::with_capacity(words);
    let mut p = rom.address(frame + 0x24);
    let mut flags = 0;
    for i in 0..words {
        if !(0..=rom.len() as i32 - 2).contains(&p) {
            out.truncate(i & !15);
            return out;
        }
        if packed && i % 16 == 0 {
            flags = rom.u16(p);
            p += 2;
        }
        if packed && flags >> (i % 16) & 1 != 0 {
            out.push(0);
            continue;
        }
        out.push(rom.u16(p) as u16);
        p += 2;
    }
    out
}
