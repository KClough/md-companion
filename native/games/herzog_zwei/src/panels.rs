// SPDX-License-Identifier: GPL-3.0-only
//! Herzog Zwei's battle, read from work RAM for the pages.
//!
//! Every address and record layout comes from the public hz-engine port's symbol file (hz.sym, made from a disassembly of
//! this US/Europe ROM) and its record notes (game.h); each one used here was checked on the running game.

use shared::Bytes;

/// v_mech1, v_mech2: the two players' mechs, $100 bytes each (player 1 is the player).
pub const MECHS: [i32; 2] = [0x8b94, 0x8c94];
/// v_units1, v_units2: each side's 50 unit records of $50 bytes.
pub const UNIT_LISTS: [i32; 2] = [0x8d94, 0x9d34];
pub const UNIT_SIZE: i32 = 0x50;
pub const SIDE_UNITS: i32 = 50;
/// v_outposts: 16 records of 8 bytes, then v_hq: player 1's HQ, then player 2's.
pub const POSTS: i32 = 0x89b4;
pub const POST_SIZE: i32 = 8;
pub const OUTPOSTS: i32 = 16;
/// v_camera1: the top left of player 1's view in world pixels (x, then y).
pub const CAMERA: i32 = 0x8a66;
/// The one-player view under the 32-pixel status strip (mech_screen_y counts the strip).
pub const VIEW: [i32; 2] = [320, 192];
/// v_map: the battlefield (0-7).
pub const MAP_NUMBER: i32 = 0xf926;
/// v_unpack_buf in play: the map's layout, 64 x 64 words (low 9 bits a block, bits 10-13 an outpost's index).
pub const LAYOUT: i32 = 0x5000;
/// v_map_blocks: 4 x 4 name-table words a block.
const BLOCKS: i32 = 0x0000;
/// v_game_type: negative in the attract demo.
const GAME_TYPE: i32 = 0xf924;

/// The map: 64 x 64 squares of 32 pixels.
pub const SQUARES: i32 = 64;
pub const SQUARE_PIXELS: i32 = 32;
pub const WORLD: i32 = SQUARES * SQUARE_PIXELS;

// Mech and unit records (hz.sym, game.h).
pub const FLAGS: i32 = 0x00;
const TYPE: i32 = 0x01;
const ORDER: i32 = 0x02;
const HP: i32 = 0x0a;
pub const X: i32 = 0x10;
pub const Y: i32 = 0x12;
const MISSILES: i32 = 0x18;
const AMMO: i32 = 0x19;
const FUEL: i32 = 0x1a;
pub const FORM: i32 = 0x2c;
pub const MENU_TYPE: i32 = 0x4a;
pub const MENU_ORDER: i32 = 0x4c;
pub const PROD_STATE: i32 = 0x4f;
pub const MONEY: i32 = 0x54;
const PROD_TYPE: i32 = 0x5e;
const PROD_ORDER: i32 = 0x5f;
/// Frames until a unit being built is ready.
const PROD_LEFT: i32 = 0x60;
/// Frames left of the game's own warning that this side's HQ is being shot at.
const HQ_ALARM: i32 = 0x6c;

// Bits of the flags (game.h MECH_* and UNIT_*).
const ACTIVE: i32 = 0x80;
pub const MENU_OPEN: i32 = 0x40;
pub const DESTROYED: i32 = 0x20;
const TEAM2: i32 = 0x10;
const CARRIED: i32 = 0x08;
// Flags of a base (game.h POST_*): used, an HQ, owned, player 2's.
const POST_USED: i32 = 0x80;
const POST_HQ: i32 = 0x40;
const POST_OWNED: i32 = 0x02;
const POST_TEAM2: i32 = 0x01;

/// The game's own maxima (the port's hud.c).
pub const MAX_ARMOUR: i32 = 256;
pub const MAX_AMMO: i32 = 96;
pub const MAX_FUEL: i32 = 1556;
pub const MAX_HQ: i32 = 1024;
/// The money word is a tenth of what the game shows: 1052 in RAM is "10520G" on the order menu.
pub const MONEY_SHOWN: i32 = 10;

/// Unit types by the game's own model codes, as the port's game.h names them.
pub const UNIT_NAMES: [(i32, &str); 8] =
    [(0, "AMR-51D"), (1, "TAX-52"), (2, "SAM-42"), (3, "ST-57U"), (4, "SUPPLY"), (5, "GRM-34A"), (8, "INFANTRY"), (9, "FWA")];
/// The orders the menu sells, in plain words from the port's game.h.
const ORDER_NAMES: [(i32, &str); 7] = [
    (1, "Stand and aim"),
    (2, "Patrol"),
    (3, "Take outposts"),
    (5, "Guard"),
    (9, "Capture"),
    (10, "Attack HQ"),
    (15, "Supply"),
];

pub fn unit_name(kind: i32) -> String {
    UNIT_NAMES.iter().find(|n| n.0 == kind).map_or_else(|| format!("type {kind}"), |n| n.1.into())
}

pub fn order_name(order: i32) -> String {
    ORDER_NAMES.iter().find(|n| n.0 == order).map_or_else(|| format!("order {order}"), |n| n.1.into())
}

/// The outpost block in the layout (Map_ScanOutposts): its index in bits 10-13.
const OUTPOST_BLOCK: i32 = 0xa5;

/// A battle is on: player 1's mech record is in use and the layout buffer holds the map the outpost records name (each
/// outpost's square is the outpost block with its own index). The title and option screens unpack their pictures into the
/// same buffer, so this fails there.
pub fn in_battle(ram: &[u8]) -> bool {
    if ram.u8(MECHS[0] + FLAGS) & ACTIVE == 0 {
        return false;
    }
    let mut outposts = 0;
    for i in 0..OUTPOSTS {
        let at = POSTS + i * POST_SIZE;
        if ram.u8(at) & POST_USED == 0 {
            continue;
        }
        let (x, y) = (ram.u16(at + 4), ram.u16(at + 6));
        if x >= WORLD || y >= WORLD {
            return false;
        }
        let square = ram.u16(LAYOUT + ((y >> 5) * SQUARES + (x >> 5)) * 2);
        if square & 0x1ff != OUTPOST_BLOCK || square >> 10 & 15 != i {
            return false;
        }
        outposts += 1;
    }
    outposts > 0
}

/// The name-table word of cell (x, y) of the map (0-255 each), through its block, as the game draws it
/// (Map_DrawBlockRect): palette line 0, no priority, the game's own mask, which also drops its flag in bit 13.
pub fn map_cell(ram: &[u8], x: i32, y: i32) -> i32 {
    let block = ram.u16(LAYOUT + ((y >> 2 & 63) * SQUARES + (x >> 2 & 63)) * 2) & 0x1ff;
    ram.u16(BLOCKS + block * 32 + ((y & 3) * 4 + (x & 3)) * 2) & 0x19ff
}

#[derive(Clone, Copy, PartialEq)]
pub struct UnitOrder {
    pub r#type: i32,
    pub order: i32,
}
say::fields!(UnitOrder { r#type, order });

#[derive(Clone)]
pub struct Named {
    pub r#type: String,
    pub order: String,
}
say::fields!(Named { r#type, order });

pub struct SideView {
    /// Of `MAX_ARMOUR`; 0 while destroyed.
    pub armour: i32,
    pub ammo: i32,
    pub fuel: i32,
    /// As the game shows it (G).
    pub money: i32,
    /// "robot" or "jet".
    pub form: &'static str,
    pub destroyed: bool,
    pub hq: i32,
    /// Outposts held, not counting the HQ.
    pub bases: usize,
    pub units: usize,
    /// "none", "building", "ready" or "short".
    pub production: &'static str,
    /// The unit on order and its order, for anything but "none".
    pub building: Option<Named>,
    /// Seconds until a unit being built is ready, 0 otherwise.
    pub seconds: i32,
    /// The last unit ordered; kept after it is collected; None before the first.
    pub last: Option<UnitOrder>,
    /// The mech's place in world pixels.
    pub x: i32,
    pub y: i32,
}
say::fields!(SideView { armour, ammo, fuel, money, form, destroyed, hq, bases, units, production, building, seconds, last, x, y });

pub struct Post {
    pub x: i32,
    pub y: i32,
    pub hq: bool,
    /// 0 nobody's, 1 player 1's, 2 player 2's.
    pub owner: usize,
    /// Men of either side in an outpost: the fourth takes it, and each of one side throws one of the other out.
    pub men: [i32; 2],
    /// The player's, and the other side is at it: its men are in, its units near, or the HQ is being shot at.
    pub attacked: bool,
}
say::fields!(Post { x, y, hq, owner, men, attacked });

pub struct Unit {
    /// Its place in the game's lists, 0-49 the player's, 50-99 the other side's.
    pub slot: i32,
    pub x: i32,
    pub y: i32,
    pub side: usize,
    pub r#type: i32,
    pub order: i32,
    pub carried: bool,
    pub armour: i32,
    pub fuel: i32,
    pub ammo: i32,
    pub missiles: i32,
}
say::fields!(Unit { slot, x, y, side, r#type, order, carried, armour, fuel, ammo, missiles });

#[derive(Clone, Copy)]
pub struct Place {
    pub x: i32,
    pub y: i32,
}
say::fields!(Place { x, y });

fn owner(flags: i32) -> usize {
    match (flags & POST_OWNED, flags & POST_TEAM2) {
        (0, _) => 0,
        (_, 0) => 1,
        _ => 2,
    }
}

/// A unit of the other side this near a base of the player's, in pixels on either axis, is at it (4 squares; the HQ is larger).
const AT_BASE: i32 = 128;
const AT_HQ: i32 = 192;

/// The used posts: outposts, then the two HQs.
fn read_posts(ram: &[u8], units: &[Unit]) -> Vec<Post> {
    let post = |i| {
        let at = POSTS + i * POST_SIZE;
        let flags = ram.u8(at);
        let hq = flags & POST_HQ != 0;
        let (x, y) = (ram.u16(at + 4), ram.u16(at + 6));
        let men = if hq { [0, 0] } else { [ram.u8(at + 2), ram.u8(at + 3)] };
        let reach = if hq { AT_HQ } else { AT_BASE };
        let near = || units.iter().any(|u| u.side == 2 && !u.carried && (u.x - x).abs() <= reach && (u.y - y).abs() <= reach);
        let attacked = owner(flags) == 1 && (men[1] > 0 || hq && ram.u8(MECHS[0] + HQ_ALARM) > 0 || near());
        (flags & POST_USED != 0).then(|| Post { x, y, hq, owner: owner(flags), men, attacked })
    };
    (0..OUTPOSTS + 2).filter_map(post).collect()
}

/// Every active unit of both sides.
fn read_units(ram: &[u8]) -> Vec<Unit> {
    let unit = |slot: i32| {
        let list = (slot / SIDE_UNITS) as usize;
        let at = UNIT_LISTS[list] + slot % SIDE_UNITS * UNIT_SIZE;
        let flags = ram.u8(at + FLAGS);
        (flags & ACTIVE != 0).then(|| Unit {
            slot,
            x: ram.u16(at + X),
            y: ram.u16(at + Y),
            side: if flags & TEAM2 != 0 { 2 } else { list + 1 },
            r#type: ram.u8(at + TYPE),
            order: ram.u8(at + ORDER),
            carried: flags & CARRIED != 0,
            // A burning wreck counts frames there.
            armour: if flags & DESTROYED != 0 { 0 } else { ram.u16(at + HP) },
            fuel: ram.u16(at + FUEL),
            ammo: ram.u8(at + AMMO),
            missiles: ram.u8(at + MISSILES),
        })
    };
    (0..SIDE_UNITS * 2).filter_map(unit).collect()
}

fn side(ram: &[u8], player: usize, posts: &[Post], units: &[Unit]) -> SideView {
    let m = MECHS[player];
    let destroyed = ram.u8(m + FLAGS) & DESTROYED != 0;
    let production = match ram.u8(m + PROD_STATE) {
        1 => "building",
        2 => "ready",
        0xff => "short",
        _ => "none",
    };
    let (kind, order) = (ram.u8(m + PROD_TYPE), ram.u8(m + PROD_ORDER));
    SideView {
        // The word counts down from $180 while the wreck burns: no armour then.
        armour: if destroyed { 0 } else { ram.u16(m + HP) },
        ammo: ram.u8(m + AMMO),
        fuel: ram.u16(m + FUEL),
        money: ram.u16(m + MONEY) * MONEY_SHOWN,
        form: if ram.u16(m + FORM) == 0 { "robot" } else { "jet" },
        destroyed,
        hq: ram.u16(POSTS + (OUTPOSTS + player as i32) * POST_SIZE + 2),
        bases: posts.iter().filter(|q| !q.hq && q.owner == player + 1).count(),
        units: units.iter().filter(|u| u.side == player + 1).count(),
        production,
        building: (production != "none").then(|| Named { r#type: unit_name(kind), order: order_name(order) }),
        seconds: if production == "building" { (ram.u16(m + PROD_LEFT) + 60) / 60 } else { 0 },
        last: (order != 0).then_some(UnitOrder { r#type: kind, order }),
        x: ram.u16(m + X),
        y: ram.u16(m + Y),
    }
}

/// The battle, as far as work RAM alone tells it.
#[derive(Default)]
pub struct Battle {
    pub on: bool,
    /// The attract demo, not a game.
    pub demo: bool,
    pub sides: Option<[SideView; 2]>,
    /// The unit player 1's jet carries.
    pub carried: Option<Named>,
    pub posts: Vec<Post>,
    pub units: Vec<Unit>,
    /// Player 1's view in world pixels (`VIEW` in size).
    pub camera: Option<Place>,
    /// What the player's order menu stands on while it is open to buy, not to give a carried unit another order.
    pub menu: Option<UnitOrder>,
    /// The battlefield's number (v_map).
    pub map: i32,
}

pub fn read_battle(ram: &[u8]) -> Battle {
    if !in_battle(ram) {
        return Battle::default();
    }
    let units = read_units(ram);
    let posts = read_posts(ram, &units);
    let held = |i| {
        let at = UNIT_LISTS[0] + i * UNIT_SIZE;
        let carried = ram.u8(at + FLAGS) & (ACTIVE | CARRIED) == ACTIVE | CARRIED;
        carried.then(|| Named { r#type: unit_name(ram.u8(at + TYPE)), order: order_name(ram.u8(at + ORDER)) })
    };
    let me = MECHS[0];
    let menu = ram.u8(me + FLAGS) & (MENU_OPEN | CARRIED) == MENU_OPEN;
    Battle {
        on: true,
        demo: ram.u8(GAME_TYPE) & 0x80 != 0,
        sides: Some([0, 1].map(|p| side(ram, p, &posts, &units))),
        carried: (0..SIDE_UNITS).find_map(held),
        camera: Some(Place { x: ram.u16(CAMERA), y: ram.u16(CAMERA + 2) }),
        menu: menu.then(|| UnitOrder { r#type: ram.u8(me + MENU_TYPE), order: ram.u8(me + MENU_ORDER) }),
        map: ram.u16(MAP_NUMBER),
        posts,
        units,
    }
}
