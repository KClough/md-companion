// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "beyond-oasis",
    title: "Beyond Oasis",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Beyond Oasis",
        codes: &["MK-1354", "G-5543"],
        other_codes: &[],
        size: 0x300000,
        files: &[
            File {
                sha1: "2944910C07C02EACE98C17D78D07BEF7859D386A",
                version: Some("US (Steam, dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "178EF742DAD227D4128FA81DDDB116BAD0CABE1D",
                version: Some("Europe (Steam)"),
                crc32: None,
                region: Some("europe"),
                refused: None,
            },
            File {
                sha1: "677E1FBF2F6F90DD5A016F3BD5F305547249205A",
                version: Some("France (Steam)"),
                crc32: None,
                region: Some("europe"),
                refused: None,
            },
            File {
                sha1: "A82FFB7C4BF4B0F89F42A9CDC6600BC5BAC1C854",
                version: Some("Germany (Steam)"),
                crc32: None,
                region: Some("europe"),
                refused: None,
            },
            File {
                sha1: "0FCC02355176E1C96043F4D827A3FF88D2D272DF",
                version: Some("Spain (Steam)"),
                crc32: None,
                region: Some("europe"),
                refused: None,
            },
            File {
                sha1: "54296F5CF1917C568BB29B0086641C282B8884BD",
                version: Some("Japan (Steam)"),
                crc32: None,
                region: Some("japan"),
                refused: None,
            },
        ],
        builds: &[],
        layout_of: None,
        layout_samples: &[],
        runs: "runs",
        needs: None,
    },
];
pub static TWEAKS: &[Tweak] = &[
    Tweak {
        id: "health",
        label: "Health",
        normal: "Normal",
        hint: "A hit still lands but takes no health.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "No damage",
                suggest: None,
                patch: Patch {
                    id: "no-damage",
                    edits: &[
                        Edit {
                            at: 0x5884,
                            expect: &[0x92, 0x40, 0x3d, 0x41, 0x00, 0x8a],
                            put: &[0x4e, 0x71, 0x3d, 0x41, 0x00, 0x8a],
                        },
                        Edit { at: 0x2ffff0, expect: &[0xff, 0xff], put: &[0x43, 0xce] },
                    ],
                },
                moves: true,
            },
        ],
    },
    Tweak {
        id: "spirit-points",
        label: "Spirit points",
        normal: "Normal",
        hint: "A summoned spirit no longer drains spirit points. Its powers still cost them.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "No drain",
                suggest: None,
                patch: Patch {
                    id: "spirit-stays",
                    edits: &[
                        Edit {
                            at: 0x11b80,
                            expect: &[0x53, 0x40, 0x3b, 0x40, 0x00, 0x8e],
                            put: &[0x4e, 0x71, 0x3b, 0x40, 0x00, 0x8e],
                        },
                        Edit {
                            at: 0x12582,
                            expect: &[0x53, 0x40, 0x3b, 0x40, 0x00, 0x8e],
                            put: &[0x4e, 0x71, 0x3b, 0x40, 0x00, 0x8e],
                        },
                        Edit {
                            at: 0x12f60,
                            expect: &[0x53, 0x40, 0x3b, 0x40, 0x00, 0x8e],
                            put: &[0x4e, 0x71, 0x3b, 0x40, 0x00, 0x8e],
                        },
                        Edit {
                            at: 0x138ae,
                            expect: &[0x53, 0x40, 0x3b, 0x40, 0x00, 0x8e],
                            put: &[0x4e, 0x71, 0x3b, 0x40, 0x00, 0x8e],
                        },
                        Edit { at: 0x2ffff2, expect: &[0xff, 0xff], put: &[0x13, 0x3b] },
                    ],
                },
                moves: true,
            },
        ],
    },
];
