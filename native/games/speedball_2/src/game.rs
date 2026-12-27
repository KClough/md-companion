// SPDX-License-Identifier: GPL-3.0-only
//! Names, copies and buttons of Speedball 2: Brutal Deluxe.
use shared::facts::*;

pub static GAME: Game = Game {
    id: "speedball-2",
    title: "Speedball 2: Brutal Deluxe",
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
        title: "Speedball 2: Brutal Deluxe",
        codes: &["T-69026", "T-70086"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "4598F1714FD05E74AB758C09263F7948C8CA1883",
                version: Some("US (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "9C989B31DE7DE38BC488F825575B7F6C1DB9DBEE",
                version: Some("Europe (dump)"),
                crc32: None,
                region: Some("europe"),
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

pub static TWEAKS: &[Tweak] = &[];
