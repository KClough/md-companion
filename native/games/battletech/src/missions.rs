// SPDX-License-Identifier: GPL-3.0-only
//! The five missions, by the game's own mission number ($FFCB36): the order they are played in, and their objectives in
//! our own words, from the game's briefings. The bytes of an objective must all be set for it to be done; the last has
//! none, as the mission ends.

pub struct Mission {
    pub order: i32,
    pub planet: &'static str,
    pub steps: &'static [Step],
}

pub struct Step {
    pub text: &'static str,
    pub flags: &'static [i32],
    /// Against the clock: its seconds are shown while this is the objective now.
    pub timed: bool,
    /// Counted from a word of things left: the word, and how many there are.
    pub left: Option<(i32, i32)>,
}

const fn step(text: &'static str, flags: &'static [i32]) -> Step {
    Step { text, flags, timed: false, left: None }
}

pub static MISSIONS: &[Mission] = &[
    Mission {
        order: 2,
        planet: "Satalice",
        steps: &[
            Step { text: "Destroy both launch sites (timed)", flags: &[0x4ed0], timed: true, left: None },
            step("Destroy the 8 gathering stations", &[0x4ed1]),
            step("Destroy the main assembly plant", &[]),
        ],
    },
    Mission {
        order: 1,
        planet: "Alshain",
        steps: &[
            step("Destroy the radar site, south-east", &[0x4ec0]),
            step("Destroy the aerotech base, east", &[0x4ec1]),
            step("Destroy the mech and tank bays, west", &[0x4ec2]),
            step("Rescue the Star Captain, north-west", &[0x4ec3]),
            step("Destroy the compound's 4 generators", &[0x4ec4]),
            step("Level the compound, north", &[]),
        ],
    },
    Mission {
        order: 4,
        planet: "Avon",
        steps: &[
            Step { text: "Collect the 4 bomb parts", flags: &[0x4ed9, 0x4eda, 0x4edb, 0x4edc], timed: false, left: None },
            Step { text: "Bomb to the wall's metal part (30 s)", flags: &[0x4edd], timed: true, left: None },
            step("Destroy the drop ship plant", &[]),
        ],
    },
    Mission {
        order: 3,
        planet: "Ridderkerk",
        steps: &[
            Step { text: "Destroy the 5 radar jammers", flags: &[0x4ed4], timed: false, left: Some((0x4100, 5)) },
            step("Research centre, in by its weak wall", &[0x4ed5]),
            step("Level the base, down the frozen river", &[]),
        ],
    },
    Mission {
        order: 5,
        planet: "Comstar",
        steps: &[
            Step { text: "Destroy the 2 radar jammers", flags: &[0x4ee1], timed: false, left: Some((0x4100, 2)) },
            step("Collect the gene canisters", &[0x4ee2]),
            step("Destroy the Thunderbolt mech", &[]),
        ],
    },
];
