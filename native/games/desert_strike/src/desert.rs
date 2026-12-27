// SPDX-License-Identifier: GPL-3.0-only
//! Where Desert Strike keeps what the widescreen and the pages read: found by following which code writes the planes, the
//! sprite table and the pause screen. The status words are those of the public Action Replay list (almarsguides), checked
//! in the code: fuel is taken from $FF10AA at $689C, a life from $FF10B6 at $6AA4, armour set at $FF1040 at $49CE, load
//! counted at $FF10B2 at $DCA2, the campaign stored at $FF109A at $3AB2.

use crate::facts::*;
use mdpages::gamestyle::StyleFacts;
use shared::Bytes;

/// The state word, a jump table at $661A: 0 before the first flight.
pub const STATE: i32 = 0x1a20;

pub static STRIKE: Strike = Strike {
    // The list is read by the code at $7920. The land's tiles are always at $34; the sea's are loaded on demand and come
    // back at another place after a flight inland.
    level: LevelFacts {
        list: 0x97360,
        layout: Layout::Table,
        byte_zero: 0x34,
        start: Some((0x333, 0x34)),
        campaigns: 4,
        campaign: 0x109a,
        camera_x: 0x1a92,
        camera_y: 0x1a90,
        // The code at $7B5A, which copies the lines to $FF1D06.
        colours: Colours::Lists { full: 0x8212, first: 0x81fe, index: 0x1b10 },
    },
    objects: ObjectFacts {
        structures_end: 0x2710,
        things_start: 0x2714,
        structures: 0x2718,
        tile_sets: 0x255c,
        map_lists: 0x3018c,
        records: Records {
            structure: 0x28,
            placement: 8,
            first: 0x10,
            back: 0x26,
            armour: 0x1a,
            present: Some(0x19),
            middle: Position { in_ram: true, x: 0x24, y: 0x20 },
            type_at: 0x22,
            kind_in_type: false,
            kind: 0x14,
            typed: Some(0xc),
            attribute: None,
            thing: 0x28,
            thing_flags: 8,
            thing_armour: 0xc,
            thing_live: 4,
            thing_at: Position { in_ram: true, x: 0xe, y: 0x12 },
            thing_gaps: false,
            pickup: None,
            taken: None,
            wakes: (0x200, 0),
            moved: None,
        },
        kinds: Kinds { ammo: &[0x0b], fuel: &[0x0c], armour: &[0x0d], people: &[0x0f], landing: &[0x13] },
        people_types: &[],
        protect: &[],
        // Set at $9684 from the level header's +$30.
        progress: 0x10c2,
        // A compare at $513C.
        one_by_one: &[3],
    },
    // The pointer is written at $864E as the flight begins; the pad moves x and y at $8B54 and $8B68 and the facing at
    // $8BD4. Before take-off ($6744 -> $E40C) the sea scrolls under the parked helicopter.
    helicopter: HelicopterFacts {
        pointer: 0x251c,
        record: 0x28,
        turn: 16.0,
        parked: Some(Parked { state_at: STATE, state: 6, sailing: 10, timer: 0x2684, period: 0x400, dx: 0.5, dy: 0.25 }),
    },
    sprites: SpriteFacts {
        list: 0x2510,
        draw_start: 0x7dc0,
        camera_x: 0x1af2,
        camera_y: 0x1af0,
        heights: 0x0004,
        window: 0x1ab0,
        nudge: Some(0x1b02),
        points: 0xc526,
        flags: 0x26,
        position: 0x28,
        subs: 0x52,
        subs_from: 0x54,
        on_picture: true,
        first_only: None,
        lift_in_frame: true,
        low_behind: None,
        unseen: false,
        // The draw loop's first two instructions and its call of the writer at $BF46, the first word after it, the writer.
        expect: &[
            (0x7dc0, 0x48e7),
            (0x7dc4, 0x207c),
            (0x7dc6, 0x00ff),
            (0x7dc8, 0x2510),
            (0x7e14, 0x6100),
            (0x7e30, 0x3039),
            (0xbf46, 0x48e7),
        ],
    },
    pause: PauseFacts {
        weapons: [0x3a, 0x3e, 0x42],
        opens: 140,
        armour: 0x32,
        // The long at $5236 points here.
        low: 0x892,
        low_order: [Figure::Guns, Figure::Hydras, Figure::Hellfires, Figure::Fuel, Figure::Armour],
        status_list: 0x1f34,
        status_index: 0x1b10,
        status_header: 0x1ad2,
        totals: 0x10d4,
        // A radar site's building carries its mission's kind, but the game's map marks the dish, a thing.
        tags: Tags { structure: 0x16, thing: 0x16, per: 2, shown: Some(0x17), first: true },
        score: ScoreFacts {
            base: 0x10e8,
            won: 0x10e6,
            header: 0x24ba,
            bonus: Bonus::Word(0x50),
            thresholds: 0x40,
            thresholds_far: false,
            table: 0x2c00e,
            row: 0x3d,
            structures: 0x1a34,
            structure_code: 0x1e,
            things: 0x1a36,
            things_top: 0xfba8,
            thing_code: 0x26,
            mask: 0xff,
            thing: 0x28,
            other_thing: None,
        },
    },
    status: StatusFacts { fuel: 0x10aa, armour: Some(0x1040), lives: 0x10b6, load: 0x10b2, names: Some(0xfff20) },
    // Read on the pause screen of campaign 1. The font's codes are 1 to 26 for capitals, 27 to 36 for digits, then marks;
    // the labels use palette line 0, white on the boxes' grey-green. The boxes are nine tiles, none mirrored.
    style: StyleFacts {
        text: 6,
        back: 2,
        edges: &[7],
        shadows: &[0, 8],
        frame: Some([0xa7, 0xa8, 0xa9, 0xaa, 0xbd, 0xab, 0xac, 0xad, 0xb4]),
        accents: ACCENTS,
        ..StyleFacts::new(0x5c1, 52, |code| letter(code, &[(37, '!'), (38, '?'), (47, ':'), (48, '-'), (50, '.'), (51, ','), (52, '\'')]))
    },
    flying: |ram| ram.u16(STATE) != 0,
};

/// The pause screen's own use of colour: the letters' colour on the other lines. Figures, headings and the standing order
/// are green, mission states orange, the briefing yellow, all on black.
pub const ACCENTS: &[(&str, usize, usize)] = &[("value", 2, 6), ("alert", 1, 6), ("caution", 3, 6), ("story", 3, 6), ("screen", 0, 5)];

/// The character of a code of the pause screen's font, the same in both games but for the marks.
pub fn letter(code: usize, marks: &[(usize, char)]) -> Option<char> {
    match code {
        1..=26 => Some((b'A' + code as u8 - 1) as char),
        27..=36 => Some((b'0' + code as u8 - 27) as char),
        _ => marks.iter().find(|m| m.0 == code).map(|m| m.1),
    }
}
