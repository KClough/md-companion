// SPDX-License-Identifier: GPL-3.0-only
//! Widescreen: the game frames a 256 by 128 playfield with sprites on the left and the window on the right. The frame
//! moves out to the edges, the status window below goes to both corners, and the room goes on in between, from its
//! layout in work RAM and the far picture.

use crate::level::{at, foreground, ground_shown, room, scroll_at, settled, unlit, Place};
use crate::pieces::{side_pieces, Piece};
use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::renderer::{sh_index, tile_row};
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{front, is_dark, Layer, Line, Machine, Margins, Round, Scene, BLACK};

/// The cartridge's own table of its 140 areas, 36 bytes each: layouts, tiles, colours, limits.
pub const AREAS: i32 = 0x298f4;
/// Two words an area: what moves its far picture each frame, and what paints a new column of it.
const FAR_MOVES: i32 = 0x31ce;
/// Where the game's main loop goes on after it has waited for the picture: walking, talking, and leaving by a way on.
const WAITED: [u32; 4] = [0xe6a, 0x110e, 0x124e, 0x12dc];
/// Now and then the game has not finished its turn when the picture is due: the last picture stays for this many
/// frames, or its size would jump.
const LATE: i32 = 4;

/// How an area's far picture goes on past the sides.
#[derive(Clone, Copy, Default, PartialEq)]
pub enum Far {
    /// Painted a column at a time from the layout in work RAM; the rows above `top` never move.
    Map { top: i32 },
    /// The whole plane, 512 pixels round.
    #[default]
    Plane,
    /// One screen held four times over for its moving lights: stay on the copy being shown.
    Copies,
    /// A picture that ends at `end`; it goes on as its own reflection. A `still` one does so only on rows that do not
    /// move.
    Ends { end: i32, still: bool },
}

pub fn far_picture(rom: &[u8], id: i32) -> Far {
    let moves = rom.u16(FAR_MOVES + 4 * id);
    let paints = rom.u16(FAR_MOVES + 4 * id + 2);
    let whole = rom.u16(AREAS + 36 * id + 20) & 1 != 0;
    match moves {
        0x340e | 0x3938 | 0x3a12 => Far::Copies,
        0x39ec | 0x3b68 => Far::Ends { end: 384, still: false },
        0x3ad6 => Far::Ends { end: 256, still: true },
        0x33fe if !whole => Far::Ends { end: 256, still: false },
        _ if whole || paints == 0x44ea => Far::Plane,
        _ => Far::Map {
            top: match paints {
                0x44ac => 5,
                0x44da => 13,
                _ => 0,
            },
        },
    }
}

/// A place past the ends of a picture, folded back into it.
fn folded(x: i32, from: i32, to: i32) -> i32 {
    let width = to - from;
    let at = (x - from).rem_euclid(2 * width);
    from + if at < width { at } else { 2 * width - 1 - at }
}

/// One row of the last tile asked for.
#[derive(Default)]
struct Row {
    key: Option<(i32, i32)>,
    dots: [u8; 8],
}

impl Row {
    fn dot(&mut self, vdp: &Vdp, entry: i32, x: i32, y: i32) -> u8 {
        if self.key != Some((entry, y & 7)) {
            self.key = Some((entry, y & 7));
            self.dots = tile_row(&vdp.vram, entry, y & 7).to_le_bytes();
        }
        self.dots[(x & 7) as usize]
    }
}

#[derive(Default)]
pub struct Sides {
    /// The area the sides are drawn of.
    id: Option<i32>,
    /// Frames since the main loop last went on from its wait, and frames the last picture has been held.
    since_wait: i32,
    held: i32,
    far: Far,
    at: Place,
    pieces: Vec<Piece>,
    visible: bool,
    frames: u64,
}

impl Sides {
    fn look(&mut self, m: &Machine, asked: bool) {
        let now = if asked { room(m) } else { None };
        let playing = self.since_wait == 0;
        self.since_wait = self.since_wait.saturating_add(1);
        let late = now.is_some() && now == self.id && !playing && self.held < LATE && ground_shown(m, &self.at);
        self.held = if late { self.held + 1 } else { 0 };
        if late {
            return;
        }
        let last = self.id;
        self.id = now.filter(|_| playing && settled(m));
        if self.id.is_some() {
            self.at = at(m.ram);
            if !ground_shown(m, &self.at) {
                self.id = None;
            }
        }
        // Until the game's new list is ready for the video chip the old one is shown again, and so are the pieces.
        if let Some(id) = self.id.filter(|_| m.ram.u8(0xe1f0) & 8 != 0 || last != self.id) {
            self.far = far_picture(m.rom, id);
            self.at.x = self.at.ground + m.ram.s16(0xd8c4);
            self.at.y = m.ram.u16(0xdc48);
            self.pieces = side_pieces(m, id, &self.at);
        }
    }

    /// Columns `from` to `to` of line `y` of the room, `left` being the column of the console's first pixel.
    #[allow(clippy::too_many_arguments)]
    fn draw_room(&self, m: &Machine, y: i32, left: i32, from: i32, to: i32, line: &mut Line) {
        let (ram, vdp, at) = (m.ram, m.vdp, &self.at);
        let scroll = scroll_at(vdp, y);
        let camera = at.ground + 32 - vdp.vram[..].s16(scroll);
        let back = vdp.vram[..].s16(scroll + 2);
        let limits = 8 * ram.u16(0xe246)..256 + 8 * ram.u16(0xe242);
        let shift = ram.u16(0xe27a);
        let cy = ((y + i32::from(vdp.vsram[0])) & 511) >> 3;
        let fy = y + i32::from(vdp.vsram[0]);
        let by = (y + i32::from(vdp.vsram[1])) & 511;
        let row = by >> 3;
        let dark = unlit(ram);
        let backdrop = vdp.reg[7] & 0x3f;
        // Lights are drawn with the video chip's shadow and highlight.
        let shades = vdp.reg[12] & 8 != 0;
        let fixed = matches!(self.far, Far::Map { top } if row < top);
        let ends = match self.far {
            Far::Ends { end, still } if !still || back == 32 => Some(end),
            _ => None,
        };
        let painted = 8 * (ram.u16(0xe246) >> 1)..8 * ((ram.u16(0xe242) >> 1) + 32);
        let room_y = y - 32 + at.y;
        let active: Vec<&Piece> = self.pieces.iter().filter(|p| (p.y..p.y + p.height).contains(&room_y)).collect();
        let (mut fore, mut distant) = (Row::default(), Row::default());
        for i in from..to {
            let screen = i - left - 32;
            let x = screen + camera;
            if !limits.contains(&x) {
                line.dots[i as usize] = BLACK;
                continue;
            }
            let a = if dark { 0 } else { foreground(ram, x >> 3, cy, shift) };
            let (bx, b) = match self.far {
                // Only one screen of the distant sky was painted.
                Far::Map { .. } => {
                    let bx = if fixed {
                        folded(screen, 0, 256)
                    } else {
                        folded(screen + at.distance + 32 - back, painted.start, painted.end)
                    };
                    (bx, ram.u16(0x2802 + (row & 15) * 256 + ((bx >> 3) & 127) * 2) & 0xf9ff)
                }
                _ => {
                    let shown = if self.far == Far::Copies { screen & 255 } else { screen };
                    let bx = 32 + shown - back;
                    let bx = ends.map_or(bx, |end| folded(bx, 0, end));
                    (bx, vdp.vram[..].u16(0xe000 + (row & 63) * 128 + ((bx >> 3) & 63) * 2))
                }
            };
            let plane_a = if a != 0 { fore.dot(vdp, a, x, fy) } else { 0 };
            let plane_b = distant.dot(vdp, b, bx, by);
            let mut sprite = 0;
            for piece in &active {
                // The console draws people from the newest camera, a little ahead of the ground.
                let mut dx = screen + at.x - piece.x;
                let mut dy = room_y - piece.y;
                if dx < 0 || dx >= piece.width {
                    continue;
                }
                if piece.tile & 0x800 != 0 {
                    dx = piece.width - 1 - dx;
                }
                if piece.tile & 0x1000 != 0 {
                    dy = piece.height - 1 - dy;
                }
                let tile = (piece.tile + (dx >> 3) * (piece.height >> 3) + (dy >> 3)) & 0x7ff;
                // The attribute's palette and priority, without its flips.
                let dot = tile_row(&vdp.vram, tile | piece.tile & 0xe000, dy & 7).to_le_bytes()[(dx & 7) as usize];
                if dot & 0x0f != 0 {
                    sprite = dot;
                    break;
                }
            }
            line.dots[i as usize] = if shades {
                sh_index(sprite, plane_a, plane_b, i32::from(backdrop)) as u8
            } else {
                front(sprite, plane_a, plane_b).unwrap_or(backdrop)
            };
        }
    }
}

impl Scene for Sides {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        let asked = round.asked;
        self.look(m, asked.width > 320);
        self.frames += 1;
        self.id?;
        let extra = asked.width - 320;
        Some(Margins { left: extra >> 1, right: extra - (extra >> 1), top: 0, bottom: 0 })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        self.visible = self.id.is_some() && !is_dark(m.vdp);
        round.layers = [Layer::at(0, 0); 2];
        self.visible
    }

    /// The columns outside the console's picture are all drawn by `line`.
    fn cells(&mut self, _m: &Machine, _round: &Round, _layer: usize, _x: i32, _y: i32, _row: &mut [i32]) {}

    fn lines(&self, _m: &Machine) -> Option<u64> {
        // The people move though the chip's state may not change.
        Some(self.frames)
    }

    fn line(&mut self, m: &Machine, round: &Round, y: i32, line: &mut Line) {
        let (left, width) = (round.margins.left, line.dots.len() as i32);
        let inset = ((width - round.asked.seen_width.min(width) + 1) / 2).max(0);
        if !self.visible || inset >= left {
            return;
        }
        let edges = round.asked.displays_at_edges;
        let (middle, end) = (left as usize, width as usize);
        let inset_at = inset as usize;
        let sides = |dots: &mut [u8]| {
            dots[..middle].fill(BLACK);
            dots[middle + 320..].fill(BLACK);
        };
        if y >= 176 {
            sides(line.dots);
            if edges {
                line.dots.copy_within(middle..middle + 208, inset_at);
                line.dots.copy_within(middle + 208..middle + 320, end - inset_at - 112);
                line.dots[inset_at + 208..end - inset_at - 112].fill(BLACK);
            }
            return;
        }
        if y < 16 {
            return sides(line.dots);
        }
        line.dots[..inset_at].fill(BLACK);
        line.dots[end - inset_at..].fill(BLACK);
        line.dots.copy_within(middle..middle + 32, inset_at);
        line.dots.copy_within(middle + 288..middle + 320, end - inset_at - 32);
        if !(32..160).contains(&y) {
            // The frame goes on: its pattern repeats every 32 pixels, mirrored from the right.
            for i in inset_at + 32..middle + 32 {
                line.dots[i] = line.dots[middle + 32 + (i & 31)];
                line.dots[end - 1 - i] = line.dots[middle + 287 - (i & 31)];
            }
            return;
        }
        self.draw_room(m, y, left, inset + 32, left + 32, line);
        self.draw_room(m, y, left, left + 288, width - inset - 32, line);
    }

    fn power_on(&mut self, _mem: &Mem, watches: &mut Watches) {
        *self = Sides::default();
        WAITED.iter().for_each(|&at| watches.code(at));
    }

    fn reached(&mut self, _cpu: &M68k, _board: &Board) {
        self.since_wait = 0;
    }
}
