// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show in the game's own art: the level's picture, made once a level, and the finds and foes.

use super::Ask;
use crate::level::{known_code, PagesView, FIND_IDS, FOES, PICTURES, STAGE};
use crate::sleeping::{frame_tiles, kind_art, pieces};
use crate::status::aladdin_view;
use crate::wideview::{free_level, layout_of, Layout};
use mdpages::artmap::{brightness, Builder, Facts, Pace, Picture};
use mdpages::console::colour;
use mdpages::{Console, Shelf};
use shared::Bytes;
use widescreen::Machine;

/// Dark blue behind the level: the far background moves at a speed of its own and cannot be in a map.
const BEHIND: u16 = 0x620;

#[derive(Default)]
struct Level {
    layout: Layout,
}

impl Facts for Level {
    fn key(&mut self, c: &Console) -> String {
        format!("stage {}", c.ram.u8(STAGE))
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        layout_of(c.ram, c.rom.len()).map(|l| [l.columns as usize * 8, l.rows as usize * 8])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        let m = Machine { rom: c.rom, ram: c.ram, vdp: c.vdp };
        known_code(c.rom) && free_level(&m).is_some() && aladdin_view(c.ram).on
    }

    fn prepare(&mut self, c: &Console) -> bool {
        let layout = layout_of(c.ram, c.rom.len());
        self.layout = layout.unwrap_or_default();
        layout.is_some()
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        let mut entry = [0];
        if layer == 0 {
            self.layout.row(c.rom, c.ram, x, y, &mut entry);
        }
        entry[0] as u16
    }

    fn behind_all(&self) -> Option<u16> {
        Some(BEHIND)
    }

    fn colours(&self, c: &Console) -> u32 {
        brightness(&c.vdp.cram[1..])
    }
}

/// The first picture of a kind, its dots' colours by number; 0 is clear.
pub struct Figure {
    name: &'static str,
    pub width: usize,
    pub height: usize,
    dots: Vec<u8>,
    /// Its palette line.
    line: usize,
}

impl Figure {
    fn read(rom: &[u8], name: &'static str, kind: i32) -> Option<Figure> {
        let art = kind_art(rom, kind)?;
        let tiles = frame_tiles(rom, art.frame).filter(|t| !t.is_empty())?;
        let mut first = 0;
        // Left, top, and tiles across and down; then the number of the piece's first tile.
        let all: Vec<_> = pieces(rom, art.frame)
            .map(|p| {
                let size = rom.u8(rom.u16(p) + 6) as usize;
                let tile = first;
                first += rom.u16(p + 10) as usize;
                (rom.u8(p + 2), rom.u8(p + 3), (size >> 2 & 3) + 1, (size & 3) + 1, tile)
            })
            .collect();
        let left = all.iter().map(|p| p.0).min()?;
        let top = all.iter().map(|p| p.1).min()?;
        let width = all.iter().map(|p| (p.0 - left) as usize + p.2 * 8).max()?;
        let height = all.iter().map(|p| (p.1 - top) as usize + p.3 * 8).max()?;
        let mut dots = vec![0; width * height];
        // The first piece stands in front.
        for &(x, y, wide, high, tile) in all.iter().rev() {
            for (dx, dy) in (0..high * 8).flat_map(|dy| (0..wide * 8).map(move |dx| (dx, dy))) {
                let at = (tile + dx / 8 * high + dy / 8) * 32 + dy % 8 * 4 + dx % 8 / 2;
                let two = tiles.get(at).copied().unwrap_or(0);
                let dot = if dx % 2 == 1 { two & 15 } else { two >> 4 };
                if dot != 0 {
                    dots[((y - top) as usize + dy) * width + (x - left) as usize + dx] = dot;
                }
            }
        }
        Some(Figure { name, width, height, dots, line: art.line() })
    }
}

pub struct Art {
    builder: Builder<Level>,
    figures: Vec<Figure>,
    /// The console's colours as the level's picture was made, and that picture's name.
    colours: ([u16; 64], String),
}

/// Whether a picture's name says it is of this level.
pub fn is_of(picture: &str, level: &str) -> bool {
    picture.split('#').next() == Some(level)
}

impl Art {
    pub fn new(run: u32) -> Art {
        Art { builder: Builder::new(Level::default(), Pace::default(), run), figures: Vec::new(), colours: ([0; 64], String::new()) }
    }

    pub fn after_frame(&mut self, c: &Console) {
        self.builder.after_frame(c);
        let made = self.builder.picture().map_or("", |p| &p.key);
        if *made != self.colours.1 {
            self.colours = (c.vdp.cram, made.to_string());
        }
        if self.figures.is_empty() && known_code(c.rom) {
            let finds = PICTURES.0.iter().copied();
            // Of the kinds with one name the first stands for all.
            let named = |(n, f): &(usize, &(i32, crate::level::Foe))| !FOES.0[..*n].iter().any(|g| g.1.name == f.1.name);
            let foes = FOES.0.iter().enumerate().filter(named).map(|(_, f)| (f.1.name, f.0));
            self.figures = finds.chain(foes).filter_map(|(name, kind)| Figure::read(c.rom, name, kind)).collect();
        }
    }

    /// To be called when a saved state was loaded.
    pub fn reset(&mut self) {
        self.builder.reset();
    }

    /// The last level's picture made; `is_of` says of which level.
    pub fn level(&self) -> Option<&Picture> {
        self.builder.picture()
    }

    /// A find's or a foe's picture, and its name on the shelf in the colours of this level.
    pub fn figure(&self, name: &str) -> Option<(&Figure, String)> {
        let figure = self.figures.iter().find(|f| f.name == name).filter(|_| !self.colours.1.is_empty())?;
        Some((figure, format!("{name} {:x?}", self.line(figure))))
    }

    fn line(&self, figure: &Figure) -> &[u16] {
        &self.colours.0[figure.line * 16..][..16]
    }

    /// Puts what the pages show now on the shelf.
    pub fn pictures(&self, view: &PagesView, shelf: &mut Shelf<Ask>) {
        let finds = view.map.iter().flat_map(|m| m.things.chunks(3).chain(m.hidden.chunks(3)));
        let ids = finds.map(|f| super::map::pictured(FIND_IDS[f[2] as usize]));
        for (figure, key) in ids.chain(view.foes.iter().map(|f| f.name)).filter_map(|name| self.figure(name)) {
            let colours = self.line(figure);
            shelf.add(&key, figure.width, figure.height, |x, y| match figure.dots[y * figure.width + x] {
                0 => [0; 4],
                dot => colour(colours[usize::from(dot)]),
            });
        }
    }
}
