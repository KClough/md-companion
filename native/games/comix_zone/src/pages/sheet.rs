// SPDX-License-Identifier: GPL-3.0-only
//! The comic page as one picture: the paper, every panel's frame where the cartridge puts it, the panels the hero has
//! been through drawn in with what the game showed there, the ways on as arrows and the items that lie ahead.

use crate::art::PanelArt;
use crate::comic::{Page, Panel};
use mdpages::ui::Colour;
use std::collections::BTreeMap;

/// The paper round the panels, in pixels.
pub const MARGIN: i32 = 12;

pub const DESK: Colour = [26, 24, 38, 255];
pub const PAPER: Colour = [238, 230, 208, 255];
const PENCIL: Colour = [150, 142, 124, 255];
const SKETCH: Colour = [222, 213, 190, 255];
pub const INK: Colour = [16, 14, 20, 255];
pub const YELLOW: Colour = [255, 216, 0, 255];
pub const HERO: Colour = [236, 52, 40, 255];
pub const WHITE: Colour = [255, 255, 255, 255];
pub const ITEM: Colour = [0, 190, 214, 255];

pub struct Sheet {
    pub width: i32,
    pub height: i32,
    pub dots: Vec<Colour>,
}

impl Sheet {
    fn dot(&mut self, x: i32, y: i32, colour: Colour, alpha: f32) {
        if x < 0 || y < 0 || x >= self.width || y >= self.height {
            return;
        }
        let dot = &mut self.dots[(y * self.width + x) as usize];
        for (old, new) in dot.iter_mut().zip(colour).take(3) {
            *old = (f32::from(*old) * (1.0 - alpha) + f32::from(new) * alpha).round() as u8;
        }
    }

    fn fill(&mut self, [x0, y0, x1, y1]: [i32; 4], colour: Colour, alpha: f32) {
        for y in y0.max(0)..y1.min(self.height) {
            for x in x0.max(0)..x1.min(self.width) {
                self.dot(x, y, colour, alpha);
            }
        }
    }

    /// A frame `thick` pixels wide, inside the rectangle.
    fn frame(&mut self, [x0, y0, x1, y1]: [i32; 4], thick: i32, colour: Colour) {
        self.fill([x0, y0, x1, y0 + thick], colour, 1.0);
        self.fill([x0, y1 - thick, x1, y1], colour, 1.0);
        self.fill([x0, y0 + thick, x0 + thick, y1 - thick], colour, 1.0);
        self.fill([x1 - thick, y0 + thick, x1, y1 - thick], colour, 1.0);
    }

    /// Fills the dots within `r` of `(cx, cy)` each way that `inside` takes, told by their offsets from there.
    fn shape(&mut self, (cx, cy): (i32, i32), r: i32, colour: Colour, inside: impl Fn(f32, f32) -> bool) {
        for y in cy - r..=cy + r {
            for x in cx - r..=cx + r {
                if inside((x - cx) as f32 + 0.5, (y - cy) as f32 + 0.5) {
                    self.dot(x, y, colour, 1.0);
                }
            }
        }
    }

    fn diamond(&mut self, at: (i32, i32), r: i32, colour: Colour) {
        self.shape(at, r, colour, |x, y| x.abs() + y.abs() <= r as f32);
    }

    /// An arrow head pointing `way`, its tip `r` from the middle.
    fn arrow(&mut self, at: (i32, i32), r: i32, way: &str, colour: Colour) {
        let r_f = r as f32;
        self.shape(at, r, colour, |x, y| {
            let (along, across) = match way {
                "right" => (x, y),
                "left" => (-x, y),
                _ => (y, x),
            };
            along >= -r_f && along <= r_f && across.abs() <= (r_f - along) * 0.75
        });
    }
}

/// The panel that frames the same place as this one and comes before it: the last page keeps its last room twice.
fn twin<'a>(page: &'a Page, panel: &Panel) -> Option<&'a Panel> {
    page.panels.iter().find(|o| {
        o.index < panel.index
            && panel.left >= o.left - 8
            && panel.right <= o.right + 8
            && ((panel.top >= o.top - 8 && panel.bottom <= o.bottom + 8)
                || (o.top >= panel.top - 8 && o.bottom <= panel.bottom + 8))
    })
}

/// The panels to draw: each place once, the record the hero is in before its twin.
fn frames(page: &Page, here: i32) -> impl Iterator<Item = &Panel> {
    let current = page.panels.get(here as usize);
    page.panels.iter().filter(move |p| {
        p.index == here || (twin(page, p).is_none() && !current.is_some_and(|c| twin(page, c).is_some_and(|t| t.index == p.index)))
    })
}

/// Where an item's mark stands: a little above the item's feet, and always inside the frame it belongs to.
pub fn mark_spot(frame: &Panel, x: i32, y: i32) -> (i32, i32) {
    (x.min(frame.right - 8).max(frame.left + 8), (y - 6).min(frame.bottom - 8).max(frame.top + 8))
}

pub fn draw(page: &Page, here: i32, trail: &[i32], art: &BTreeMap<i32, PanelArt>) -> Sheet {
    let (width, height) = (page.width + MARGIN * 2, page.height + MARGIN * 2);
    let mut sheet = Sheet { width, height, dots: vec![DESK; (width * height) as usize] };
    // The sheet of paper, with a shadow at its right and lower edge.
    sheet.fill([8, 8, width - 2, height - 2], INK, 0.6);
    sheet.fill([4, 4, width - 6, height - 6], PAPER, 1.0);
    let reached = |p: &Panel| p.index == here || trail.contains(&p.index);
    let outer = |p: &Panel, by: i32| [p.left + MARGIN - by, p.top + MARGIN - by, p.right + MARGIN + by, p.bottom + MARGIN + by];
    for panel in frames(page, here) {
        if !reached(panel) {
            // Not reached yet: a pencilled frame on bare paper.
            sheet.fill(outer(panel, -4), SKETCH, 1.0);
            sheet.frame(outer(panel, -3), 1, PENCIL);
            continue;
        }
        sheet.fill(outer(panel, -3), WHITE, 1.0);
        if let Some(art) = art.get(&panel.index) {
            for y in 0..art.height * 8 {
                for x in 0..art.width * 8 {
                    if let Some(colour) = art.dot(x, y) {
                        sheet.dot(panel.left + MARGIN + x as i32, panel.top + MARGIN + y as i32, colour, 1.0);
                    }
                }
            }
            // A panel left behind steps back, so that the one in play stands out.
            if panel.index != here {
                sheet.fill(outer(panel, 0), PAPER, 0.35);
            }
        }
        sheet.frame(outer(panel, 0), 3, INK);
    }
    // The frame in play, in the yellow of the game's own arrows.
    if let Some(current) = page.panels.get(here as usize) {
        sheet.frame(outer(current, 4), 4, YELLOW);
        sheet.frame(outer(current, 6), 2, INK);
    }
    for panel in frames(page, here) {
        let seen = reached(panel);
        for exit in &panel.exits {
            // The arrow stands on the frame's edge, where the game shows its own.
            let x = match exit.way {
                "right" => panel.right,
                "left" => panel.left,
                _ => exit.x,
            };
            let y = if exit.way == "down" { panel.bottom } else { exit.y };
            let at = (x.min(page.width - 10).max(10) + MARGIN, y.min(page.height - 10) + MARGIN);
            sheet.arrow(at, if seen { 15 } else { 11 }, exit.way, INK);
            sheet.arrow(at, if seen { 11 } else { 8 }, exit.way, if seen { YELLOW } else { PENCIL });
        }
        if seen {
            continue;
        }
        for item in &panel.items {
            // In plain sight a full mark, hidden by the game a hollow one.
            let (x, y) = mark_spot(panel, item.x, item.y);
            sheet.diamond((x + MARGIN, y + MARGIN), 7, INK);
            sheet.diamond((x + MARGIN, y + MARGIN), 4, if item.hidden { SKETCH } else { ITEM });
        }
    }
    sheet
}
