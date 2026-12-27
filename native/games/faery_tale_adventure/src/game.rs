// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "faery-tale-adventure",
    title: "The Faery Tale Adventure",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Fight, with a direction"),
        ("B", "Open the menu"),
        ("C", "Do what the menu has chosen"),
    ]),
    touch_names: Table(&[("A", "Fight"), ("B", "Menu"), ("C", "Do")]),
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
        title: "The Faery Tale Adventure",
        codes: &["T-50156"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "5D9A448D741743C7E75E5FE462E0DA0EA3D18A13",
                version: Some("US and Europe (dump)"),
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
