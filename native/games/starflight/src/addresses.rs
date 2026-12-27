// SPDX-License-Identifier: GPL-3.0-only
//! Every address the game's code here uses, for both revisions of the cartridge.
//!
//! The two known releases (revision 00, product code "-00", and revision 01, "-01") are the same program built twice.
//! Revision 01 is revision 00 with 25 places in the code changed, so everything after each change sits a little higher:
//! by $19A bytes from $0382BC on, where all the game's text and tables are. Work RAM moved too: one list of records grew
//! (the trade depot's goods at $FF95D8: 30 records in revision 00, 66 in 01), which pushed every variable from $FF9974 to
//! $FFC99C up by $1F8, and a second block ($FFCD2A to $FFCE2C) by $3E2.
//!
//! The tables have revision 01's addresses as they were measured; revision 00's are made from them with the two lists of
//! moves, found by lining up the two cartridges.

use std::sync::LazyLock;

/// First address in revision 01, the address after the last, how much lower the block is in revision 00.
type Move = [i32; 3];

/// ROM: the blocks that are the same bytes in both revisions, but for the addresses inside instructions. What lies
/// between two blocks was changed in revision 01 and has no counterpart.
const ROM_MOVES: &[Move] = &[
    [0x000000, 0x00367a, 0x000],
    [0x003692, 0x0036fc, -0x00e],
    [0x003758, 0x00468a, 0x036],
    [0x0046a0, 0x009c79, 0x03e],
    [0x009c96, 0x009caf, 0x052],
    [0x009cc8, 0x00e6a4, 0x06a],
    [0x00e736, 0x014438, 0x07c],
    [0x01445a, 0x014a0a, 0x080],
    [0x014a16, 0x01593e, 0x07e],
    [0x015a86, 0x015ac0, 0x086],
    [0x015be0, 0x0160db, 0x092],
    [0x016328, 0x016f6e, 0x0a8],
    [0x016fc4, 0x016fec, 0x0b0],
    [0x017022, 0x01704e, 0x0b8],
    [0x017064, 0x018872, 0x0c0],
    [0x0188fe, 0x01b47a, 0x0f8],
    [0x01b480, 0x01ca40, 0x0fc],
    [0x01ca8c, 0x02363c, 0x118],
    [0x02365a, 0x0236c9, 0x126],
    [0x0236cc, 0x023a8c, 0x128],
    [0x023aec, 0x0372e3, 0x188],
    [0x0372fe, 0x0373e4, 0x18e],
    [0x03740e, 0x0381f6, 0x194],
    [0x0382bc, 0x0ba32e, 0x19a],
    [0x0ba332, 0x0ba354, 0x19e],
    [0x0ba354, 0x0f3e66, 0x19a],
];

/// Work RAM, as offsets into its 64 KB. Addresses in no block were not seen in the code of both.
const RAM_MOVES: &[Move] = &[
    // Up to the end of revision 00's 30 goods records; records 31 to 66 have no counterpart.
    [0x0000, 0x977c, 0x000],
    [0x9974, 0xc99d, 0x1f8],
    [0xcd2a, 0xce2d, 0x3e2],
    [0xf000, 0x10000, 0x000],
];

fn moved(moves: &[Move], address: i32) -> i32 {
    moves.iter().find(|m| (m[0]..m[1]).contains(&address)).map_or(-1, |m| address - m[2])
}

trait Shift {
    fn shift(self, moves: &[Move]) -> Self;
}

impl Shift for i32 {
    fn shift(self, moves: &[Move]) -> i32 {
        moved(moves, self)
    }
}

impl<const N: usize> Shift for [i32; N] {
    fn shift(self, moves: &[Move]) -> Self {
        self.map(|a| moved(moves, a))
    }
}

macro_rules! table {
    ($(#[$about:meta])* $name:ident, $first:ident { $($(#[$doc:meta])* $field:ident: $kind:ty = $value:expr,)* }) => {
        $(#[$about])*
        #[derive(Clone, Copy, Debug)]
        pub struct $name { $($(#[$doc])* pub $field: $kind,)* }

        const $first: $name = $name { $($field: $value,)* };

        impl Shift for $name {
            fn shift(self, moves: &[Move]) -> Self {
                $name { $($field: self.$field.shift(moves),)* }
            }
        }
    };
}

table! {
/// Work RAM: offsets from $FF0000.
Ram, RAM {
    /// Where the game is (word; only the low byte counts): 0 title, 1 starport, 2 system, 3 hyperspace, 4 surface.
    location_class: i32 = 0xc4a0,
    /// The first return address on the 68000 stack, and the lowest place a frame wait's return can be.
    stack_top: i32 = 0xfff4,
    stack_low: i32 = 0xff40,
    /// The buttons the game saw held on its last read of the controller.
    pad_held: i32 = 0x8332,
    /// The game's copy of the sprite table; the menu cursor is sprite 0.
    sprite_shadow: i32 = 0x8334,
    /// The game's copy of plane A's scroll position.
    scroll_x: i32 = 0x8010,
    scroll_y: i32 = 0x8014,
    /// The print routine's flags, and the line being wrapped.
    text_flags: i32 = 0x82ec,
    line_buffer: i32 = 0x899e,
    /// The three words the print routine adds to a glyph number.
    font_words: [i32; 3] = [0x89ee, 0x89f0, 0x89f2],
    // Flight.
    vel_x: i32 = 0x85c2,
    vel_y: i32 = 0x85c4,
    heading: i32 = 0x85c6,
    /// The speed cap ($008026 holds each axis to it times the heading's sine and cosine, / 64).
    speed_cap: i32 = 0x85c8,
    /// The walker's place on screen in the starport's corridor.
    walker_x: i32 = 0x85b8,
    /// In flight the ship's place on screen, 64ths of a pixel ($00C834): it moves while the view does not.
    ship_screen_x: i32 = 0x85b8,
    ship_screen_y: i32 = 0x85ba,
    /// Ship position inside a system (fine units); on a surface the view origin in world pixels.
    fine_x: i32 = 0x8aa6,
    fine_y: i32 = 0x8aa8,
    coord_x: i32 = 0xa7d4,
    coord_y: i32 = 0xa7d6,
    /// Objects of the current system (38-byte records) and their number.
    objects: i32 = 0xa7e4,
    object_count: i32 = 0xaae6,
    system_x: i32 = 0xad10,
    system_y: i32 = 0xad12,
    /// In hyperspace 1 while A would enter a star system ($00BFE4; A at $00BB52).
    star_here: i32 = 0xa7de,
    flight_mode: i32 = 0xad5c,
    in_orbit: i32 = 0xadd2,
    orbit_armed: i32 = 0xadda,
    orbit_heading: i32 = 0xaddc,
    fuel: i32 = 0x9572,
    // Landing (houserules.ts). Altitude: $9FB at the start of a descent, 0 on the ground. Descent speed:
    // signed, added to the altitude every game frame; gravity takes GRAVITY from it every GRAVITY_EVERY + 1
    // game frames, holding A adds 2 (fuel allowing). TOUCHDOWN: 0 descending, 1 down (the same word
    // is CANCELLED in the menus). Armour and the hull's damage level: a hard touchdown takes 20 off
    // armour, then off the ship's systems; damage $1C0 or more ends the game (death cause 4, "crashing").
    altitude: i32 = 0x9364,
    descent_speed: i32 = 0x9366,
    touchdown: i32 = 0x93ac,
    gravity_every: i32 = 0xbafa,
    gravity: i32 = 0xbafc,
    armour: i32 = 0x936a,
    damage: i32 = 0x936c,
    death_cause: i32 = 0xb7e1,
    /// Masks the game applies to world cell coordinates on a surface.
    mask_x: i32 = 0x9432,
    mask_y: i32 = 0x9436,
    /// The same masks for world pixels (the planet is 4,096 pixels each way).
    pixel_mask_x: i32 = 0x9434,
    pixel_mask_y: i32 = 0x9438,
    /// The surface's mineral deposits: 10 records of 12 bytes (minerals.ts; the list's place is read from the draw loop).
    deposits: i32 = 0x949c,
    // Menus.
    cursor_x: i32 = 0x9390,
    /// 8 times the highlighted row; 8 times the last row; the routine that drew the list.
    list_row: i32 = 0x9392,
    cursor_y: i32 = 0x9394,
    list_last: i32 = 0x9396,
    list_draw: i32 = 0x93b2,
    list_open: i32 = 0xc4b2,
    cancelled: i32 = 0x93ac,
    corridor_scroll: i32 = 0x93ba,
    box_column: i32 = 0xaaec,
    button_index: i32 = 0x95a4,
    button_table: i32 = 0x95a6,
    button_vertical: i32 = 0x95aa,
    button_cols: i32 = 0x95ac,
    button_last: i32 = 0x997c,
    button_disabled: i32 = 0x997e,
    /// The trade depot's records of goods (14 bytes each).
    trade_records: i32 = 0x95d8,
    amount_max: i32 = 0x9974,
    amount_record: i32 = 0x9976,
    /// One word with several uses: the amount, the name cursor, the directory's first row.
    entry_value: i32 = 0x9984,
    /// The highlighted row of the starport's lists; the place of a name or an amount.
    row_index: i32 = 0x9986,
    trade_scroll: i32 = 0x9988,
    name_buffer: i32 = 0x998a,
    starport_list_addr: i32 = 0x99a2,
    list_total: i32 = 0x99a4,
    starport_list_width: i32 = 0x99b2,
    /// Where the game packs a save slot (2,048 bytes) before copying it to save memory.
    slot_block: i32 = 0xbc96,
}
}

table! {
/// Code of the cartridge.
Rom, ROM {
    /// The routine every loop calls to wait one frame, and the one that reads the controller.
    wait_frame: i32 = 0x00329c,
    read_pad: i32 = 0x0027e6,
    /// The game's terrain routine (D5, D6 = cell; D7 = name-table entry), and a place it never reaches.
    terrain_routine: i32 = 0x003014,
    terrain_return: i32 = 0x000300,
    /// The loop that draws a surface's fixed sites; the list's address and length are read from it (sites.ts).
    sites_draw: i32 = 0x0235a4,
    /// The loop that draws a surface's mineral deposits (the pick marks); the list and the sprite are read from it (minerals.ts).
    deposits_draw: i32 = 0x006c4c,
    /// Touchdown: `cmpi.w #$18,(a0)` then `blt.w`: a descent speed under 24 lands, faster bounces (houserules.ts).
    landing_speed_check: i32 = 0x0074fe,
    /// The routine that deals damage (D0 = amount): shields, then armour, then the ship's systems.
    damage_routine: i32 = 0x0035f6,
    // Outermost return addresses: which top-level loop is running.
    title: i32 = 0x006e20,
    starport: i32 = 0x006e44,
    flight_idle: i32 = 0x00b41c,
    bridge: i32 = 0x00b4ac,
    hyper_pause: i32 = 0x00b50a,
    encounter: i32 = 0x00b582,
    message: i32 = 0x00b58e,
    corridor: i32 = 0x013130,
    room: i32 = 0x013154,
    // The Bridge: the crew list, then each station's list.
    list_wait: i32 = 0x002664,
    crew_draw: i32 = 0x00c8f0,
    crew_call: i32 = 0x00c8ca,
    station_call: i32 = 0x00c8da,
    /// The first station's return address; the others follow 16 bytes apart.
    station_first: i32 = 0x00c928,
    station_draws: [i32; 5] = [0x00ca94, 0x00cb10, 0x00cee0, 0x00cf30, 0x00cf92],
    station_waits: [i32; 5] = [0x00c978, 0x00c9b4, 0x00c9ee, 0x00ca2a, 0x00ca66],
    // Other menus, by where each waits for a frame.
    encounter_list_wait: i32 = 0x01fc44,
    title_wait: i32 = 0x0375f2,
    pause_routine: i32 = 0x0381f2,
    pause_loop: [i32; 2] = [0x0382bc, 0x03830e],
    pause_after_pad: i32 = 0x0382c0,
    pause_after_draw: i32 = 0x038302,
    pause_caller: i32 = 0x00bbbc,
    surface_list_wait: i32 = 0x008920,
    long_list_wait: i32 = 0x01c8ea,
    six_list_wait: i32 = 0x01a5ca,
    treat_wait: i32 = 0x009f9a,
    button_waits: [i32; 3] = [0x014212, 0x013e58, 0x0182da],
    starport_list_wait: i32 = 0x015eb2,
    train_wait: i32 = 0x0154fe,
    trade_buy_waits: [i32; 3] = [0x0178c0, 0x0178c4, 0x0178f6],
    trade_sell_waits: [i32; 2] = [0x0172c8, 0x0172cc],
    directory_wait: i32 = 0x017fac,
    // Names.
    name_title_waits: [i32; 4] = [0x0377ee, 0x0377f2, 0x0377f6, 0x0377fa],
    name_starport_waits: [i32; 4] = [0x01461e, 0x014622, 0x014626, 0x01462a],
    /// The two callers of the starport's name prompt: a crew member's name, the ship's.
    name_crew_caller: i32 = 0x01451e,
    name_ship_caller: i32 = 0x0160ae,
    // Amounts in the trade depot.
    amount_loop: [i32; 2] = [0x0176bc, 0x01785a],
    amount_loop_wait: i32 = 0x0176ec,
    amount_draw: [i32; 2] = [0x0171a6, 0x017212],
    amount_digits: [i32; 2] = [0x003482, 0x0034d2],
    amount_buy_return: i32 = 0x01750a,
    amount_buy_code: [i32; 2] = [0x017484, 0x01756a],
    amount_sell_return: i32 = 0x0175dc,
    amount_sell_code: [i32; 2] = [0x0175a4, 0x017664],
}
}

table! {
/// What the pages read of the game's state. Offsets from $FF0000; several of these are in `Ram` too.
Fields, FIELDS {
    // --- location ---
    // 0 title, 1 starport, 2 star system, 3 hyperspace, 4 planet surface: the LOW BYTE ($FFC4A1) only. The
    // game's own save keeps only that byte, and its title menu sets the high byte to $FF when it lists
    // saved games, so a game loaded from a slot runs with $FF02 here (read as a word it is
    // "unknown").
    location_class: i32 = 0xc4a0,
    /// first return address on the 68K stack
    stack_base: i32 = 0xfff4,
    // In hyperspace flight these equal the HUD coordinate box (4 samples + writer at $012FA4).
    // Inside a star system they hold a small-scale position instead, and during an encounter X is reused.
    coord_x: i32 = 0xa7d4,
    coord_y: i32 = 0xa7d6,
    /// hyperspace coordinates of the current/last star system
    system_x: i32 = 0xad10,
    system_y: i32 = 0xad12,
    /// ship position inside a star system (fine units)
    in_system_x: i32 = 0x8aa6,
    in_system_y: i32 = 0x8aa8,
    /// landing-site cursor, map cells (0-127)
    landing_x: i32 = 0x939a,
    /// (0-63); 2.8125 degrees per cell
    landing_y: i32 = 0x939c,
    /// 0-127; 40 = +x, 72 = +y (down), 104 = -x, 8 = -y
    heading: i32 = 0x85c6,
    // Objects in the current star system: record 0 is the star, the rest are planets.
    // 38-byte records; +0 x, +2 y in coarse units. Fine position = (x*32 - 118, (150 - y)*32 - 80).
    system_objects: i32 = 0xa7e4,
    system_object_count: i32 = 0xaae6,
    /// 1 while the ship is held in orbit, else 0
    in_orbit: i32 = 0xadd2,
    // --- time ---
    date_hour_bcd: i32 = 0x943c,
    date_day_bcd: i32 = 0x943d,
    date_month_bcd: i32 = 0x943e,
    /// last two digits; century is 46
    date_year_bcd: i32 = 0x943f,
    /// derived by the game from the BCD fields
    hours_elapsed: i32 = 0xc542,
    // --- money and ship ---
    balance: i32 = 0x9978,
    fuel_tenths: i32 = 0x9572,
    engine_class: i32 = 0x9998,
    shield_class: i32 = 0x9999,
    armor_class: i32 = 0x999a,
    /// one bit a weapon, in the shop's order: a ship carries any number of them
    weapon_id: i32 = 0x999b,
    /// the byte before it is not the count: Ship Configuration puts 3 bits of the weapons there ($0158FE)
    cargo_pods: i32 = 0x999d,
    mass_tons: i32 = 0x999e,
    acceleration: i32 = 0x99a0,
    armor_points: i32 = 0x936a,
    shield_points: i32 = 0x936e,
    // --- a fight; all watched in fights, revision 01 ---
    ship_damage: i32 = 0x936c,
    system_efficiency: i32 = 0xba4d,
    shields_raised: i32 = 0xb486,
    in_encounter: i32 = 0xad5c,
    alien_race: i32 = 0x9ca4,
    /// 1 once the ships are identified: before that the game draws a stand-in ($00FE56)
    alien_known: i32 = 0xae7e,
    alien_shields_raised: i32 = 0x9cd4,
    alien_weapons_armed: i32 = 0x9cde,
    alien_ships: i32 = 0xb48c,
    ship_name: i32 = 0x9a1f,
    captain_name: i32 = 0xc498,
    // --- crew: 5 slots, stored as parallel arrays ---
    crew_count: i32 = 0x99cb,
    /// [slot][skill]
    crew_skills: i32 = 0x99cc,
    crew_vitality: i32 = 0x99e5,
    crew_race: i32 = 0x99ea,
    crew_names: i32 = 0x99ef,
    /// 1-based crew slot, 0 = empty
    station_assignments: i32 = 0x9992,
    // --- text ---
    /// ROM address of the paged text being shown, 0 if none
    paged_text_pointer: i32 = 0x95b4,
    /// the three words the print routine adds to a glyph
    font_attr: i32 = 0x89ee,
    font_base: i32 = 0x89f0,
    font_extra: i32 = 0x89f2,
    /// current wrapped line, $FF-terminated
    line_buffer: i32 = 0x899e,
    // --- story state ---
    // Valid only in a game (location class 1-4), and the places table only while it agrees with its mirror.
    /// 0-4 per item (ITEM_STATE)
    special_items: i32 = 0xae66,
    /// one word per planet: marks a (bit 15), b (bit 14)
    places: i32 = 0x47cc,
    /// the game's own copy; it repairs bits 14-15 from it
    places_mirror: i32 = 0xf000,
    /// "f1": set at $0222C8, tested at $01FB04
    story_flag1: i32 = 0xce2a,
    /// "f2": set at $00ACB6, tested at $00ACB0
    story_flag2: i32 = 0xce2b,
    /// "f3": set at $038550, tested at $0130A8
    story_flag3: i32 = 0xcd2a,
    /// place number of the planet landed on; stale outside a landing
    place_landed: i32 = 0xba46,
    /// tenths of a cubic metre per element; element 21 is the fuel
    cargo_hold: i32 = 0x9548,
    /// the same elements in the terrain vehicle (not saved)
    cargo_vehicle: i32 = 0x951a,
    /// BCD, $1100 full to $0100 empty; the gauge shows (value - 100) / 10 %
    vehicle_fuel: i32 = 0x9368,
    /// tenths of a cubic metre in the terrain vehicle
    vehicle_cargo: i32 = 0x9546,
    /// and how much it takes
    vehicle_room: i32 = 0xb7cc,
    /// tenths of a cubic metre in the ship's hold; each pod takes 500
    hold_used: i32 = 0xb7c6,
    /// our ship in a fight, 64ths of a pixel, as the enemies' +0 and +2
    own_ship_x: i32 = 0x85b8,
    own_ship_y: i32 = 0x85ba,
    /// the worked-out planet's four elements (ELEMENT_NAMES order)
    planet_elements: i32 = 0x9580,
    /// the system-object record of the planet last worked out
    planet_record: i32 = 0xbc70,
    /// the star of the system the ship is in
    star_number: i32 = 0xaae4,
    /// tens of digs this landing; taken off the planet's mineral number on leaving
    dig_tens: i32 = 0xbaf6,
}
}

/// Facts that are not addresses but differ between the revisions.
#[derive(Clone, Copy, Debug)]
pub struct Facts {
    /// Hashes of the amount entry's code (`amounts::code_hash`): it holds addresses, so they differ.
    pub amount_loop: u32,
    pub amount_draw: u32,
    pub amount_digits: u32,
    pub amount_buy: u32,
    pub amount_sell: u32,
    /// How many goods records fit before the next variable.
    pub trade_records: i32,
}

#[derive(Clone, Copy, Debug)]
pub struct Addresses {
    /// Revision 00.
    pub first: bool,
    pub ram: Ram,
    pub rom: Rom,
    pub at: Fields,
    pub facts: Facts,
}

pub static REV01: Addresses = Addresses {
    first: false,
    ram: RAM,
    rom: ROM,
    at: FIELDS,
    facts: Facts {
        amount_loop: 0xcc330b04,
        amount_draw: 0x42ae9e24,
        amount_digits: 0x585af900,
        amount_buy: 0xedbf89aa,
        amount_sell: 0xd3a6c159,
        trade_records: 64,
    },
};

pub static REV00: LazyLock<Addresses> = LazyLock::new(|| Addresses {
    first: true,
    ram: RAM.shift(RAM_MOVES),
    rom: ROM.shift(ROM_MOVES),
    at: FIELDS.shift(RAM_MOVES),
    facts: Facts {
        amount_loop: 0x086d3e1a,
        amount_draw: 0x2d6bc164,
        amount_digits: 0x585af900,
        amount_buy: 0x32360f2f,
        amount_sell: 0x180757f8,
        trade_records: 30,
    },
});

impl Addresses {
    /// A ROM address of revision 01 in this one; -1 where there is no counterpart.
    pub fn code(&self, address: i32) -> i32 {
        if self.first { moved(ROM_MOVES, address) } else { address }
    }

    /// The same for an offset into work RAM.
    pub fn work(&self, address: i32) -> i32 {
        if self.first { moved(RAM_MOVES, address & 0xffff) } else { address & 0xffff }
    }

    /// The other way: a ROM address of this revision as revision 01 has it, or -1.
    pub fn code_in_01(&self, address: i32) -> i32 {
        if !self.first {
            return address;
        }
        ROM_MOVES.iter().find(|m| (m[0] - m[2]..m[1] - m[2]).contains(&address)).map_or(-1, |m| address + m[2])
    }
}

/// Whether the header's product code names revision 00 (Some(true)) or 01 (Some(false)).
pub fn header_revision(rom: &[u8]) -> Option<bool> {
    let serial = std::str::from_utf8(rom.get(0x180..0x18e)?).ok()?.trim_end();
    match serial.strip_suffix("-00") {
        _ if !serial.contains("T-50216") => None,
        Some(_) => Some(true),
        None => serial.ends_with("-01").then_some(false),
    }
}

/// The table for a cartridge: revision 00's when its header says so, else revision 01's. Each feature checks the code
/// before it trusts the addresses.
pub fn addresses_of(rom: &[u8]) -> &'static Addresses {
    if header_revision(rom) == Some(true) { &REV00 } else { &REV01 }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_address_has_a_place_in_revision_00() {
        let all = format!("{:?}", *REV00);
        assert!(!all.contains("-1"), "{all}");
        assert_eq!((REV00.ram.fuel, REV00.ram.location_class, REV00.rom.bridge), (0x9572, 0xc2a8, 0xb442));
        assert_eq!(REV00.code_in_01(REV00.rom.bridge), REV01.rom.bridge);
    }
}
