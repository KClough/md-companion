// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "light-crusader",
    title: "Light Crusader",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: Some("In play <b>B</b> attacks and talks, <b>C</b> jumps and confirms, <b>A</b> casts the selected spell, and <b>Start</b> opens the menu and floor map."),
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
/// Several layouts, each recognised by itself.
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Light Crusader",
        codes: &["MK-01187"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "DF58FBCBEDE4B9659740B5505641D4CC7DD1B7F8",
                version: Some("US"),
                crc32: Some("BEB715DC"),
                region: None,
                refused: None,
            },
            File {
                sha1: "4352AE7BA1316E4384C4632BE80F2FE277443F51",
                version: Some("Europe"),
                crc32: Some("52C7252B"),
                region: Some("europe"),
                refused: None,
            },
            File {
                sha1: "2B8C0931C33C143D41EF7CFF6A8DBB9B8351D613",
                version: Some("Japan"),
                crc32: Some("237076A4"),
                region: Some("japan"),
                refused: None,
            },
            File {
                sha1: "0F018F95B4933BB5B3B3A91CEE8B9A8ECB376942",
                version: Some("Korea"),
                crc32: Some("6D0CBCB2"),
                region: Some("japan"),
                refused: None,
            },
        ],
        builds: &[
            Build {
                core: "B02876C2CAF60278BE1F74C14BE042F987B60A45",
                size: 0x200000,
                name: "US",
                layout: "same",
                extras: None,
            },
            Build {
                core: "4D80D853C3ED9D51C19DCF74B44D36D03F8D929B",
                size: 0x200000,
                name: "Europe",
                layout: "same",
                extras: None,
            },
            Build {
                core: "F6C2AFC980DA992D952448516A7673775D30B902",
                size: 0x200000,
                name: "Japan",
                layout: "same",
                extras: None,
            },
            Build {
                core: "851F197FFC5576C87271CC744C4ADED87BEAE1A9",
                size: 0x200000,
                name: "Korea",
                layout: "same",
                extras: None,
            },
        ],
        layout_of: None,
        layout_samples: &[],
        runs: "runs",
        needs: None,
    },
    Cartridge {
        title: "Light Crusader",
        codes: &["G-005545"],
        other_codes: &[],
        size: 0x200000,
        files: &[],
        builds: &[
            Build {
                core: "F6C2AFC980DA992D952448516A7673775D30B902",
                size: 0x200000,
                name: "Japan",
                layout: "same",
                extras: None,
            },
            Build {
                core: "851F197FFC5576C87271CC744C4ADED87BEAE1A9",
                size: 0x200000,
                name: "Korea",
                layout: "same",
                extras: None,
            },
        ],
        layout_of: None,
        layout_samples: &[],
        runs: "runs",
        needs: None,
    },
];
pub static TWEAKS: &[Tweak] = &[
    Tweak {
        id: "starting-gold",
        label: "Starting gold",
        normal: "200 GP",
        hint: "Applies to new files only.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "400 GP",
                suggest: None,
                patch: Patch {
                    id: "starting-gold",
                    edits: &[
                        Edit {
                            at: 0x22c58,
                            expect: &[0x31, 0xfc, 0x00, 0xc8, 0xf0, 0x28],
                            put: &[0x31, 0xfc, 0x01, 0x90, 0xf0, 0x28],
                        },
                        Edit { at: 0x1ffffe, expect: &[0xff, 0xff], put: &[0xff, 0x37] },
                    ],
                },
                moves: true,
            },
        ],
    },
];
