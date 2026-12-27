// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "shining-force",
    title: "Shining Force",
    six_button: false,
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
        title: "Shining Force",
        codes: &[],
        other_codes: &[],
        size: 0x180000,
        files: &[
            File {
                sha1: "7CBB3ED31C982750D70A273B9561A9E1B2C04EEA",
                version: Some("US (Steam, dump)"),
                crc32: None,
                region: None,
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
        id: "letters",
        label: "Dialogue",
        normal: "Normal",
        hint: "Show dialogue faster at speeds 1 and 2. Speed zero keeps the opening delay. Press the usual button to turn the page.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Quick",
                suggest: None,
                patch: Patch {
                    id: "quick-letters",
                    edits: &[
                        Edit {
                            at: 0x19b8,
                            expect: &[0x74, 0x03, 0x94, 0x38, 0x9c, 0x05, 0x67, 0x04, 0x53, 0x42, 0x05, 0xc0],
                            put: &[0x70, 0x04, 0x4a, 0x38, 0x9c, 0x05, 0x67, 0x04, 0x42, 0x40, 0x4e, 0x71],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "walking",
        label: "Walking speed",
        normal: "Normal",
        hint: "Fast: Max walks twice as fast in towns and on the roads and still stops on whole squares. Battles keep their speed, and a scene that sets the walking pace keeps it until the next area.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Fast",
                suggest: None,
                patch: Patch {
                    id: "fast-walking",
                    edits: &[
                        Edit {
                            at: 0x10150,
                            expect: &[0x33, 0xfc, 0x00, 0x02, 0x00, 0xff, 0xf8, 0xe2],
                            put: &[0x33, 0xfc, 0x00, 0x04, 0x00, 0xff, 0xf8, 0xe2],
                        },
                        Edit {
                            at: 0x11936,
                            expect: &[0x33, 0xfc, 0x00, 0x02, 0x00, 0xff, 0xf8, 0xe2],
                            put: &[0x33, 0xfc, 0x00, 0x04, 0x00, 0xff, 0xf8, 0xe2],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "land",
        label: "Land effect",
        normal: "Original",
        hint: "Fixed: a unit takes less damage by the land effect of the square it stands on. The original reads another unit's square by mistake. The damage forecast follows this setting.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Fixed",
                suggest: None,
                patch: Patch {
                    id: "land-effect-fix",
                    edits: &[
                        Edit {
                            at: 0x211ac,
                            expect: &[
                                0x10, 0x01, 0x4e, 0xb9, 0x00, 0x02, 0x03, 0x24, 0x34, 0x3c, 0x00, 0x64, 0x94, 0x41,
                            ],
                            put: &[0x10, 0x2f, 0x00, 0x1b, 0x4e, 0xb9, 0x00, 0x02, 0x03, 0x24, 0x74, 0x64, 0x94, 0x41],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "experience",
        label: "Experience",
        normal: "Original",
        hint: "Carry over: experience past 100 stays after a level-up, as in Shining Force II. The original starts each level at 0.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Carry over",
                suggest: None,
                patch: Patch {
                    id: "experience-carry",
                    edits: &[
                        Edit { at: 0x22c04, expect: &[0x76, 0x64], put: &[0x76, 0xff] },
                        Edit { at: 0x22c20, expect: &[0x6f, 0x02], put: &[0x63, 0x02] },
                        Edit {
                            at: 0x22434,
                            expect: &[0x12, 0x28, 0x00, 0x11, 0x48, 0x81],
                            put: &[0x72, 0x00, 0x12, 0x28, 0x00, 0x11],
                        },
                        Edit {
                            at: 0x24722,
                            expect: &[0x42, 0x41, 0x4e, 0xb9, 0x00, 0x02, 0x01, 0x44],
                            put: &[0x4e, 0xb9, 0x00, 0x13, 0xf0, 0x00, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0x13f000,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[
                                0x4e, 0xb9, 0x00, 0x02, 0x24, 0x2c, 0x04, 0x41, 0x00, 0x64, 0x64, 0x02, 0x42, 0x41,
                                0x4e, 0xf9, 0x00, 0x02, 0x01, 0x44,
                            ],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
];
