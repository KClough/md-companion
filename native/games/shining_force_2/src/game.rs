// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "shining-force-2",
    title: "Shining Force II",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: Some("In the game <b>A</b> and <b>C</b> choose and <b>B</b> goes back."),
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Shining Force II",
        codes: &["MK-1315"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "22DEFC2E8E6C1DBB20421B906796538725B3D893",
                version: Some("US (Steam)"),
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
        id: "walking",
        label: "Walking speed",
        normal: "Normal",
        hint: "Fast: Bowie walks twice as fast in towns and on the world map. Battles, the caravan and the raft keep their speed.",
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
                            at: 0x52f4,
                            expect: &[0x31, 0x42, 0x00, 0x04, 0x67, 0x06, 0x31, 0x7c, 0x01, 0x80, 0x00, 0x08],
                            put: &[0x4e, 0xb9, 0x00, 0x04, 0x3f, 0x00, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0x43f00,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[
                                0x0c, 0x38, 0x00, 0xff, 0xf7, 0x12, 0x66, 0x04, 0xd4, 0x42, 0xd6, 0x43, 0x31, 0x42,
                                0x00, 0x04, 0x67, 0x06, 0x31, 0x7c, 0x01, 0x80, 0x00, 0x08, 0x4e, 0x75,
                            ],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "encounters",
        label: "Random encounters",
        normal: "Normal",
        hint: "Off: world-map battles you have won never come back; story battles still happen. Two thirds, Half and A third keep about that share of them.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Off",
                suggest: None,
                patch: Patch {
                    id: "no-random-battles",
                    edits: &[Edit { at: 0x47882, expect: &[0x66, 0x04, 0x72, 0xff], put: &[0x60, 0x04, 0x72, 0xff] }],
                },
                moves: false,
            },
            Choice {
                value: "two-thirds",
                label: "Two thirds",
                suggest: Some(Suggest { rule: "rewards", value: "x1.5" }),
                patch: Patch {
                    id: "two-thirds-random-battles",
                    edits: &[Edit { at: 0x4787a, expect: &[0x7c, 0x08], put: &[0x7c, 0x0c] }],
                },
                moves: false,
            },
            Choice {
                value: "half",
                label: "Half",
                suggest: Some(Suggest { rule: "rewards", value: "on" }),
                patch: Patch {
                    id: "half-random-battles",
                    edits: &[Edit { at: 0x4787a, expect: &[0x7c, 0x08], put: &[0x7c, 0x10] }],
                },
                moves: false,
            },
            Choice {
                value: "third",
                label: "A third",
                suggest: Some(Suggest { rule: "rewards", value: "x3" }),
                patch: Patch {
                    id: "third-random-battles",
                    edits: &[Edit { at: 0x4787a, expect: &[0x7c, 0x08], put: &[0x7c, 0x18] }],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "rewards",
        label: "Battle rewards",
        normal: "Normal",
        hint: "Multiplies the experience and gold from each action in battle, as shown. Chests are unchanged.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "x2",
                suggest: None,
                patch: Patch {
                    id: "battle-rewards-x2",
                    edits: &[
                        Edit {
                            at: 0xa840,
                            expect: &[0x3c, 0xfc, 0x00, 0x0f, 0x3c, 0xc1],
                            put: &[0x4e, 0xb9, 0x00, 0x04, 0x3e, 0x00],
                        },
                        Edit {
                            at: 0xa846,
                            expect: &[0x32, 0x38, 0xb6, 0x2a, 0x4a, 0x41],
                            put: &[0x4e, 0xb9, 0x00, 0x04, 0x3e, 0x10],
                        },
                        Edit {
                            at: 0x43e00,
                            expect: &[0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff],
                            put: &[0xd2, 0x41, 0x3c, 0xfc, 0x00, 0x0f, 0x3c, 0xc1, 0x4e, 0x75],
                        },
                        Edit {
                            at: 0x43e10,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[
                                0x72, 0x00, 0x32, 0x38, 0xb6, 0x2a, 0xd2, 0x81, 0x0c, 0x81, 0x00, 0x00, 0xff, 0xff,
                                0x63, 0x06, 0x22, 0x3c, 0x00, 0x00, 0xff, 0xff, 0x4a, 0x81, 0x4e, 0x75,
                            ],
                        },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "x1.5",
                label: "x1.5",
                suggest: None,
                patch: Patch {
                    id: "battle-rewards-x1.5",
                    edits: &[
                        Edit {
                            at: 0xa840,
                            expect: &[0x3c, 0xfc, 0x00, 0x0f, 0x3c, 0xc1],
                            put: &[0x4e, 0xb9, 0x00, 0x04, 0x3e, 0x40],
                        },
                        Edit {
                            at: 0xa846,
                            expect: &[0x32, 0x38, 0xb6, 0x2a, 0x4a, 0x41],
                            put: &[0x4e, 0xb9, 0x00, 0x04, 0x3e, 0x50],
                        },
                        Edit {
                            at: 0x43e40,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[0x30, 0x01, 0xe2, 0x48, 0xd2, 0x40, 0x3c, 0xfc, 0x00, 0x0f, 0x3c, 0xc1, 0x4e, 0x75],
                        },
                        Edit {
                            at: 0x43e50,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff,
                            ],
                            put: &[
                                0x72, 0x00, 0x32, 0x38, 0xb6, 0x2a, 0x20, 0x01, 0xe2, 0x88, 0xd2, 0x80, 0x0c, 0x81,
                                0x00, 0x00, 0xff, 0xff, 0x63, 0x06, 0x22, 0x3c, 0x00, 0x00, 0xff, 0xff, 0x4a, 0x81,
                                0x4e, 0x75,
                            ],
                        },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "x3",
                label: "x3",
                suggest: None,
                patch: Patch {
                    id: "battle-rewards-x3",
                    edits: &[
                        Edit {
                            at: 0xa840,
                            expect: &[0x3c, 0xfc, 0x00, 0x0f, 0x3c, 0xc1],
                            put: &[0x4e, 0xb9, 0x00, 0x04, 0x3e, 0x80],
                        },
                        Edit {
                            at: 0xa846,
                            expect: &[0x32, 0x38, 0xb6, 0x2a, 0x4a, 0x41],
                            put: &[0x4e, 0xb9, 0x00, 0x04, 0x3e, 0x90],
                        },
                        Edit {
                            at: 0x43e80,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[0x30, 0x01, 0xd2, 0x41, 0xd2, 0x40, 0x3c, 0xfc, 0x00, 0x0f, 0x3c, 0xc1, 0x4e, 0x75],
                        },
                        Edit {
                            at: 0x43e90,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff,
                            ],
                            put: &[
                                0x72, 0x00, 0x32, 0x38, 0xb6, 0x2a, 0x20, 0x01, 0xd2, 0x81, 0xd2, 0x80, 0x0c, 0x81,
                                0x00, 0x00, 0xff, 0xff, 0x63, 0x06, 0x22, 0x3c, 0x00, 0x00, 0xff, 0xff, 0x4a, 0x81,
                                0x4e, 0x75,
                            ],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
];
