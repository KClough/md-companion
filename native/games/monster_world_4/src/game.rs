// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "monster-world-4",
    title: "Monster World IV",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Call, hold or throw Pepelogoo"),
        ("B", "Strike"),
        ("C", "Jump, and once more in the air with Pepelogoo"),
        ("Start", "Items"),
    ]),
    touch_names: Table(&[("A", "Pepe"), ("B", "Strike"), ("C", "Jump")]),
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
/// The translations carry the codes of other builds and often keep the original's checksum, so only these files are known.
/// Four of them still have the check that wants the Japanese console ($3187).
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Monster World IV",
        codes: &[],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "7896311B5CCB3CEF49D73A0A91F5B4566D6CC92D",
                version: Some("Official English (Genesis Mini)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "6C90E14B6DD1CE6FC33F74DC624EDC2E00FC5038",
                version: Some("Official English (Virtual Console)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "46BA5E8775A2223FE5056F54555D9CAA7D04F4E1",
                version: Some("Japan"),
                crc32: None,
                region: Some("japan"),
                refused: None,
            },
            File {
                sha1: "9ACE4F764FA9F66AAD11C52DD7E5F3A2A6CABB03",
                version: Some("Fan English 1.02"),
                crc32: None,
                region: Some("japan"),
                refused: None,
            },
            File {
                sha1: "35910C20FF610072DA75F56364E68E6E6E8E3E1E",
                version: Some("Fan English 1.0"),
                crc32: None,
                region: Some("japan"),
                refused: None,
            },
            File {
                sha1: "9B494C054800DA7206F2E7BB4ECC2E2E89FE4421",
                version: Some("Fan English (f1)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "0802DD5E90825D613DF25986AC5925AFE2F902F6",
                version: Some("Fan English (f2)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "4C320A393F5AB943BD3919F1181E140A535B714E",
                version: Some("Fan French"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "4048823B013E48B11F69726279314BF97F6941EA",
                version: Some("Fan Russian"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "11DDA44294B0817AC936DDF87AAE44A36985E8A1",
                version: Some("Japan (f1+1C)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "C42E6D28C420C1834B122C03BD006A105CFCA6CA",
                version: Some("Japan (f1+2C)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "FD0010A0BE5FE7DFDBAE0EB6426D1ABF68A4C086",
                version: Some("Japan (f1)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "77856977F491821BBC30239119F5BC8C76A17A85",
                version: Some("Japan (f2)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "930E3482EC330B3985BFC4E5775021464941F98C",
                version: Some("Japan (f3)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "F57A7D39A65D99EAF16241DE5E24827743707822",
                version: Some("Japan (h1C)"),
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
        id: "walking",
        label: "Walking speed",
        normal: "Normal",
        hint: "Asha walks a quarter faster on foot; jumps and special movement are unchanged.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Faster",
                suggest: None,
                patch: Patch {
                    id: "faster-walking",
                    edits: &[
                        Edit { at: 0x119f0, expect: &[0x0c, 0x40, 0x02, 0x00], put: &[0x0c, 0x40, 0x02, 0x80] },
                        Edit {
                            at: 0x119f6,
                            expect: &[0x39, 0x7c, 0x02, 0x00, 0xa4, 0x2e],
                            put: &[0x39, 0x7c, 0x02, 0x80, 0xa4, 0x2e],
                        },
                        Edit { at: 0x119fe, expect: &[0x0c, 0x40, 0xfe, 0x00], put: &[0x0c, 0x40, 0xfd, 0x80] },
                        Edit {
                            at: 0x11a04,
                            expect: &[0x39, 0x7c, 0xfe, 0x00, 0xa4, 0x2e],
                            put: &[0x39, 0x7c, 0xfd, 0x80, 0xa4, 0x2e],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "gold",
        label: "Gold from coins",
        normal: "Normal",
        hint: "Coins and gold bags picked up are worth twice as much.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Doubled",
                suggest: None,
                patch: Patch {
                    id: "more-gold",
                    edits: &[
                        Times { at: 0x298c6, expect: &[0x00, 0x00, 0x00, 0x01, 0x00, 0x03, 0x00, 0x06], words: 22, by: 2 },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "drops",
        label: "Life Drops per heart",
        normal: "10",
        hint: "Every five Life Drops grant a blue heart instead of ten, up to the normal limit.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "5",
                suggest: None,
                patch: Patch {
                    id: "five-drops",
                    edits: &[
                        Edit {
                            at: 0x29916,
                            expect: &[0x0c, 0x78, 0x00, 0x0a, 0xda, 0x7c],
                            put: &[0x0c, 0x78, 0x00, 0x05, 0xda, 0x7c],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
];
