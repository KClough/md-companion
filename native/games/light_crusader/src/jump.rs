// SPDX-License-Identifier: GPL-3.0-only
//! The heights of the room, and where a jump will end: when, how high the ground is there, and what David could reach.

use crate::status::{HERO, HERO_X, HERO_Y};
use mdpages::say;
use shared::Bytes;

/// The room's floor, a byte for each cell of 16 by 16 pixels, at the start of work RAM: its height in pixels in the upper
/// five bits, 0 for a pit and `WALL` for a wall.
pub const CELLS: i32 = 40;
pub const WALL: i32 = 0xf0;

/// The things in the room: how many, and four bytes for each, whose last two are its address.
const THINGS: i32 = 0xcb92;
const THING_LIST: i32 = 0xcc00;

/// David's record. Places and speeds are pixels in the high word and parts of one in the low word.
const FLAGS: i32 = 0xd026;
const DOING: i32 = 0xd028;
const SWIMMING: i32 = 0x14;
const HERO_Z: i32 = 0xd032;
/// Half his width each way, and the height of his middle above his feet.
const HALF_X: i32 = 0xd042;
const HALF_Y: i32 = 0xd044;
const FOOT: i32 = 0xd046;
const SPEED_X: i32 = 0xd048;
const SPEED_Y: i32 = 0xd04c;
const SPEED_Z: i32 = 0xd050;

const GRAVITY: i32 = 0xeb40;
const USUAL_GRAVITY: i32 = 0x2000;
const FASTEST_FALL: i32 = -0x70000;
/// Bit 3: he jumps high.
const CONDITION: i32 = 0xf030;
/// The longest jump worked out, in frames.
const LONGEST: i32 = 180;

/// How high a jump goes, in pixels.
const REACH: i32 = 37;
const HIGH_REACH: i32 = 96;

pub fn reach(high: bool) -> i32 {
    if high { HIGH_REACH } else { REACH }
}

/// Cells on each side of David's in the small plan, and the plan's width.
const NEAR: i32 = 4;
pub const NEAR_WIDE: i32 = NEAR * 2 + 1;

#[derive(Clone, Debug, PartialEq)]
pub struct JumpView {
    pub airborne: bool,
    pub swimming: bool,
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub foot_offset: i32,
    pub floor_under: i32,
    pub height_above: i32,
    pub vz: f64,
    pub high_jump: bool,
    pub landing_frames: i32,
    pub landing_x: i32,
    pub landing_y: i32,
    pub landing_floor: i32,
    /// The floor there less the floor under him now.
    pub landing_delta: i32,
    pub landing_pit: bool,
    pub hit_wall: bool,
    /// The floor round David, row by row, things that can be stood on included.
    pub grid_size: i32,
    pub grid: Vec<i32>,
    /// David's place in the cell in the middle.
    pub hero_sub_x: f64,
    pub hero_sub_y: f64,
    /// Where he lands in that plan, in cells.
    pub land_rel_x: f64,
    pub land_rel_y: f64,
}
say::fields!(JumpView {
    airborne, swimming, x, y, z, foot_offset, floor_under, height_above, vz, high_jump, landing_frames, landing_x, landing_y,
    landing_floor, landing_delta, landing_pit, hit_wall, grid_size, grid, hero_sub_x, hero_sub_y, land_rel_x, land_rel_y
});

/// The highest ground under a footprint, as the game's own routine finds it ($005106 in the US release).
fn terrain(ram: &[u8], x: i32, y: i32, [hx, hy]: [i32; 2]) -> i32 {
    let span = |at: i32, half: i32| (at - half) >> 4..=((at - half) >> 4) + ((((at - half) & 15) + (half << 1)) >> 4);
    let inside = |n: &i32| (0..CELLS).contains(n);
    let heights = span(y, hy).filter(inside).flat_map(|cy| span(x, hx).filter(inside).map(move |cx| ram.u8(cy * CELLS + cx) & 0xf8));
    heights.max().unwrap_or(0)
}

/// Something that can be stood on: its middle, half its size, and its top.
struct Solid {
    at: [i32; 3],
    half: [i32; 3],
    top: i32,
}

fn solids(ram: &[u8]) -> Vec<Solid> {
    let count = ram.u16(THINGS);
    if count >= 128 {
        return Vec::new();
    }
    let places = (0..count).map(|i| ram.u16(THING_LIST + i * 4 + 2)).filter(|at| *at != HERO && (0xd000..=0xe800).contains(at));
    let solid = |at: i32| {
        // Things to pick up are touched, not stood on; a doorway's own space (bit 1 without 5) lets David in.
        let how = ram.u8(at + 0x20);
        let stands = how & 0x80 != 0 && how & 0x22 != 2 && ram.u16(at + 6) & 0x100 == 0;
        let words = |from: i32, step: i32| std::array::from_fn(|i| ram.u16(at + from + step * i as i32));
        let (at, half): ([i32; 3], [i32; 3]) = (words(0x0a, 4), words(0x22, 2));
        stands.then_some(Solid { at, half, top: at[2] + half[2] })
    };
    places.filter_map(solid).collect()
}

/// The floor's height under a place, ground or thing. A thing higher than the feet does not carry.
fn floor(ram: &[u8], x: i32, y: i32, half: [i32; 2], feet: i32) -> i32 {
    let under = |s: &Solid| (s.at[0] - x).abs() <= s.half[0] + half[0] && (s.at[1] - y).abs() <= s.half[1] + half[1] && feet + 4 >= s.top;
    solids(ram).iter().filter(|s| under(s)).map(|s| s.top).max().unwrap_or(0).max(terrain(ram, x, y, half))
}

/// The cells of the room David is in: what he could reach if height did not matter. The grid also holds plain heights
/// outside the room's walls, where nobody can go.
fn inside_room(ram: &[u8]) -> Vec<bool> {
    let mut inside = vec![false; (CELLS * CELLS) as usize];
    let start = (ram.u16(HERO_Y) >> 4) * CELLS + (ram.u16(HERO_X) >> 4);
    if start >= CELLS * CELLS {
        return inside;
    }
    inside[start as usize] = true;
    let mut next = vec![start];
    while let Some(at) = next.pop() {
        let x = at % CELLS;
        for to in [if x > 0 { at - 1 } else { -1 }, if x < CELLS - 1 { at + 1 } else { -1 }, at - CELLS, at + CELLS] {
            if !(0..CELLS * CELLS).contains(&to) || inside[to as usize] || ram.u8(to) & 0xf8 >= WALL {
                continue;
            }
            inside[to as usize] = true;
            next.push(to);
        }
    }
    inside
}

/// A window of the room's heights with the things to stand on.
fn heights(ram: &[u8], left: i32, top_row: i32, size: i32) -> Vec<i32> {
    let inside = inside_room(ram);
    let cell = |n: i32| {
        let (x, y) = (left + n % size, top_row + n / size);
        let known = (0..CELLS).contains(&x) && (0..CELLS).contains(&y) && inside[(y * CELLS + x) as usize];
        if known { ram.u8(y * CELLS + x) & 0xf8 } else { WALL }
    };
    let mut grid: Vec<i32> = (0..size * size).map(cell).collect();
    let (x, y, foot) = (ram.u16(HERO_X), ram.u16(HERO_Y), ram.u16(FOOT));
    let under = floor(ram, x, y, [ram.u16(HALF_X), ram.u16(HALF_Y)], ram.u16(HERO_Z) - foot);
    let highest = under + reach(ram.u8(CONDITION) & 8 != 0);
    // Lowest first, so that a stack counts from what it stands on.
    let mut things = solids(ram);
    things.sort_by_key(|s| s.top);
    for Solid { at, half, top } in things {
        let span = |i: usize, first: i32| (((at[i] - half[i]) >> 4) - first).max(0)..=(((at[i] + half[i]) >> 4) - first).min(size - 1);
        for y in span(1, top_row) {
            for x in span(0, left) {
                let cell = &mut grid[(y * size + x) as usize];
                // Out of reach with room for David beneath: what counts is the floor below it.
                if top > highest && at[2] - half[2] >= *cell + 2 * foot {
                    continue;
                }
                if *cell < WALL {
                    *cell = (*cell).max(top);
                }
            }
        }
    }
    // A thing may reach over David's cell without carrying him, as when he stands below a ledge.
    let (col, row) = ((x >> 4) - left, (y >> 4) - top_row);
    if (0..size).contains(&col) && (0..size).contains(&row) {
        grid[(row * size + col) as usize] = under;
    }
    grid
}

/// The whole room, `CELLS` by `CELLS`.
pub fn room_map(ram: &[u8]) -> Vec<i32> {
    heights(ram, 0, 0, CELLS)
}

struct Landing {
    frames: i32,
    x: i32,
    y: i32,
    floor: i32,
    hit_wall: bool,
}

/// Follows a jump in the game's own order: speed, the ground under the next step, then every thing that David overlaps.
fn landing(ram: &[u8], half: [i32; 2], foot: i32) -> Landing {
    let long = |at: i32| ram.u32(at) as i32;
    let (mut x, mut y, mut z) = (long(HERO_X), long(HERO_Y), long(HERO_Z));
    let (mut vx, mut vy, mut vz) = (long(SPEED_X), long(SPEED_Y), long(SPEED_Z));
    let gravity = Some(long(GRAVITY)).filter(|g| (1..0x40000).contains(g)).unwrap_or(USUAL_GRAVITY);
    let things = solids(ram);
    let mut hit_wall = false;
    let mut frames = 0;
    loop {
        frames += 1;
        vz = (vz - gravity).max(FASTEST_FALL);
        z = z.wrapping_add(vz);
        let pz = z >> 16;
        let over = |x: i32, y: i32| terrain(ram, x >> 16, y >> 16, half) + foot - pz;
        let (to_x, to_y) = (x.wrapping_add(vx), y.wrapping_add(vy));
        if over(to_x, to_y) <= 4 {
            (x, y) = (to_x, to_y);
        } else if vx != 0 && over(to_x, y) <= 4 {
            (x, vy) = (to_x, 0);
        } else if vy != 0 && over(x, to_y) <= 4 {
            (y, vx) = (to_y, 0);
        } else {
            (vx, vy, hit_wall) = (0, 0, true);
        }
        let mut floor = terrain(ram, x >> 16, y >> 16, half);
        // On the way up too: a ledge just above his feet takes him.
        let mut landed = pz <= floor + foot;
        if !landed {
            let at = [x >> 16, y >> 16, pz];
            for t in &things {
                // How far each axis overlaps; the least one decides where David is put ($004F78 in the US release).
                let [ox, oy, oz] = std::array::from_fn(|i| t.half[i] + [half[0], half[1], foot][i] - (at[i] - t.at[i]).abs());
                if ox < 0 || oy <= 0 || oz < 0 {
                    continue;
                }
                let out = |i: usize, by: i32| if at[i] < t.at[i] { -by << 16 } else { by << 16 };
                if oz < ox && oz <= oy {
                    if at[2] > t.at[2] {
                        (floor, landed) = (t.top, true);
                        break;
                    }
                    z = z.wrapping_sub(oz << 16);
                    vz = vz.min(0);
                } else if oy < ox {
                    y = y.wrapping_add(out(1, oy));
                } else {
                    x = x.wrapping_add(out(0, ox));
                }
            }
        }
        if landed || frames == LONGEST {
            return Landing { frames, x: x >> 16, y: y >> 16, floor, hit_wall };
        }
    }
}

impl JumpView {
    pub fn read(ram: &[u8]) -> JumpView {
        let swimming = ram.u16(DOING) == SWIMMING;
        let airborne = ram.u16(FLAGS) & 0x800 == 0 && !swimming;
        let half = [HALF_X, HALF_Y].map(|at| Some(ram.u16(at)).filter(|&n| n != 0).unwrap_or(8));
        let foot = ram.u16(FOOT);
        let [x, y, z] = [HERO_X, HERO_Y, HERO_Z].map(|at| ram.s16(at));
        let under = floor(ram, x, y, half, z - foot);
        let (left, top) = ((x >> 4) - NEAR, (y >> 4) - NEAR);
        let land = if airborne { landing(ram, half, foot) } else { Landing { frames: 0, x, y, floor: under, hit_wall: false } };
        let part = |n: i32| f64::from(n) / 16.0;
        JumpView {
            airborne,
            swimming,
            x,
            y,
            z,
            foot_offset: foot,
            floor_under: under,
            height_above: if airborne { (z - under - foot).max(0) } else { 0 },
            vz: (f64::from(ram.u32(SPEED_Z) as i32) / 65536.0 * 100.0 + 0.5).floor() / 100.0,
            high_jump: ram.u8(CONDITION) & 8 != 0,
            landing_frames: land.frames,
            landing_x: land.x,
            landing_y: land.y,
            landing_floor: land.floor,
            landing_delta: land.floor - under,
            landing_pit: airborne && land.floor == 0,
            hit_wall: land.hit_wall,
            grid_size: NEAR_WIDE,
            grid: heights(ram, left, top, NEAR_WIDE),
            hero_sub_x: part(x & 15),
            hero_sub_y: part(y & 15),
            land_rel_x: part(land.x - (left << 4)),
            land_rel_y: part(land.y - (top << 4)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_jump_ends_on_the_ground_ahead() {
        let mut ram = vec![0u8; 0x10000];
        // Ground 32 high, a step of 48 from column 12 on, walls round it.
        for n in 0..1600usize {
            let (x, y) = (n % 40, n / 40);
            ram[n] = if x == 0 || y == 0 || x == 39 || y == 39 { 0xf0 } else if x < 12 { 32 } else { 48 };
        }
        let mut word = |at: i32, n: i32| ram[at as usize..][..2].copy_from_slice(&(n as u16).to_be_bytes());
        for (at, n) in [(HERO_X, 170), (HERO_Y, 200), (HERO_Z, 53), (HALF_X, 8), (HALF_Y, 8), (FOOT, 21), (SPEED_X, 1), (SPEED_Z, 3)] {
            word(at, n);
        }
        let v = JumpView::read(&ram);
        assert!(v.airborne && !v.hit_wall && !v.landing_pit);
        assert_eq!((v.floor_under, v.landing_floor, v.landing_delta), (32, 48, 16));
        assert_eq!((v.landing_y, v.landing_x - v.x), (200, v.landing_frames));
        assert_eq!((v.grid.len(), v.grid[40], v.grid[44]), (81, 32, 48));
        // Outside the walls nothing is reached.
        assert_eq!(room_map(&ram)[0], WALL);
    }
}
