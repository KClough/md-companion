// SPDX-License-Identifier: GPL-3.0-only
//! The Strike games' widescreen, in flight: the terrain and the structures go on past the console's picture, from the
//! level in the cartridge and the game's records, with the moving things there. Every other screen (title, briefings, the
//! pause screen) disagrees with the level and keeps the console's size.
//!
//! The game loads a set of tiles only while something near needs it. The tiles of the others are unpacked from the
//! cartridge into the scene's own bank.

use crate::facts::*;
use crate::level::{agreement, read_level, set_base, set_pieces, set_record, set_tiles, world_origin, Level, SAMPLED};
use crate::objects::{stamp, structures, things};
use crate::sprites::{far, frame_tiles, Object, Source};
use crate::tactics::TacticsFacts;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::state::Stream;
use shared::Bytes;
use std::collections::HashMap;
use std::marker::PhantomData;
use std::rc::Rc;
use widescreen::{h_scroll, is_dark, nearest, v_scroll, Grow, Layer, Machine, Margins, Round, Scene};

const SCREEN_WIDTH: i32 = 320;
const SCREEN_HEIGHT: i32 = 224;
/// The picture grows after this many frames of flight in a row on a lit screen.
const GROW_AFTER: i32 = 60;
/// It also grows at once when flight begins this soon after a dark frame: a campaign fades in over a few frames before the
/// game's state says flight, and a change of size a second later would be seen.
const SOON_AFTER_DARK: i32 = 8;
/// The structures' plane is followed while it moves by itself no more than this many pixels a frame.
const PLANE_STEP: i32 = 16;
/// Of ten sampled cells of the console's picture, how many must agree with the level.
const AGREE: i32 = 8;
/// No draw for this many frames: the game shows another screen.
const STALE_AFTER: i32 = 6;
const STRUCTURES: usize = 1 - TERRAIN;

/// One of the two games.
pub trait Game: Default {
    const STRIKE: &'static Strike;
    const TACTICS: &'static TacticsFacts;
    /// The pages show those of its pause screen too.
    const SHOTS: bool;
}

/// Where tiles unpacked from the cartridge lie in `Round::bank`. A campaign whose sets pass 2,048 tiles leaves the rest
/// out.
#[derive(Default)]
struct Banked {
    places: HashMap<i32, Option<i32>>,
    used: usize,
}

impl Banked {
    /// The first tile of what `key` names, by its place in the ROM.
    fn place(&mut self, bank: &mut widescreen::Bank, key: i32, unpack: impl FnOnce() -> Vec<u16>) -> Option<i32> {
        if let Some(&at) = self.places.get(&key) {
            return at;
        }
        let tiles = unpack();
        let count = tiles.len() / 16;
        let at = (count > 0 && self.used + count <= 2048).then_some(self.used as i32);
        if at.is_some() {
            let room = &mut bank.tiles_mut()[self.used * 32..][..count * 32];
            room.chunks_mut(2).zip(tiles).for_each(|(to, word)| to.copy_from_slice(&word.to_be_bytes()));
            self.used += count;
        }
        self.places.insert(key, at);
        at
    }
}

/// The structures' plane for the level in play.
#[derive(Default)]
struct Built {
    /// What it was made from: the placement and the tile base of each structure on the map.
    from: Vec<(i32, Option<i32>)>,
    /// An entry for each cell, 0 for none, and whether the cell is inside the rectangle of a structure.
    cells: Vec<i32>,
    covered: Vec<bool>,
}

#[derive(Default)]
pub struct Flight<G> {
    game: PhantomData<G>,
    grow: Grow<GROW_AFTER>,
    since_dark: i32,
    level: Option<Rc<Level>>,
    /// The last levels read, by campaign and where each of its tile sets lies.
    levels: HashMap<Vec<Option<i32>>, Option<Rc<Level>>>,
    /// The campaign of `levels` and `banked`, with one piece for each of its tile sets.
    campaign: Option<(i32, Vec<i32>)>,
    banked: Banked,
    built: Option<Built>,
    /// Where the structures' plane is while the game scrolls it by itself.
    apart: Option<(i32, i32)>,
    followed: bool,
    /// The live objects as the draw loop last began, and the frames since. The loop runs in the vertical blank: the next
    /// frame shows them.
    objects: Vec<Object>,
    idle: i32,
    /// The cartridge is the one the addresses of the objects were read from.
    known: bool,
}

/// Cell `n` of a level this many cells long, mirrored past either end, and whether it is.
fn mirrored(n: i32, size: i32) -> (i32, bool) {
    let m = n.rem_euclid(size * 2);
    if m < size { (m, false) } else { (size * 2 - 1 - m, true) }
}

impl<G: Game> Flight<G> {
    fn covers(level: &Option<Rc<Level>>, built: &Option<Built>, x: i32, y: i32) -> bool {
        let (Some(level), Some(built)) = (level, built) else { return false };
        let (x, y) = (x >> 3, y >> 3);
        (0..level.width).contains(&x) && (0..level.height).contains(&y) && built.covered[(y * level.width + x) as usize]
    }

    /// Finds the level of the campaign in play. True in flight, while the console's picture agrees with it.
    fn in_flight(&mut self, m: &Machine, round: &mut Round) -> bool {
        let (facts, objects) = (&G::STRIKE.level, &G::STRIKE.objects);
        if !(G::STRIKE.flying)(m.ram) || m.vdp.reg[12] & 1 == 0 || m.vdp.reg[11] & 7 != 0 {
            return false;
        }
        let campaign = m.ram.u16(facts.campaign);
        if self.campaign.as_ref().is_none_or(|c| c.0 != campaign) {
            self.campaign = Some((campaign, set_pieces(m.rom, facts, campaign)));
            self.levels.clear();
            self.banked = Banked::default();
        }
        let pieces = self.campaign.iter().flat_map(|c| &c.1);
        let key: Vec<_> = pieces.map(|&piece| set_base(m.ram, m.rom, objects.tile_sets, piece)).collect();
        if !self.levels.contains_key(&key) {
            if self.levels.len() >= 8 {
                self.levels.clear();
            }
            let banked = &mut self.banked;
            let mut in_bank = |set| banked.place(&mut round.bank, set, || set_tiles(m.rom, m.rom.address(set + 0x1a)));
            let level = read_level(m.rom, facts, campaign, Some((m.ram, objects.tile_sets)), &mut in_bank);
            self.levels.insert(key.clone(), level.map(Rc::new));
        }
        let Some(level) = self.levels.get(&key).cloned().flatten() else { return false };
        let agrees = agreement(m, facts, &level) * 10 >= SAMPLED * AGREE;
        self.level = Some(level);
        agrees
    }

    /// Stamps the structures as the game would now, when one of them or the place of its tiles changed.
    fn build(&mut self, m: &Machine, round: &mut Round) {
        let Some(level) = &self.level else { return };
        let facts = &G::STRIKE.objects;
        let mut all = structures(m.ram, m.rom, facts);
        all.retain(|s| s.present);
        let banked = &mut self.banked;
        let base = |piece: i32| {
            set_base(m.ram, m.rom, facts.tile_sets, piece).or_else(|| {
                let set = set_record(m.ram, m.rom, facts.tile_sets, piece)?;
                let at = banked.place(&mut round.bank, set, || set_tiles(m.rom, m.rom.address(set + 0x1a)))?;
                Some(at | crate::level::BANKED)
            })
        };
        let bases = all.iter().map(|s| s.piece).map(base);
        let mut from: Vec<_> = all.iter().map(|s| s.placement).zip(bases).collect();
        from.push((level.campaign, None));
        if self.built.as_ref().is_some_and(|b| b.from == from) {
            return;
        }
        let size = level.cells.len();
        let mut built = Built { from, cells: vec![0; size], covered: vec![false; size] };
        for (n, s) in all.iter().enumerate() {
            if let Some(base) = built.from[n].1 {
                stamp(&mut built.cells, level, m.rom, s, base);
            }
            let (wide, high) = (m.rom.u16(s.piece), m.rom.u16(s.piece + 2));
            let columns = s.cell_x.min(level.width)..(s.cell_x + wide).min(level.width);
            for y in s.cell_y..(s.cell_y + high).min(level.height) {
                let row = y * level.width;
                built.covered[(row + columns.start) as usize..(row + columns.end) as usize].fill(true);
            }
        }
        self.built = Some(built);
    }
}

impl<G: Game> Scene for Flight<G> {
    fn power_on(&mut self, mem: &Mem, watches: &mut mdengine::game::Watches) {
        self.known = Source::is_known(mem.rom(), &G::STRIKE.sprites);
        if self.known {
            watches.code(G::STRIKE.sprites.draw_start);
        }
    }

    fn reached(&mut self, _cpu: &M68k, board: &Board) {
        let covered = |x, y| Self::covers(&self.level, &self.built, x, y);
        let source = Source { rom: board.mem.rom(), ram: &board.mem.ram[..], facts: &G::STRIKE.sprites, covered: &covered };
        self.objects = source.objects();
        self.idle = 0;
    }

    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let good = round.asked.beyond(SCREEN_WIDTH, SCREEN_HEIGHT) && self.in_flight(m, round);
        let dark = is_dark(m.vdp);
        self.since_dark = if dark { 0 } else { self.since_dark.saturating_add(1) };
        self.idle += 1;
        if self.idle > STALE_AFTER {
            self.objects.clear();
        }
        round.extras.clear();
        if !self.grow.step(good, dark || self.since_dark <= SOON_AFTER_DARK, || true) {
            (self.apart, self.followed) = (None, false);
            return None;
        }
        let scroll = |plane| (h_scroll(m.vdp, plane, 0), v_scroll(m.vdp, plane));
        let (mine, other) = (scroll(TERRAIN), scroll(STRUCTURES));
        let origin = world_origin(m, &G::STRIKE.level);
        // While the ship sails off as a campaign begins the game scrolls the structures' plane by itself. They are then
        // followed from where the planes last agreed. A jump, as when the game writes a message there, leaves the margins
        // the terrain alone until they agree again.
        let was = self.apart.unwrap_or(origin);
        let own = (nearest(was.0, -other.0, 512), nearest(was.1, other.1, 512));
        let same = mine == other;
        self.followed = same || self.followed && (own.0 - was.0).abs() <= PLANE_STEP && (own.1 - was.1).abs() <= PLANE_STEP;
        self.apart = (!same && self.followed).then_some(own);
        if self.followed {
            self.build(m, round);
        } else {
            self.built = None;
        }
        round.primary = TERRAIN;
        let layer = |at: (i32, i32), scroll: (i32, i32)| Layer { x: at.0, y: at.1, scroll_x: scroll.0, scroll_y: scroll.1 };
        round.layers[TERRAIN] = layer(origin, mine);
        round.layers[STRUCTURES] = self.apart.map_or(round.layers[TERRAIN], |own| layer(own, other));

        let margins = round.asked.centred(SCREEN_WIDTH, SCREEN_HEIGHT);
        if self.known {
            let view = [-margins.left, -margins.top, SCREEN_WIDTH + margins.right, SCREEN_HEIGHT + margins.bottom];
            far(&self.objects, &mut round.extras);
            let things = things(m.ram, m.rom, &G::STRIKE.objects);
            let covered = |x, y| Self::covers(&self.level, &self.built, x, y);
            let source = Source { rom: m.rom, ram: m.ram, facts: &G::STRIKE.sprites, covered: &covered };
            let Round { bank, extras, .. } = round;
            let frame = |frame| self.banked.place(bank, frame, || frame_tiles(m.rom, frame));
            source.sleeping(&things, &self.objects, view, frame, extras);
        }
        Some(margins)
    }

    fn ready(&mut self, _m: &Machine, _round: &mut Round) -> bool {
        true
    }

    /// The game has nothing past the level's edge, where its camera stops: the terrain is mirrored there. An empty cell is
    /// the game's own plain tile, as tile 0 holds other data in these games.
    fn cells(&mut self, _m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        let blank = G::STRIKE.level.byte_zero;
        let Some(level) = &self.level else { return row.fill(blank) };
        if layer == STRUCTURES {
            row.fill(blank);
            let Some(built) = self.built.as_ref().filter(|_| (0..level.height).contains(&y)) else { return };
            for (x, cell) in (x..level.width).zip(row).filter(|(x, _)| *x >= 0) {
                let entry = built.cells[(y * level.width + x) as usize];
                if entry != 0 {
                    *cell = entry;
                }
            }
            return;
        }
        let (y, flip_y) = mirrored(y, level.height);
        for (x, cell) in (x..).zip(row) {
            let (x, flip_x) = mirrored(x, level.width);
            let entry = level.cells[(y * level.width + x) as usize];
            *cell = if entry < 0 { blank } else { entry ^ (flip_x as i32) << 11 ^ (flip_y as i32) << 12 };
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        // They belong to the moment before the state was loaded.
        if s.reading() {
            self.objects.clear();
        }
    }
}
