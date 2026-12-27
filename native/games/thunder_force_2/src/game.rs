// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "thunder-force-2",
    title: "Thunder Force II",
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
        title: "Thunder Force II",
        codes: &["M--8010", "T-18013"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "B81E7EBC4CEB6C1AE2975D27E0A78BA1E8546B5F",
                version: Some("US (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "44B173B74225E5B562CDF3982926A051F05ED98E",
                version: Some("Japan MD (dump)"),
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
        id: "lives",
        label: "Starting lives",
        normal: "3",
        hint: "Start a new game with nine lives instead of three.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "9",
                suggest: None,
                patch: Patch {
                    id: "nine-lives",
                    edits: &[
                        Edit {
                            at: 0x8fe,
                            expect: &[0x31, 0xfc, 0x00, 0x03, 0x98, 0x28],
                            put: &[0x31, 0xfc, 0x00, 0x09, 0x98, 0x28],
                        },
                        Edit { at: 0x7fff0, expect: &[0xff, 0xff], put: &[0xff, 0xf9] },
                    ],
                },
                moves: true,
            },
        ],
    },
    Tweak {
        id: "keep-weapons",
        label: "Weapons after a death",
        normal: "Lost",
        hint: "Keep collected weapons and Claws after losing a life in both top-view and side-view stages.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Kept",
                suggest: None,
                patch: Patch {
                    id: "keep-weapons",
                    edits: &[
                        Edit {
                            at: 0x1e1a,
                            expect: &[0x42, 0x79, 0x00, 0xff, 0x9a, 0x00, 0x42, 0x78],
                            put: &[
                                0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71,
                                0x4e, 0x71, 0x4e, 0x71,
                            ],
                        },
                        Edit { at: 0x1364, expect: &[0x42, 0x78, 0x9a, 0x04], put: &[0x4e, 0x71, 0x4e, 0x71] },
                        Edit {
                            at: 0x1378,
                            expect: &[0x42, 0x78, 0x99, 0xf4, 0x42, 0xb8, 0x99, 0xf6, 0x42, 0x78, 0x99, 0xfa],
                            put: &[0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit { at: 0x7fff2, expect: &[0xff, 0xff], put: &[0xaf, 0x66] },
                    ],
                },
                moves: true,
            },
        ],
    },
    Tweak {
        id: "extra-lives",
        label: "Extra lives",
        normal: "20k / 100k",
        hint: "Earn extra lives at 10,000 points and every 50,000 after, instead of 20,000 and 100,000.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "10k / 50k",
                suggest: None,
                patch: Patch {
                    id: "extra-lives",
                    edits: &[
                        Edit {
                            at: 0x9c8,
                            expect: &[0x21, 0xfc, 0x00, 0x00, 0x07, 0xd0, 0x98, 0x1e],
                            put: &[0x21, 0xfc, 0x00, 0x00, 0x03, 0xe8, 0x98, 0x1e],
                        },
                        Edit {
                            at: 0x62a,
                            expect: &[0x06, 0xb8, 0x00, 0x00, 0x27, 0x10, 0x98, 0x1e],
                            put: &[0x06, 0xb8, 0x00, 0x00, 0x13, 0x88, 0x98, 0x1e],
                        },
                        Edit {
                            at: 0x7d8,
                            expect: &[0x06, 0xb8, 0x00, 0x00, 0x27, 0x10, 0x98, 0x1e],
                            put: &[0x06, 0xb8, 0x00, 0x00, 0x13, 0x88, 0x98, 0x1e],
                        },
                        Edit {
                            at: 0x68fa,
                            expect: &[0x06, 0xb8, 0x00, 0x00, 0x27, 0x10, 0x98, 0x1e],
                            put: &[0x06, 0xb8, 0x00, 0x00, 0x13, 0x88, 0x98, 0x1e],
                        },
                        Edit { at: 0x7fff4, expect: &[0xff, 0xff], put: &[0x3e, 0x7f] },
                    ],
                },
                moves: true,
            },
        ],
    },
];
