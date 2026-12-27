// SPDX-License-Identifier: GPL-3.0-only
//! Names, copies and buttons of Rock n' Roll Racing.
use shared::facts::*;

pub static GAME: Game = Game {
    id: "rock-n-roll-racing",
    title: "Rock n’ Roll Racing",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Front weapon"),
        ("B", "Accelerate"),
        ("C", "Rear weapon"),
        ("X", "Nitro or jump"),
        ("Y", "Front weapon"),
        ("Z", "Rear weapon"),
        ("Mode", "Sharp turn, with left or right"),
    ]),
    touch_names: Table(&[
        ("A", "Fire"),
        ("B", "Gas"),
        ("C", "Drop"),
        ("X", "Boost"),
        ("Y", "Fire"),
        ("Z", "Drop"),
        ("Mode", "Sharp"),
    ]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[
        ("X", &["7"]),
        ("Y", &["5"]),
        ("Z", &["4"]),
        ("Mode", &["3"]),
        ("rewind", &["10"]),
        ("fast", &["11"]),
        ("panelNext", &[""]),
    ]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Rock n’ Roll Racing",
        codes: &["T-125056"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "9793572B6D64C85C1ADD0721C3BE388AC18777D6",
                version: Some("US (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "C4D84425C007711F006A67D6577FD90F421605E5",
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
