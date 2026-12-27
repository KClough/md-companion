// SPDX-License-Identifier: GPL-3.0-only
//! What lives beyond the console's picture: the sprite pieces the game leaves out of its list, and the creatures and
//! things still asleep. For one asleep the cartridge's own routines set it down and take its first step, on a copy of
//! memory, and what that builds is its picture.

use crate::level::NUMBER;
use shared::{scratch, Bytes};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;
use widescreen::{Bank, Machine, Margins, Sprite};

/// The most sprites added to a picture.
const MOST: usize = 256;
const CLASSES: i32 = 0x1_8000;
/// The actors' slots end here: a free one has type 0. The game's own end mark, $FF834C, is lowered for a moment
/// inside its collision checks.
const SLOTS: i32 = 0x28;
const FIRST_SLOT: i32 = 0x830c;
const ACTOR_TYPES: i32 = 0x8de6;
const ACTOR_PLACEMENT: i32 = 0x91a6;
const ACTOR_SCRIPT: i32 = 0x8dbe;
const ACTOR_CLASS: i32 = 0x91ce;
const ACTOR_PIECES: i32 = 0x9566;
const ACTOR_COUNT: i32 = 0x958e;
const ACTOR_TILES: i32 = 0x9336;
/// The sprite pieces, by number: state, position, size and attribute.
const PIECE_STATE: i32 = 0x87be;
const PIECE_X: i32 = 0x88be;
const PIECE_Y: i32 = 0x89be;
const PIECE_SIZE: i32 = 0x8bbf;
const PIECE_ATTR: i32 = 0x8abe;
/// Pictures the game is about to send, 16 tiles for each actor that changes its own.
const PICTURES: i32 = 0xa112;
/// The level's placements, 14 bytes each, and a bit for each that is gone for good.
const PLACEMENTS: i32 = 0x9ae8;
const GONE: i32 = 0x832c;
/// The level's switches: barriers stand or not by a bit of this.
const SWITCHES: i32 = 0x9ab0;
/// The routines that set a placement down and move one actor, US and European.
const SPAWN: [u32; 2] = [0x1a30, 0x19f8];
const STEP: [u32; 2] = [0x3982, 0x395e];

struct Piece {
    x: i32,
    y: i32,
    size: i32,
    attr: i32,
    /// Its tiles are the actor's own, kept in the bank.
    own: bool,
}

/// A placement as the routines drew it.
#[derive(Default)]
struct Pose {
    record: [u8; 14],
    switches: i32,
    pieces: Vec<Piece>,
    /// Where the actor's script stops after a first step that sends no picture yet, or 0.
    waits: i32,
}

/// The game's memory while its routines run.
struct Aside {
    rom: Rc<[u8]>,
    ram: Vec<u8>,
    registers: [u32; 16],
}

impl Aside {
    fn put(&mut self, at: i32, value: i32) {
        self.ram[at as usize..][..2].copy_from_slice(&(value as u16).to_be_bytes());
    }

    /// Runs a routine with these data registers, A4 on work RAM and the stack out of the game's way.
    fn call(&mut self, routine: u32, set: &[(usize, i32)]) -> Option<()> {
        for &(n, value) in set {
            self.registers[n] = value as u32;
        }
        self.registers[12] = 0xffff_8000;
        let ram = std::mem::take(&mut self.ram);
        self.ram = scratch::call(&self.rom, ram, routine, 0xfe00, &mut self.registers, 5000)?;
        Some(())
    }
}

#[derive(Default)]
pub struct Far {
    level: Option<i32>,
    rom: Option<Rc<[u8]>>,
    /// The first tile in the bank of each placement with tiles of its own.
    banks: HashMap<i32, i32>,
    poses: HashMap<i32, Pose>,
    /// Placements whose actor is in the sprite list on the screen.
    shown: HashSet<i32>,
    shake: (i32, i32),
    refresh: bool,
    /// The last placement read again.
    refreshed: Option<i32>,
    /// First tiles of the actors in the sprite list whose own picture is not sent yet: they show what the last actor
    /// there left.
    pub unsent: Vec<i32>,
}

impl Far {
    fn enter(&mut self, level: i32) {
        if self.level != Some(level) {
            (self.level, self.refreshed) = (Some(level), None);
            self.banks.clear();
            self.poses.clear();
            self.shown.clear();
        }
    }

    /// An actor just woken has no picture until its first step moves its script on, and a few none until the second.
    fn has_picture(&self, rom: &[u8], ram: &[u8], slot: i32, had_one: bool) -> bool {
        let script = ram.u16(ACTOR_SCRIPT + slot);
        if !had_one && self.poses.get(&ram.u16(ACTOR_PLACEMENT + slot)).is_some_and(|p| p.waits == script) {
            return false;
        }
        script != (rom.u16(CLASSES + ram.u16(ACTOR_CLASS + slot) * 20 + 4) + 3) & 0xffff
    }

    /// Call before every frame. The game moves its actors once in three frames, after building the last of the step's
    /// three sprite lists, so memory is a frame or more ahead of the screen. $FF8304 names the list the coming vertical
    /// interrupt sends (0 for none): 2 and 4 were built from the actors as they are now, 6 from the step before.
    pub fn before_frame(&mut self, m: &Machine) {
        let ram = m.ram;
        let list = ram.u16(0x8304);
        let follows = self.level == Some(ram.u16(NUMBER));
        self.enter(ram.u16(NUMBER));
        self.refresh = list == 2;
        if list != 0 {
            self.shake = (ram.s16(0x836e), ram.s16(0x8370));
        }
        if follows && list != 2 && list != 4 {
            return;
        }
        let before = std::mem::take(&mut self.shown);
        for slot in (ram.u16(FIRST_SLOT)..SLOTS).step_by(2) {
            let placement = ram.u16(ACTOR_PLACEMENT + slot);
            let had_one = follows && before.contains(&placement);
            if ram.u16(ACTOR_TYPES + slot) != 0 && self.has_picture(m.rom, ram, slot, had_one) {
                self.shown.insert(placement);
            }
        }
    }

    fn decode(&mut self, m: &Machine, placement: i32, bank: &mut Bank) -> Pose {
        let ram = m.ram;
        let at = PLACEMENTS + placement * 14;
        let mut pose = Pose { switches: ram.u16(SWITCHES), ..Pose::default() };
        pose.record.copy_from_slice(&ram[at as usize..][..14]);
        let [x, y, half_width, half_height, kind, flags, param] = std::array::from_fn(|n| ram.u16(at + n as i32 * 2));
        let class = CLASSES + kind * 20;
        if class as usize + 20 > m.rom.len() || m.rom.u8(class + 2) & 0x7f == 0 {
            return pose;
        }
        let rom = self.rom.get_or_insert_with(|| m.rom.into()).clone();
        let mut aside = Aside { rom, ram: ram.to_vec(), registers: [0; 16] };

        // With the other actors' slots, the sprite pieces and the tile slots free, the spawner builds one clean actor.
        for slot in (ram.u16(FIRST_SLOT)..SLOTS).step_by(2) {
            aside.put(ACTOR_TYPES + slot, 0);
        }
        for piece in (0x10..0x100).step_by(2) {
            aside.ram[(PIECE_STATE + piece) as usize] = 0;
        }
        aside.ram[0x833c..0x8348].fill(0);
        aside.ram[PICTURES as usize..][..512].fill(0);
        aside.ram[(GONE + (placement >> 3)) as usize] &= !(1 << (placement & 7));
        let camera = (x - 160).max(0);
        // Where the spawner puts the pieces the actor has not placed.
        let parked = camera + 0x200;
        let sets = [
            (0x8302, 0),
            (0x8044, camera),
            (0x8046, (y - 112).max(0)),
            (0x806c, x),
            (0x806e, y),
            (0x83ca, half_width),
            (0x83cc, half_height),
            (0x834e, param),
            (0x8042, 0xffff),
        ];
        for (at, value) in sets {
            aside.put(at, value);
        }
        let europe = usize::from(m.rom.u8(0x1f0) == i32::from(b'E'));
        if aside.call(SPAWN[europe], &[(0, kind), (1, flags), (2, placement)]).is_none() || aside.registers[1] & 0xffff == 0 {
            return pose;
        }
        let actor = (aside.registers[0] & 0xffff) as i32;
        let step = |aside: &mut Aside| {
            // The game clears these two words before each pass over its actors.
            aside.put(0x8350, 0);
            aside.put(0x835e, 0);
            aside.call(STEP[europe], &[(2, actor)])
        };
        if step(&mut aside).is_none() {
            return pose;
        }

        let own = m.rom.u16(class) == 0xfffe;
        let (mut tiles, mut first) = (0, 0);
        if own {
            tiles = aside.ram.u16(ACTOR_TILES + actor);
            let at = (PICTURES + tiles * 32) as usize;
            let empty = |ram: &[u8]| ram.get(at..at + 512).is_none_or(|picture| picture.iter().all(|&b| b == 0));
            // Some enemies send their first picture on their second step.
            if empty(&aside.ram) {
                let waits = aside.ram.u16(ACTOR_SCRIPT + actor);
                if step(&mut aside).is_none() || empty(&aside.ram) {
                    return pose;
                }
                pose.waits = waits;
            }
            let next = self.banks.len() as i32 * 16;
            // The bank holds 128 such actors.
            if next == 2048 && !self.banks.contains_key(&placement) {
                return pose;
            }
            first = *self.banks.entry(placement).or_insert(next);
            bank.tiles_mut()[first as usize * 32..][..512].copy_from_slice(&aside.ram[at..at + 512]);
        }
        let ram = &aside.ram[..];
        let start = ram.u16(ACTOR_PIECES + actor);
        for n in 0..ram.u16(ACTOR_COUNT + actor) {
            let i = start + n * 2;
            if ram.u8(PIECE_STATE + i) & 0xe1 != 0x80 {
                continue;
            }
            let (x, y) = (ram.s16(PIECE_X + i), ram.s16(PIECE_Y + i));
            let (size, attr) = (ram.u8(PIECE_SIZE + i), ram.u16(PIECE_ATTR + i));
            if x == parked || ram.u16(PIECE_Y + i) == 0 && size == 0 && attr & 0x7ff == 0 {
                continue;
            }
            let attr = if own { attr & 0xf800 | (first + (((attr & 0x7ff) - tiles) & 0xf)) } else { attr };
            pose.pieces.push(Piece { x, y, size, attr, own });
        }
        pose
    }

    /// Adds to `out` what belongs around the console's picture, whose top-left corner is at (`left`, `top`) in the level.
    pub fn take(&mut self, m: &Machine, left: i32, top: i32, margins: Margins, out: &mut Vec<Sprite>, bank: &mut Bank) {
        let ram = m.ram;
        self.enter(ram.u16(NUMBER));
        let base = ram.u16(0x814e);
        let columns = -margins.left - 32..320 + margins.right;
        let rows = -margins.top - 32..224 + margins.bottom;
        let shake = self.shake;
        // The game chooses by the camera, then shakes the picture.
        let listed = |x: i32, y: i32| (-32..320).contains(&(x + shake.0)) && (-32..224).contains(&(y + shake.1));

        let mut awake = HashSet::new();
        let mut hidden = [false; 256];
        self.unsent.clear();
        for slot in (ram.u16(FIRST_SLOT)..SLOTS).step_by(2) {
            let placement = ram.u16(ACTOR_PLACEMENT + slot);
            if ram.u16(ACTOR_TYPES + slot) == 0 || placement & 0x8000 != 0 {
                continue;
            }
            awake.insert(placement);
            if self.shown.contains(&placement) {
                continue;
            }
            let from = ram.u16(ACTOR_PIECES + slot);
            for i in from..(from + ram.u16(ACTOR_COUNT + slot) * 2).min(256) {
                hidden[i as usize] = true;
            }
            if self.poses.get(&placement).is_some_and(|p| p.waits != 0) {
                self.unsent.push((base + ram.u16(ACTOR_TILES + slot)) & 0x7ff);
            }
        }

        // The loaded pieces the game's builder leaves out at the screen's four bounds.
        for i in (16..256).step_by(2) {
            if out.len() >= MOST {
                return;
            }
            if ram.u8(PIECE_STATE + i) & 0xe1 != 0x80 || hidden[i as usize] {
                continue;
            }
            let (x, y) = (ram.s16(PIECE_X + i) - left, ram.s16(PIECE_Y + i) - top);
            if listed(x, y) || !columns.contains(&x) || !rows.contains(&y) {
                continue;
            }
            let (size, attr) = (ram.u8(PIECE_SIZE + i), ram.u16(PIECE_ATTR + i));
            // A piece not in use can still be marked so, parked beyond the camera with nothing set.
            if ram.u16(PIECE_Y + i) == 0 && size == 0 && attr & 0x7ff == 0 {
                continue;
            }
            out.push(Sprite { x, y, size, attr: (base + attr) & 0xffff, bank: false });
        }

        // The placements the screen does not show: asleep, or woken since the sprite list was built.
        let switches = ram.u16(SWITCHES);
        let mut refresh = std::mem::take(&mut self.refresh);
        let records = (PLACEMENTS..ram.len() as i32 - 13).step_by(14).zip(0..);
        for (at, placement) in records {
            if out.len() >= MOST {
                break;
            }
            let x = ram.u16(at);
            if x & 0x8000 != 0 {
                break;
            }
            let shown = self.shown.contains(&placement);
            // Taken, used or killed: the game marks it, and never wakes it again.
            if shown && awake.contains(&placement) || ram.u8(GONE + (placement >> 3)) & 1 << (placement & 7) != 0 {
                continue;
            }
            let (from_left, from_top) = (x - left, ram.u16(at + 2) - top);
            let (wide, tall) = (ram.u16(at + 4) + 64, ram.u16(at + 6) + 64);
            if from_left < columns.start - wide || from_left >= columns.end + wide {
                continue;
            }
            if from_top < rows.start - tall || from_top >= rows.end + tall {
                continue;
            }
            // An enemy's or a lift's record changes when it goes to sleep elsewhere. In case a pose follows anything else
            // in the level, one object a step is read again.
            let again = refresh && self.refreshed.is_none_or(|last| placement > last);
            if again {
                (refresh, self.refreshed) = (false, Some(placement));
            }
            let record = &ram[at as usize..][..14];
            if again || self.poses.get(&placement).is_none_or(|p| p.switches != switches || p.record != record) {
                let pose = self.decode(m, placement, bank);
                self.poses.insert(placement, pose);
            }
            for p in &self.poses[&placement].pieces {
                let (x, y) = (p.x - left, p.y - top);
                // Put to sleep since the list was built: the game still draws the part inside its bounds.
                if out.len() >= MOST || shown && listed(x, y) || !columns.contains(&x) || !rows.contains(&y) {
                    continue;
                }
                let attr = if p.own { p.attr } else { (base + p.attr) & 0xffff };
                out.push(Sprite { x, y, size: p.size, attr, bank: p.own });
            }
        }
        if refresh {
            self.refreshed = None;
        }
    }
}
