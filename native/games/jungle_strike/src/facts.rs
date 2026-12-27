// SPDX-License-Identifier: GPL-3.0-only
//! Where Jungle Strike keeps what the widescreen and the pages read, found as in Desert Strike. The status words are those
//! of the public Action Replay list (almarsguides), checked in the code: fuel is taken from $FF10C6 at $3C62C, a life from
//! $FF10CE at $3C7A0, load counted at $FF10CA at $45350, the campaign read from $FF10B2 at $3D8EA.

use desert_strike::desert::{letter, ACCENTS};
use desert_strike::facts::*;
use mdpages::gamestyle::StyleFacts;
use shared::Bytes;

/// The object of what the player flies or drives, 0 before the first flight.
const PLAYER: i32 = 0x29e8;

pub static STRIKE: Strike = Strike {
    // The list is read by the code at $3D8E4; the copy loop is at $3F902.
    level: LevelFacts {
        list: 0x19292e,
        layout: Layout::Grid,
        byte_zero: 0x0001,
        start: None,
        campaigns: 9,
        campaign: 0x10b2,
        camera_x: 0x1326,
        camera_y: 0x1324,
        colours: Colours::Header(0x46),
    },
    objects: ObjectFacts {
        structures_end: 0x3916,
        things_start: 0x391a,
        structures: 0x391e,
        tile_sets: 0x2982,
        // Read at $3A9A0.
        map_lists: 0xebf84,
        records: Records {
            structure: 0x1e,
            placement: 8,
            first: 0xc,
            back: 0x1e,
            armour: 0x14,
            present: None,
            middle: Position { in_ram: false, x: 0x12, y: 0x10 },
            type_at: 0x1a,
            kind_in_type: true,
            kind: 0xc,
            typed: None,
            attribute: Some(0x12),
            thing: 0xe,
            thing_flags: 8,
            thing_armour: 0xc,
            thing_live: 4,
            thing_at: Position { in_ram: false, x: 0xe, y: 0xc },
            // The ammo trucks and the people inside buildings follow past other data.
            thing_gaps: true,
            pickup: Some(0xf),
            taken: Some(0xb),
            wakes: (0x800, 0x800),
            moved: Some((0x80, 0xe, 0x12)),
        },
        // People have no number: kind 8 is an enemy.
        kinds: Kinds { ammo: &[0x12], fuel: &[0x13], armour: &[0x14], people: &[], landing: &[0x17, 0x18] },
        // The two cases of the winch's switch at $45256 that add one to the load.
        people_types: &[5, 11],
        // The monuments.
        protect: &[(0, 1)],
        // Set at $3F6FC from the level header's +$2A.
        progress: 0x10da,
        // Bit 1 of the header's byte at +$22.
        one_by_one: &[7, 8],
    },
    // The pad moves x and y at $436AC and $436AE and the facing at $4370C.
    helicopter: HelicopterFacts { pointer: PLAYER, record: 0x22, turn: 256.0, parked: None },
    // No rectangle of what the planes hold was found. The box the cull at $42430 uses stands for it: the picture and 64
    // pixels round it.
    sprites: SpriteFacts {
        list: 0x29dc,
        draw_start: 0x3dd36,
        camera_x: 0x1386,
        camera_y: 0x1384,
        heights: 0x0004,
        window: 0x137c,
        nudge: None,
        points: 0x4343a,
        flags: 0x20,
        position: 0x22,
        subs: 0x4c,
        subs_from: 0x4e,
        on_picture: false,
        first_only: Some(0x0c),
        lift_in_frame: false,
        low_behind: Some((0x12ac, -1000, 200)),
        unseen: true,
        // The draw loop's first two instructions, its call of the writer at $42E66 and its end, the writer, and the test of
        // the long at $FF12AC.
        expect: &[
            (0x3dd36, 0x48e7),
            (0x3dd3a, 0x207c),
            (0x3dd3c, 0x00ff),
            (0x3dd3e, 0x29dc),
            (0x3dd94, 0x6100),
            (0x3ddb0, 0x08b9),
            (0x42e66, 0x48e7),
            (0x42f50, 0x0cb9),
            (0x42f54, 0xfc18),
        ],
    },
    pause: PauseFacts {
        weapons: [0x34, 0x38, 0x3c],
        opens: 60,
        armour: 0x2c,
        // Loaded at $3AB5E.
        low: 0x7ed1c,
        low_order: [Figure::Guns, Figure::Hydras, Figure::Hellfires, Figure::Armour, Figure::Fuel],
        status_list: 0xe40bc,
        status_index: 0x139e,
        status_header: 0x7ed72,
        totals: 0x10ec,
        tags: Tags { structure: 0x18, thing: 0x17, per: 1, shown: None, first: false },
        score: ScoreFacts {
            base: 0x1100,
            won: 0x10fe,
            header: 0x283c,
            bonus: Bonus::Longs { campaign: 500000, missions: 0x32 },
            thresholds: 0x2e,
            thresholds_far: true,
            table: 0xe4bc2,
            row: 0x56,
            structures: 0x12c6,
            structure_code: 0x18,
            things: 0x12c8,
            things_top: 0xfba6,
            thing_code: 0x0b,
            mask: 0x0f,
            thing: 0x2a,
            other_thing: Some((9, 0x0e)),
        },
    },
    status: StatusFacts { fuel: 0x10c6, armour: None, lives: 0x10ce, load: 0x10ca, names: None },
    // Read on the pause screen of campaign 1. Letters have a lit right edge in 7 and a drop shadow in 8, in the colon 5.
    style: StyleFacts {
        text: 6,
        back: 3,
        edges: &[7],
        shadows: &[0, 5, 8],
        frame: Some([0x151, 0x152, 0x153, 0x15a, 0x0f5, 0x15b, 0x167, 0x16d, 0x16e]),
        accents: ACCENTS,
        ..StyleFacts::new(0x0a0, 52, |code| {
            letter(code, &[(37, '!'), (38, '?'), (39, '&'), (47, ':'), (48, '-'), (49, '#'), (50, '.'), (51, ','), (52, '\'')])
        })
    },
    flying: |ram| ram.u32(PLAYER) & 0xffffff != 0,
};
