// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "kid-chameleon",
    title: "Kid Chameleon",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Run"), ("B", "Jump"), ("C", "Helmet's move")]),
    touch_names: Table(&[("A", "Run"), ("B", "Jump"), ("C", "Move"), ("Start", "Start")]),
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
        title: "Kid Chameleon",
        codes: &["MK-1010"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "28B904000B2863B6760531807760B571F1A5FC1D",
                version: Some("US/Europe (Steam)"),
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
