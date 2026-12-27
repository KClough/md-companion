// SPDX-License-Identifier: GPL-3.0-only
//! The six comic pages as the cartridge holds them: each page's size, its panels, the exit arrows between them, the
//! items lying in them, and which sixteen colours a part of the page is drawn in.
//!
//! The cartridge has a table of six pointers, one a page. A page's header is five pointers (tile map, one not read,
//! one not read, the list of colour changes, the colours), a count of panels and a pointer to each panel's record.
//! A panel's record: left, top, right, bottom in page pixels, a word, the number of edge entries (+10), the number of
//! things (+12), a word, the edge entries of 4 bytes, then the things of 20 bytes: flags, x, y, a word, the address of
//! the shape in a table, and more. An exit is a thing whose shape is one of the two arrows. The table is found by its
//! form, and the arrows and items by the first panel of the first page, so one reader serves every release.

use shared::Bytes;

pub const PAGES: usize = 6;
const MAX_PANELS: usize = 32;
/// The kinds of the things that can be picked up: dynamite, super-hero fist, iced tea, knife, grenade, mystery item.
const ITEM_KINDS: std::ops::Range<i32> = 2..8;
/// The bit of a thing's flags that the hidden items have.
const HIDDEN: u16 = 0x4000;

#[derive(Clone, Debug, PartialEq)]
pub struct Exit {
    pub x: i32,
    pub y: i32,
    /// "left", "right" or "down".
    pub way: &'static str,
    /// The panel it leads to; none for the arrow that ends the page.
    pub to: Option<i32>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct FloorItem {
    pub x: i32,
    pub y: i32,
    pub kind: i32,
    /// Nothing is drawn there, and Down picks nothing up.
    pub hidden: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Panel {
    pub index: i32,
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
    pub exits: Vec<Exit>,
    pub items: Vec<FloorItem>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Page {
    /// In pixels.
    pub width: i32,
    pub height: i32,
    pub panels: Vec<Panel>,
    /// From this page row on, palette `.1` is loaded: into line 0 of the chip's colours when it is even, line 1 when odd.
    pub changes: Vec<(i32, usize)>,
}

say::fields!(Exit { x, y, way, to });
say::fields!(FloorItem { x, y, kind, hidden });
say::fields!(Panel { index, left, top, right, bottom, exits, items });
say::fields!(Page { width, height, panels });

impl Page {
    /// Which palette of the page line `line` (0 or 1) holds at page row `y`.
    pub fn palette(&self, line: usize, y: i32) -> Option<usize> {
        self.changes.iter().filter(|&&(from, n)| n & 1 == line && from <= y).max_by_key(|c| c.0).map(|c| c.1)
    }
}

struct Thing {
    flags: u16,
    x: i32,
    y: i32,
    shape: i32,
}

fn word(rom: &[u8], at: usize) -> usize {
    rom.u16(at as i32) as usize
}

fn pixels(rom: &[u8], at: usize) -> i32 {
    rom.u16(at as i32)
}

fn long(rom: &[u8], at: usize) -> usize {
    rom.u32(at as i32) as usize
}

/// Whether `at` can be a page's header: its map has a believable size and panel count.
fn is_header(rom: &[u8], at: usize) -> bool {
    if at < 0x200 || at & 1 != 0 || at + 0x40 > rom.len() {
        return false;
    }
    let map = long(rom, at);
    if map < 0x200 || map & 1 != 0 || map + 8 > rom.len() {
        return false;
    }
    let (columns, rows, panels) = (word(rom, map), word(rom, map + 2), word(rom, at + 20));
    (1..=256).contains(&columns) && (1..=256).contains(&rows) && (1..=MAX_PANELS).contains(&panels)
}

/// Where the cartridge keeps its six page pointers.
fn page_table(rom: &[u8]) -> Option<usize> {
    // A header lies well inside the cartridge: most places fail on the first byte.
    (0x200..rom.len().saturating_sub(PAGES * 4))
        .step_by(2)
        .find(|&at| rom[at] == 0 && (0..PAGES).all(|i| is_header(rom, long(rom, at + i * 4))))
}

fn things(rom: &[u8], record: usize) -> Vec<Thing> {
    let first = record + 16 + word(rom, record + 10) * 4;
    (0..word(rom, record + 12))
        .map(|i| {
            let at = first + i * 20;
            Thing { flags: pixels(rom, at) as u16, x: pixels(rom, at + 2), y: pixels(rom, at + 4), shape: pixels(rom, at + 8) }
        })
        .collect()
}

fn record(rom: &[u8], header: usize, panel: usize) -> usize {
    long(rom, header + 22 + panel * 4)
}

/// The shapes of the arrow across and of the iced tea, from the first panel of the first page.
fn shapes(rom: &[u8], table: usize) -> Option<(i32, i32)> {
    let first = things(rom, record(rom, long(rom, table), 0));
    let floor_y = first.last()?.y;
    let mut floor: Vec<&Thing> = first.iter().skip(1).filter(|t| t.y == floor_y).collect();
    if first.len() < 4 || floor.len() != 3 {
        return None;
    }
    floor.sort_by_key(|t| t.x);
    let [tea, knife, dynamite] = [floor[0].shape, floor[1].shape, floor[2].shape];
    // One table entry an item: the knife is one after the tea, the dynamite two before it.
    (knife - tea == 4 && tea - dynamite == 8).then_some((first[0].shape, tea))
}

/// How far a point is from a panel (0 inside it).
fn distance(p: &Panel, x: i32, y: i32) -> f64 {
    let dx = (p.left - x).max(0).max(x - p.right);
    let dy = (p.top - y).max(0).max(y - p.bottom);
    f64::from(dx).hypot(f64::from(dy))
}

fn page(rom: &[u8], header: usize, (across, tea): (i32, i32)) -> Page {
    let map = long(rom, header);
    let records: Vec<usize> = (0..word(rom, header + 20)).map(|i| record(rom, header, i)).collect();
    let mut panels: Vec<Panel> = records
        .iter()
        .enumerate()
        .map(|(i, &at)| Panel {
            index: i as i32,
            left: pixels(rom, at),
            top: pixels(rom, at + 2),
            right: pixels(rom, at + 4),
            bottom: pixels(rom, at + 6),
            exits: Vec::new(),
            items: Vec::new(),
        })
        .collect();
    for (i, &at) in records.iter().enumerate() {
        for thing in things(rom, at) {
            let step = thing.shape - (tea - 16);
            if step % 4 == 0 && ITEM_KINDS.contains(&(step / 4)) {
                let item = FloorItem { x: thing.x, y: thing.y, kind: step / 4, hidden: thing.flags & HIDDEN != 0 };
                panels[i].items.push(item);
                continue;
            }
            if thing.shape != across && thing.shape != across - 4 {
                continue;
            }
            // An arrow stands at the edge it leaves by; the panel beyond that edge is where it leads.
            let p = &panels[i];
            let way = match thing.shape == across {
                true if 2 * thing.x >= p.left + p.right => "right",
                true => "left",
                false => "down",
            };
            let (x, y) = match way {
                "right" => (p.right + 12, thing.y),
                "left" => (p.left - 12, thing.y),
                _ => (thing.x, p.bottom + 16),
            };
            let near = panels.iter().filter(|o| o.index != p.index).map(|o| (distance(o, x, y), o.index));
            let to = near.filter(|&(d, _)| d < 24.0).min_by(|a, b| a.0.total_cmp(&b.0)).map(|(_, index)| index);
            panels[i].exits.push(Exit { x: thing.x, y: thing.y, way, to });
        }
    }
    let list = long(rom, header + 12);
    let changes = (0..word(rom, list).min(32)).map(|i| (pixels(rom, list + 2 + i * 4), word(rom, list + 4 + i * 4))).collect();
    Page { width: pixels(rom, map) * 8, height: pixels(rom, map + 2) * 8, panels, changes }
}

/// The six pages, or none when the cartridge does not hold them in this form.
pub fn pages(rom: &[u8]) -> Vec<Page> {
    let Some(table) = page_table(rom) else { return Vec::new() };
    let Some(shapes) = shapes(rom, table) else { return Vec::new() };
    (0..PAGES).map(|i| page(rom, long(rom, table + i * 4), shapes)).collect()
}

/// The panels the hero must have been through to stand in `panel`: those on every way there from the page's first
/// panel. Where the page split and joined again, neither branch is named.
pub fn surely_visited(page: &Page, panel: i32) -> Vec<i32> {
    fn walk(page: &Page, at: i32, panel: i32, trail: &mut Vec<i32>, ways: &mut Vec<Vec<i32>>) {
        if ways.len() > 64 || trail.contains(&at) {
            return;
        }
        trail.push(at);
        if at == panel {
            ways.push(trail.clone());
        } else if let Some(p) = page.panels.get(at as usize) {
            for to in p.exits.iter().filter_map(|e| e.to) {
                walk(page, to, panel, trail, ways);
            }
        }
        trail.pop();
    }
    let mut ways = Vec::new();
    walk(page, 0, panel, &mut Vec::new(), &mut ways);
    let Some((first, rest)) = ways.split_first() else { return vec![panel] };
    first.iter().copied().filter(|p| rest.iter().all(|way| way.contains(p))).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_colour_change_holds_until_the_next_of_its_line() {
        let page = Page { changes: vec![(0, 3), (0, 0), (192, 1), (384, 2)], ..Page::default() };
        assert_eq!([page.palette(0, 383), page.palette(0, 384)], [Some(0), Some(2)]);
        assert_eq!([page.palette(1, 191), page.palette(1, 500)], [Some(3), Some(1)]);
    }
}
