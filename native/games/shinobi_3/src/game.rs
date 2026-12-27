// SPDX-License-Identifier: GPL-3.0-only
use crate::facts::*;

pub static GAME: Game = Game {
    id: "shinobi-iii",
    title: "Shinobi III: Return of the Ninja Master",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Ninjitsu"), ("B", "Attack"), ("C", "Jump")]),
    touch_names: Table(&[("A", "Ninjitsu"), ("B", "Attack"), ("C", "Jump")]),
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
        title: "Shinobi III: Return of the Ninja Master",
        codes: &["MK-1136"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "1E07D7998E3048FCFBA4238AE96496460E91B3A5",
                version: Some("US"),
                crc32: Some("5381506F"),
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
