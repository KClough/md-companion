// SPDX-License-Identifier: GPL-3.0-only
//! The way through the story, in our own words, and what is easily missed on it. Holds spoilers.
//!
//! Which step is done is read from the game's own progress flags, as the public disassembly SF2DISASM names them; where each
//! hidden member and thing is comes from the walkthrough at pixelguides.org, told in our own words.

use crate::decode::flag;

pub struct Step {
    /// The flag that says it is done; a battle's is its own.
    pub done: i32,
    pub way: &'static [&'static str],
    pub battle: Option<i32>,
}

pub struct Hint {
    pub flag: i32,
    pub from: i32,
    pub r#where: &'static str,
    pub until: Option<i32>,
}

pub const WON: i32 = 500;
/// Every step, in order. The one to take now is the one after the last that is done.
pub static STEPS: &[Step] = &[
    Step {
        done: 600,
        way: &[
            "Go to school. Speak to Sarah, then to Sir Astral downstairs, and sit down beside Chester.",
            "When Astral is called to the castle, agree to go after him.",
        ],
        battle: None,
    },
    Step {
        done: 608,
        way: &["Go up to the king's bedroom in the castle, then follow Astral and agree to go to the tower with him."],
        battle: None,
    },
    Step { done: 501, way: &["The Ancient Tower lies outside the town. Walk in with Astral."], battle: Some(1) },
    Step {
        done: 610,
        way: &["Go back to the king's bedroom with Astral, then hear what the king asks of you."],
        battle: None,
    },
    Step {
        done: 502,
        way: &["Buy what you need, then leave Granseal by the west gate for Hawel's house."],
        battle: Some(2),
    },
    Step {
        done: 503,
        way: &["Go north-east to Yeel and speak to Kazin. Leave the town on the north side."],
        battle: Some(3),
    },
    Step { done: 650, way: &["Hawel's house is to the north-west. Go in."], battle: None },
    Step { done: 504, way: &["Step out of Hawel's house with Kazin."], battle: Some(4) },
    Step {
        done: 662,
        way: &[
            "In the cell, stand beside Jaha. When Slade has opened the doors, walk to the stairs: a way down opens.",
        ],
        battle: None,
    },
    Step { done: 505, way: &["Follow the tunnel under Galam Castle, then climb to the way out."], battle: Some(5) },
    Step { done: 506, way: &["Shop in Galam, then go home to Granseal."], battle: Some(6) },
    Step { done: 507, way: &["Follow Astral and Lemon into the Ancient Tower."], battle: Some(7) },
    Step {
        done: 700,
        way: &[
            "The town breaks up. Go through the broken back wall of the school, down to the pier, and speak to the captain on the ship.",
        ],
        battle: None,
    },
    Step { done: 703, way: &["Below deck, pick up the plank and carry it up to the deck."], battle: None },
    Step {
        done: 508,
        way: &["Look for the worker who has not come back from the cliff in the north."],
        battle: Some(8),
    },
    Step {
        done: 702,
        way: &["A year has gone by. Go to the king in New Granseal Castle and hear Peter out."],
        battle: None,
    },
    Step { done: 509, way: &["Take the road from New Granseal to Ribble."], battle: Some(9) },
    Step {
        done: 709,
        way: &["In Ribble, go to the elder's house in the north: Peter clears you there."],
        battle: None,
    },
    Step { done: 510, way: &["Take the road east from Ribble."], battle: Some(10) },
    Step { done: 511, way: &["Go into the dark cave in the mountains."], battle: Some(11) },
    Step {
        done: 512,
        way: &["Leave the cave in the west for Polca. The way to Bedoe climbs Mount Volcano, north-west of Polca."],
        battle: Some(12),
    },
    Step { done: 722, way: &["In Bedoe, speak to the king, then to Volcanon."], battle: None },
    Step { done: 513, way: &["Go back down to Polca."], battle: Some(13) },
    Step {
        done: 718,
        way: &["Speak to the mayor of Polca until the raft is yours. Take Oddler along when he runs after you."],
        battle: None,
    },
    Step {
        done: 514,
        way: &["Sail south, then east where the river forks, and land by the north-east bend."],
        battle: Some(14),
    },
    Step {
        done: 729,
        way: &["In the cave on the right lives Petro's grandfather. Speak to him until he comes along."],
        battle: None,
    },
    Step { done: 515, way: &["Sail west to the shrine by the river fork. The old man opens it."], battle: Some(15) },
    Step {
        done: 731,
        way: &["Take the Wooden Panel from upstairs in the shrine. Sail to Ribble, stand at the tree and use it."],
        battle: None,
    },
    Step {
        done: 516,
        way: &[
            "Take the Achilles Sword from the chest under Ribble and keep it with Bowie. Then sail south, past the shrine.",
        ],
        battle: Some(16),
    },
    Step {
        done: 725,
        way: &["In Hassan, speak to Rohde upstairs in the southern house with the Achilles Sword on you."],
        battle: None,
    },
    Step { done: 517, way: &["Go west from Hassan."], battle: Some(17) },
    Step {
        done: 518,
        way: &["Go into the shrine in the west. Bowie must wear the Achilles Sword: nothing else hurts Taros."],
        battle: Some(18),
    },
    Step {
        done: 65,
        way: &["Rohde finds the Caravan here. It carries spare members and things for you."],
        battle: None,
    },
    Step {
        done: 519,
        way: &[
            "Take the Caravan west along the river to the Elven Village, in the light green wood. Leave it on the west side.",
        ],
        battle: Some(19),
    },
    Step { done: 520, way: &["Go on to the pond."], battle: Some(20) },
    Step { done: 521, way: &["Leave the pond and come back: Elric opens a passage. Go through it."], battle: Some(21) },
    Step {
        done: 777,
        way: &["Go to Creed's Mansion. On the desk you are small: speak to the king of the Desktop Kingdom."],
        battle: None,
    },
    Step { done: 522, way: &["Fight the king's chess army."], battle: Some(22) },
    Step {
        done: 779,
        way: &["Take the Cotton Balloon. Speak to the guard at the south-east edge and use it."],
        battle: None,
    },
    Step { done: 523, way: &["Go into the crack in the north-east wall and down to Willard."], battle: Some(23) },
    Step {
        done: 787,
        way: &[
            "Follow Creed down to the Evil Spirit, take the fairy along, and choose one of the four who wait upstairs.",
        ],
        battle: None,
    },
    Step {
        done: 761,
        way: &["Bring the fairy to the sick dwarf in the mine by the river. The dwarves give you the Cannon."],
        battle: None,
    },
    Step {
        done: 804,
        way: &["Go home to New Granseal and see Astral. The dwarf by the weapon shop has the Dynamite."],
        battle: None,
    },
    Step { done: 524, way: &["Leave New Granseal for the north."], battle: Some(24) },
    Step { done: 750, way: &["At the cave in the north-east Rohde shoots the way open."], battle: None },
    Step { done: 525, way: &["Go through the cave in the north."], battle: Some(25) },
    Step {
        done: 526,
        way: &["Leave the cave in the east, stop in Ketto, then take the path north to the beach."],
        battle: Some(26),
    },
    Step { done: 527, way: &["See the king of Pacalon, then go on to the north."], battle: Some(27) },
    Step { done: 528, way: &["Go east to the bridge."], battle: Some(28) },
    Step { done: 529, way: &["Rest in Tristan, then go to Mitula's Shrine."], battle: Some(29) },
    Step { done: 530, way: &["Heal in Tristan if you need it, then go into the shrine."], battle: Some(30) },
    Step { done: 811, way: &["Go back to Pacalon Castle and speak to Frayja, who wants to go to Moun."], battle: None },
    Step { done: 531, way: &["Leave Pacalon for the south."], battle: Some(31) },
    Step { done: 532, way: &["Go on towards Moun."], battle: Some(32) },
    Step { done: 831, way: &["Go to Moun, in the north-west. Frayja opens the gate."], battle: None },
    Step { done: 533, way: &["Fight your way through Moun."], battle: Some(33) },
    Step {
        done: 534,
        way: &["Leave Moun in the west and walk along the great bird, from its tail."],
        battle: Some(34),
    },
    Step {
        done: 999,
        way: &[
            "Go in at the bird's head and use the Sky Orb at the front. You then leave Parmecia: look at what is hidden first.",
        ],
        battle: None,
    },
    Step {
        done: 535,
        way: &["The Dojo is south-west of the ship. Go south through the grass to the beach, then west."],
        battle: Some(35),
    },
    Step { done: 911, way: &["In Roft, go to Petro's house in the north-west."], battle: None },
    Step { done: 536, way: &["Leave Roft for the south."], battle: Some(36) },
    Step { done: 537, way: &["Go on towards Galam."], battle: Some(37) },
    Step { done: 538, way: &["Heal and shop in Galam Castle, then go south."], battle: Some(38) },
    Step {
        done: 940,
        way: &["Go west into Yeel. Find the piano and play it: a way down opens in the church."],
        battle: None,
    },
    Step { done: 539, way: &["Leave Yeel for the south."], battle: Some(39) },
    Step {
        done: 902,
        way: &["Go east into the cave. The jewels open the shrine: pull out the Force Sword."],
        battle: None,
    },
    Step {
        done: 930,
        way: &["Go round the great hole where Granseal stood, to the devil's head of stone, and use the Force Sword."],
        battle: None,
    },
    Step {
        done: 540,
        way: &["Take the lower ways through the labyrinth, not the slides, north to the door."],
        battle: Some(40),
    },
    Step { done: 541, way: &["Heal and save with Creed at the foot of the tower, then climb."], battle: Some(41) },
    Step { done: 542, way: &["Heal with Creed once more, then go up to King Galam."], battle: Some(42) },
    Step {
        done: 543,
        way: &["Zeon himself. Heal and save first: Egress takes you out if you need it."],
        battle: Some(43),
    },
];
pub const OVER_THE_SEA: i32 = 700;
pub const BACK_HOME: i32 = 999;
pub static HINTS: &[Hint] = &[
    // What a second class takes.
    Hint { flag: 143, from: 702, r#where: "New Granseal, the headquarters: search the eagle shield.", until: None },
    Hint { flag: 146, from: 511, r#where: "The dark cave east of Ribble: the chest on the right.", until: None },
    Hint {
        flag: 158,
        from: 65,
        r#where: "Elven Village, the nearest house: the right bookshelf upstairs.",
        until: None,
    },
    Hint {
        flag: 221,
        from: 65,
        r#where: "Elven Village: the north-west corner, round behind the houses.",
        until: None,
    },
    Hint {
        flag: 175,
        from: 526,
        r#where: "Pacalon Castle, the throne room: down the carpet's right edge, search the wall.",
        until: None,
    },
    Hint {
        flag: 186,
        from: 999,
        r#where: "The Dojo: the path left of the entrance, the lone tree near the top.",
        until: None,
    },
    // Mithril.
    Hint {
        flag: 132,
        from: 608,
        r#where: "Behind the Ancient Tower, by the path between the trees on its right.",
        until: Some(700),
    },
    Hint { flag: 213, from: 502, r#where: "South of Granseal: the mountain just left of the cave.", until: Some(700) },
    Hint { flag: 206, from: 662, r#where: "The tunnel out of Galam's jail: the north wall.", until: Some(700) },
    Hint {
        flag: 217,
        from: 507,
        r#where: "The new hole right of the castle steps, before you go to the ship.",
        until: Some(700),
    },
    Hint { flag: 145, from: 709, r#where: "Ribble: search the sandbox.", until: None },
    Hint {
        flag: 188,
        from: 511,
        r#where: "East of the dark cave: over the east bridge, the notch in the mountains.",
        until: None,
    },
    Hint { flag: 201, from: 516, r#where: "Hassan: outside the fence on the west side.", until: None },
    Hint { flag: 154, from: 516, r#where: "Hassan: the upper right barrel on the pier.", until: None },
    Hint { flag: 202, from: 65, r#where: "Elven Village: the south-east corner.", until: None },
    Hint { flag: 163, from: 751, r#where: "The passage Elric opens: the south side.", until: None },
    Hint { flag: 214, from: 521, r#where: "The mountains north-east of Creed's Mansion.", until: None },
    Hint { flag: 176, from: 526, r#where: "Under Pacalon Castle: the hidden way in is outside.", until: None },
    Hint { flag: 169, from: 527, r#where: "North of Pacalon: the tip of the mountain.", until: None },
    Hint { flag: 204, from: 530, r#where: "Mitula's Shrine: the chest in the east.", until: None },
    Hint { flag: 189, from: 999, r#where: "The Dojo: the chest on the far side of the grounds.", until: None },
    // The fire that opens the way to the blacksmith.
    Hint {
        flag: 156,
        from: 65,
        r#where: "The dwarves' mine by the river: search the fire. It opens the way to the blacksmith later on.",
        until: None,
    },
];
pub static PARMECIA: &[i32] = &[143, 145, 146, 154, 156, 158, 163, 169, 175, 176, 188, 201, 202, 204, 214, 221];
/// Where the blacksmith is, once he can be reached.
pub const SMITH_FROM: i32 = 999;
pub const SMITH_WHERE: &str = "North-west of Galam, where the river is narrow by the light green wood: use the Dry Stone. The village is behind it.";

pub fn step_now(ram: &[u8]) -> Option<&'static Step> {
    STEPS.get(STEPS.iter().rposition(|s| flag(ram, s.done)).map_or(0, |n| n + 1))
}

/// The hints in reach now and not taken yet, with what more there is to say of the way.
pub fn hints_now(ram: &[u8]) -> Vec<(&'static Hint, String)> {
    let open = |h: &&Hint| flag(ram, h.from) && !h.until.is_some_and(|f| flag(ram, f)) && !flag(ram, h.flag);
    let back = flag(ram, BACK_HOME);
    let words = |h: &'static Hint| {
        let far = back && PARMECIA.contains(&h.flag);
        (h, format!("{}{}", h.r#where, if far { " Parmecia is reached by the old passage south of Roft." } else { "" }))
    };
    HINTS.iter().filter(open).map(words).collect()
}

/// Those who join only when looked for: the member, from which flag on and up to which, and where.
const RECRUITS: [(i32, i32, Option<i32>); 15] = [
    (6, WON + 5, Some(WON + 7)),
    (8, 709, None),
    (20, 721, None),
    (12, WON + 18, None),
    (14, 784, Some(BACK_HOME)),
    (15, 784, Some(BACK_HOME)),
    (16, 784, Some(BACK_HOME)),
    (17, 784, Some(BACK_HOME)),
    (21, WON + 30, None),
    (24, WON + 33, None),
    (29, WON + 33, None),
    (25, BACK_HOME, None),
    (26, 911, None),
    (27, 940, None),
    (28, 940, None),
];

/// Who can be found now, and where.
pub fn recruits_now(ram: &[u8]) -> Vec<(i32, &'static str)> {
    let on = |n: i32| flag(ram, n);
    let open = |&&(id, from, until): &&(i32, i32, Option<i32>)| on(from) && !on(id) && !until.is_some_and(on);
    let place = |id: i32| match id {
        6 => "In the house left of the docks in Granseal. Speak there before you follow Astral to the tower.",
        8 => "Near the entrance of Ribble.",
        20 if !on(724) => {
            "In Bedoe, speak to the bird's mother, then stand in the gap between the bushes below the entrance and catch the chick."
        }
        20 if on(WON + 30) => "Walk out of Tristan: the chick you caught comes along.",
        20 => "You caught the chick in Bedoe. It joins in Tristan, after Mitula's Shrine.",
        12 => "In Hassan, right of the gate.",
        14..=17 if on(787) => "Waits at Creed's Mansion: go back there before you fly off in the bird.",
        14..=17 => "At Creed's Mansion: one comes now, the others when you return.",
        21 => "In Mitula's Shrine: look at the statue in the room on the west side.",
        24 => "In the rooms under Moun, on the right.",
        29 if on(835) => "Bring the Arm of Golem to the old passage south of Roft, step on the grate and look at the golem.",
        29 => "Needs the Arm of Golem: ask the girl in Moun, then look in the north-west of the town.",
        25 => "At the Dojo: take the path through the trees to the waterfall.",
        26 => "Joins as you leave Petro's house in Roft.",
        27 => "In Yeel, down the stairs that open in the church.",
        _ => "In the hole in Yeel. Speak, then walk to the way out.",
    };
    RECRUITS.iter().filter(open).map(|r| (r.0, place(r.0))).collect()
}
