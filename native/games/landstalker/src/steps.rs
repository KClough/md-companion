// SPDX-License-Identifier: GPL-3.0-only
//! Holds spoilers. The way through the story, step by step to its end, told in our own words, and help for single rooms.
//! What each flag means and where it is set are facts from the public US disassembly
//! (github.com/lordmir/landstalker_disasm, docs/flags.md and code/scripthandling); the order of the deeds was checked
//! against the public walkthrough of shrines.rpgclassics.com.

use shared::facts::Table;

/// A flag of the game, a thing in the bag, a room entered.
pub enum Done {
    Flag(i32),
    Item(i32),
    Room(i32),
}

pub struct Step {
    pub aim: &'static str,
    pub how: &'static [&'static str],
    pub done: &'static [Done],
    pub rooms: &'static [i32],
    /// Can be left out: passed over as soon as a later step is done.
    pub spare: bool,
    /// One flag a room, in the rooms' order: done when all are, and the nearest one left is next.
    pub each: Option<&'static [i32]>,
}

/// Help told in our own words for rooms where the works alone do not say it.
pub struct Puzzle {
    pub help: &'static str,
    pub answer: &'static str,
    /// Places to mark in the small picture, in cells.
    pub spots: Option<&'static [(i32, i32, &'static str)]>,
}

pub static STEPS: &[Step] = &[
    Step {
        aim: "Get through the cave to the raft",
        how: &[
            "The Map page rings the way out of each room.",
            "At the ledge too high to jump, carry the box up and stand on it.",
        ],
        done: &[Done::Room(592), Done::Flag(0x10)],
        rooms: &[159],
        spare: false,
        each: None,
    },
    Step {
        aim: "Find Prospero in the Waterfall Shrine",
        how: &[
            "Leave Massan and follow the path past the broken bridge to the two pillars.",
            "Inside, a chest upstairs holds the key; two switches by the great pit open the stairs to him.",
        ],
        done: &[Done::Flag(0x0)],
        rooms: &[180],
        spare: false,
        each: None,
    },
    Step {
        aim: "See what goes on in Gumi",
        how: &[
            "The bridge is mended. At the crossroads take the way to Gumi.",
            "The front way in is barred: climb the steps on the left.",
        ],
        done: &[Done::Flag(0x14)],
        rooms: &[601],
        spare: false,
        each: None,
    },
    Step {
        aim: "Take the Idol Stone from the elder's house in Gumi",
        how: &[
            "It lies on top of the furniture: jump up to it.",
        ],
        done: &[Done::Item(49), Done::Flag(0x6)],
        rooms: &[605],
        spare: false,
        each: None,
    },
    Step {
        aim: "Open the Swamp Shrine",
        how: &[
            "Stand before its door and use the Idol Stone from the bag.",
        ],
        done: &[Done::Flag(0x6)],
        rooms: &[433],
        spare: false,
        each: None,
    },
    Step {
        aim: "Beat the Orc Kings and free Fara",
        how: &[
            "They wait at the top of the Swamp Shrine.",
            "Keep a wall behind you, so that they come one at a time.",
        ],
        done: &[Done::Flag(0x15)],
        rooms: &[28],
        spare: false,
        each: None,
    },
    Step {
        aim: "Go back to Massan's elder for the Red Jewel",
        how: &[
            "Fara's grandfather gives it to you.",
        ],
        done: &[Done::Flag(0x22)],
        rooms: &[593],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get the Magic Sword from Kado",
        how: &[
            "Past Gumi, then up the hill of many ledges. Nothing barred: he hands it over.",
        ],
        done: &[Done::Flag(0xdf), Done::Item(1)],
        rooms: &[477],
        spare: true,
        each: None,
    },
    Step {
        aim: "Go to Ryuma",
        how: &[
            "South from the crossroads by the beach.",
            "Talk to the people about the thieves.",
        ],
        done: &[Done::Flag(0x17)],
        rooms: &[610],
        spare: false,
        each: None,
    },
    Step {
        aim: "Stop the water in the Thieves' Hideout",
        how: &[
            "Take the raft at Ryuma's port.",
            "On the third floor jump onto the statue of the goddess: the water runs off.",
        ],
        done: &[Done::Flag(0x3)],
        rooms: &[219],
        spare: false,
        each: None,
    },
    Step {
        aim: "Reach the treasure room of the thieves",
        how: &[
            "Where the water stood, a passage leads to Pockets and the first key.",
            "The knight in the pit hides the second one: the floor in his room gives way.",
        ],
        done: &[Done::Flag(0x21)],
        rooms: &[224],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get the Safety Pass from Ryuma's mayor",
        how: &[
            "He is back in his house.",
        ],
        done: &[Done::Flag(0x23)],
        rooms: &[622],
        spare: false,
        each: None,
    },
    Step {
        aim: "Show the Safety Pass at Mercator's gate",
        how: &[
            "From the crossroads by the beach, away from Ryuma.",
        ],
        done: &[Done::Flag(0x27)],
        rooms: &[454],
        spare: false,
        each: None,
    },
    Step {
        aim: "Ask at the castle gate and at Madame Yard's",
        how: &[
            "Both turn you away. Only when both have done so does the story go on.",
        ],
        done: &[Done::Flag(0x2c)],
        rooms: &[680],
        spare: false,
        each: None,
    },
    Step {
        aim: "Talk to the girl by the castle's moat",
        how: &[
            "Two men come out of the castle. Watch where they go.",
        ],
        done: &[Done::Flag(0x2d)],
        rooms: &[638],
        spare: false,
        each: None,
    },
    Step {
        aim: "Let the fortune teller change your looks",
        how: &[
            "Ask at Madame Yard's once more: a woman there sends you to the fortune teller.",
        ],
        done: &[Done::Flag(0x1c), Done::Flag(0x1d)],
        rooms: &[685],
        spare: false,
        each: None,
    },
    Step {
        aim: "Go into Madame Yard's in your new looks",
        how: &[
            "Follow the woman upstairs.",
        ],
        done: &[Done::Flag(0x1d)],
        rooms: &[680],
        spare: false,
        each: None,
    },
    Step {
        aim: "Meet the Duke in Mercator Castle",
        how: &[
            "The gate is open to you now. The Duke sits in the throne room.",
        ],
        done: &[Done::Flag(0x91)],
        rooms: &[51],
        spare: false,
        each: None,
    },
    Step {
        aim: "See your room in the castle",
        how: &[
            "The maid takes you there.",
        ],
        done: &[Done::Flag(0x92)],
        rooms: &[97],
        spare: false,
        each: None,
    },
    Step {
        aim: "Look round the castle until the banquet",
        how: &[
            "Talk to General Arthur in the training room, then to the woman at the kitchen's door.",
        ],
        done: &[Done::Flag(0x93)],
        rooms: &[83],
        spare: false,
        each: None,
    },
    Step {
        aim: "Go to the banquet",
        how: &[
            "The hall is on the second floor.",
        ],
        done: &[Done::Flag(0x94)],
        rooms: &[85],
        spare: false,
        each: None,
    },
    Step {
        aim: "Sleep in your room",
        how: &[
            "Arthur tells of the Armlet that opens Mir's Tower. Then go to bed.",
        ],
        done: &[Done::Flag(0xa0)],
        rooms: &[97],
        spare: false,
        each: None,
    },
    Step {
        aim: "Solve the eight riddles of the crypt",
        how: &[
            "Its stairs are in the house beside the church. Each grave room is one riddle.",
            "This is the nearest one left. The Goals page has a hint in each.",
        ],
        done: &[Done::Flag(0xb3)],
        rooms: &[655, 654, 653, 659, 658, 657, 652, 648],
        spare: false,
        each: Some(&[0xa8, 0xa9, 0xaa, 0xab, 0xac, 0xad, 0xae, 0xaf]),
    },
    Step {
        aim: "Take the Armlet from the mummy",
        how: &[
            "Over the water by the raft, past one more riddle.",
            "Your sword goes through its body: strike beside it, on its right, where its ghost stands.",
        ],
        done: &[Done::Flag(0xa6), Done::Item(31)],
        rooms: &[651],
        spare: false,
        each: None,
    },
    Step {
        aim: "Walk up to Mir's Tower",
        how: &[
            "Through Mercator's harbour and on by the signs.",
            "The Armlet takes the barrier away by itself.",
        ],
        done: &[Done::Flag(0xb4)],
        rooms: &[475],
        spare: false,
        each: None,
    },
    Step {
        aim: "Answer Mir's three questions",
        how: &[
            "Say yes to all three.",
        ],
        done: &[Done::Flag(0xb7)],
        rooms: &[751],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get the Garlic in Mir's Tower",
        how: &[
            "Its chest stands at the end of a room against the clock.",
            "Press the switch, run to the platform, jump to the block, press the next.",
        ],
        done: &[Done::Item(27), Done::Flag(0xb8)],
        rooms: &[750],
        spare: false,
        each: None,
    },
    Step {
        aim: "Use the Garlic on Miro",
        how: &[
            "Walk up to him and use it from the bag. He runs.",
        ],
        done: &[Done::Flag(0xb8)],
        rooms: &[758],
        spare: false,
        each: None,
    },
    Step {
        aim: "Go after Miro through the wall",
        how: &[
            "He vanishes into a false wall.",
            "Press the switch in the room past the upper left door first: it puts a platform behind that wall.",
        ],
        done: &[Done::Flag(0xb9)],
        rooms: &[762],
        spare: false,
        each: None,
    },
    Step {
        aim: "Climb Mir's Tower to Miro",
        how: &[
            "The rooms of warps are a maze: the way is worked out below.",
            "The key for the locked door lies in the room against the clock.",
        ],
        done: &[Done::Flag(0xbd)],
        rooms: &[782],
        spare: false,
        each: None,
    },
    Step {
        aim: "Beat Mir",
        how: &[
            "Use a Golden Statue, then stay close and keep swinging: he only throws fire from afar.",
        ],
        done: &[Done::Flag(0xbf)],
        rooms: &[784],
        spare: false,
        each: None,
    },
    Step {
        aim: "Take the Purple Jewel",
        how: &[
            "Fall through the hole below Mir's room. Three chests stand there.",
        ],
        done: &[Done::Flag(0xbe)],
        rooms: &[781],
        spare: false,
        each: None,
    },
    Step {
        aim: "Bring the news to the Duke",
        how: &[
            "He sits in the throne room of Mercator Castle.",
        ],
        done: &[Done::Flag(0x98), Done::Flag(0x99)],
        rooms: &[51],
        spare: false,
        each: None,
    },
    Step {
        aim: "Find Moralis in the cells under the castle",
        how: &[
            "Four jars stand in one room: one onto each corner works the lift.",
            "His cell holds a key as well.",
        ],
        done: &[Done::Flag(0x9a)],
        rooms: &[42],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get up out of the castle's cellars",
        how: &[
            "The way leads through the west tower, full of knights, to its top.",
        ],
        done: &[Done::Flag(0x105)],
        rooms: &[35],
        spare: false,
        each: None,
    },
    Step {
        aim: "Help General Arthur",
        how: &[
            "He fights knights in the training room.",
        ],
        done: &[Done::Flag(0x106)],
        rooms: &[84],
        spare: false,
        each: None,
    },
    Step {
        aim: "Open the way to Greenmaze",
        how: &[
            "Strike the suit of armour upstairs: a ladder comes down, and a key lies above it.",
            "Unlock the door in the castle's outer wall and press the switch behind it.",
        ],
        done: &[Done::Flag(0x71)],
        rooms: &[640],
        spare: false,
        each: None,
    },
    Step {
        aim: "Help the hurt dog in Greenmaze",
        how: &[
            "It lies in the western part. Say yes, and Friday gives it an EkeEke.",
        ],
        done: &[Done::Flag(0x120), Done::Flag(0x124)],
        rooms: &[560],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get the Einstein Whistle from Cutter",
        how: &[
            "Follow the dog to its master.",
        ],
        done: &[Done::Flag(0x124)],
        rooms: &[560],
        spare: false,
        each: None,
    },
    Step {
        aim: "Whistle where trees hide the Sun Stone",
        how: &[
            "It shines behind trees in the eastern part.",
            "Stand right before them and use the Einstein Whistle: the dog brings Cutter, who fells them.",
        ],
        done: &[Done::Flag(0x130), Done::Item(30), Done::Flag(0x131)],
        rooms: &[564],
        spare: false,
        each: None,
    },
    Step {
        aim: "Take the Sun Stone",
        how: &[
            "It lies where the trees stood.",
        ],
        done: &[Done::Item(30), Done::Flag(0x131)],
        rooms: &[564],
        spare: false,
        each: None,
    },
    Step {
        aim: "Bring the Sun Stone to Ryuma's lighthouse",
        how: &[
            "The keeper stands at the top.",
        ],
        done: &[Done::Flag(0x131)],
        rooms: &[627],
        spare: false,
        each: None,
    },
    Step {
        aim: "Sail to Verla",
        how: &[
            "Talk to the man at the pier in Mercator's harbour. The ride is free.",
        ],
        done: &[Done::Flag(0x144), Done::Flag(0x140)],
        rooms: &[493],
        spare: false,
        each: None,
    },
    Step {
        aim: "Beat Slasher in the Verla Mines",
        how: &[
            "First floors down, left. A spike ball hall and lifts lead to him.",
            "He leaves a key.",
        ],
        done: &[Done::Flag(0x135)],
        rooms: &[255],
        spare: false,
        each: None,
    },
    Step {
        aim: "Beat Dex in the Verla Mines",
        how: &[
            "Behind the first locked door, by the platforms over the drop.",
            "In the hall with jars, stack them into stairs.",
        ],
        done: &[Done::Flag(0x137)],
        rooms: &[242],
        spare: false,
        each: None,
    },
    Step {
        aim: "Beat Marley and free the miners",
        how: &[
            "Down to the great lava room, then on over the platforms.",
            "The Chrome Breast lies in a corner of the lava room: take it on the way.",
        ],
        done: &[Done::Flag(0x140)],
        rooms: &[269],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get the Thunder Sword from Verla's well",
        how: &[
            "The people are home again. Jump down the well and look round.",
        ],
        done: &[Done::Item(3)],
        rooms: &[711],
        spare: true,
        each: None,
    },
    Step {
        aim: "Go through the mines to Destel",
        how: &[
            "At the bottom of the mines the statues have moved off a door. Up the stairs and out.",
        ],
        done: &[Done::Room(726), Done::Flag(0x150)],
        rooms: &[726],
        spare: false,
        each: None,
    },
    Step {
        aim: "Go to the lake behind Destel",
        how: &[
            "Out at the back of the town, up the steps, then on to the pier.",
        ],
        done: &[Done::Flag(0x147), Done::Flag(0x150)],
        rooms: &[488],
        spare: false,
        each: None,
    },
    Step {
        aim: "Watch the Duke from the hill",
        how: &[
            "Along the shore, then up the hill at its end.",
        ],
        done: &[Done::Flag(0x150)],
        rooms: &[525],
        spare: false,
        each: None,
    },
    Step {
        aim: "Beat the Stone Warrior in Destel Well",
        how: &[
            "The well in Destel is open now.",
            "Be in the air when he strikes the floor, or you stand frozen. A Golden Statue shortens the fight.",
            "He leaves the Healing Boots.",
        ],
        done: &[Done::Flag(0x1a3)],
        rooms: &[288],
        spare: false,
        each: None,
    },
    Step {
        aim: "Freeze the lava lake",
        how: &[
            "Two Statues of Gaia lie in the cave with the goddess.",
            "Use one of them right before the goddess.",
        ],
        done: &[Done::Flag(0x13a)],
        rooms: &[522],
        spare: false,
        each: None,
    },
    Step {
        aim: "Find the Duke in the Lake Shrine",
        how: &[
            "The statues in the halls point the way: follow where they look.",
            "Golden golems cannot be beaten: stay away from them until a switch comes up.",
        ],
        done: &[Done::Flag(0x155)],
        rooms: &[348],
        spare: false,
        each: None,
    },
    Step {
        aim: "Fetch the Fireproof boots under Massan",
        how: &[
            "Mir gave you the Axe Magic. Cut the two sacred trees in Massan and drop down the hole.",
            "They make the fight with Ifrit far easier.",
        ],
        done: &[Done::Item(5)],
        rooms: &[807],
        spare: true,
        each: None,
    },
    Step {
        aim: "Cross the mountains and meet Zak",
        how: &[
            "Cut the sacred trees at Greenmaze's edge.",
            "He stops you on the great bridge.",
        ],
        done: &[Done::Flag(0x157), Done::Flag(0x138)],
        rooms: &[486],
        spare: false,
        each: None,
    },
    Step {
        aim: "Beat Zak",
        how: &[
            "North of the bridge, at the top.",
            "Step aside when he dives, and strike from afar with the Sword of Ice.",
        ],
        done: &[Done::Flag(0x138), Done::Flag(0x156)],
        rooms: &[492],
        spare: false,
        each: None,
    },
    Step {
        aim: "Use Gola's Eye at the statue below the bridge",
        how: &[
            "Stand before the great statue and use the Eye from the bag. Then step on the plate it uncovers.",
        ],
        done: &[Done::Flag(0x156)],
        rooms: &[486],
        spare: false,
        each: None,
    },
    Step {
        aim: "Follow the Duke through King Nole's Cave",
        how: &[
            "The way you came at the very start, with foes in it now.",
            "Past the boulders a door stands open.",
        ],
        done: &[Done::Flag(0x139)],
        rooms: &[170],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get the Lantern in King Nole's Labyrinth",
        how: &[
            "Step on the plate to Kazalt, stock up there, and leave at its lower end.",
            "In the dark rooms keep to the walls.",
        ],
        done: &[Done::Item(26)],
        rooms: &[387],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get the Iron Boots",
        how: &[
            "Drop down the large hole behind the first locked door, and light the dark room there.",
        ],
        done: &[Done::Item(6)],
        rooms: &[374],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get the Sword of Gaia",
        how: &[
            "Back near the entrance, walk over the spikes in the Iron Boots.",
            "Outside, cut the four trees and drop down the hole under them.",
        ],
        done: &[Done::Item(4)],
        rooms: &[363],
        spare: true,
        each: None,
    },
    Step {
        aim: "Beat Ifrit",
        how: &[
            "Wear the Fireproof boots and stand on the lava in the middle.",
            "Use a Golden Statue, and shake the room with the Sword of Gaia each time he comes up.",
        ],
        done: &[Done::Flag(0x1c5)],
        rooms: &[404],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get the Snow Spikes",
        how: &[
            "In the shaft with the floating hands: fall, and steer onto the one that holds them.",
            "Three rooms fall into each other, so you can try again.",
        ],
        done: &[Done::Item(8)],
        rooms: &[418],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get two Logs",
        how: &[
            "Talk to the gnome who bars the stairs; he steps aside.",
            "Cut the sacred tree above and take both Logs.",
        ],
        done: &[Done::Item(47), Done::Flag(0x158)],
        rooms: &[415],
        spare: false,
        each: None,
    },
    Step {
        aim: "Build a raft",
        how: &[
            "In the Snow Spikes cross the ice, go down the hole, and use a Log at the water's edge.",
        ],
        done: &[Done::Flag(0x158)],
        rooms: &[406],
        spare: false,
        each: None,
    },
    Step {
        aim: "Build the second raft",
        how: &[
            "Use the other Log at the water's edge.",
        ],
        done: &[Done::Flag(0x159)],
        rooms: &[409],
        spare: false,
        each: None,
    },
    Step {
        aim: "Beat Spinner",
        how: &[
            "Stay out of his way while he rolls: nothing hurts him then.",
            "A Golden Statue and the Sword of Gaia hit him from afar.",
        ],
        done: &[Done::Flag(0x1c0)],
        rooms: &[410],
        spare: false,
        each: None,
    },
    Step {
        aim: "Beat Miro once more",
        how: &[
            "Behind the last locked door. Its key lies past Spinner, near the Hyper Breast.",
            "Drive him into a corner and keep swinging.",
        ],
        done: &[Done::Flag(0x1c2)],
        rooms: &[417],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get through King Nole's Palace",
        how: &[
            "Four guards wait one after the other in the cellar. Keep a Golden Statue for the Gold Warrior and one for Spinner.",
            "Gola's Nail, Horn and Fang open the last door.",
        ],
        done: &[Done::Room(421)],
        rooms: &[421],
        spare: false,
        each: None,
    },
    Step {
        aim: "Beat King Nole, and what comes after",
        how: &[
            "Nole: a Golden Statue and the Sword of Gaia the moment he appears. His axe takes the most of all.",
            "Then Gola: strike when the head comes low, jump when it is high and the ground shakes.",
        ],
        done: &[],
        rooms: &[111],
        spare: false,
        each: None,
    },
];
pub static PUZZLES: Table<i32, Puzzle> = Table(&[
    (
        22,
        Puzzle {
            help: "The rolling balls must not have the run of the floor.",
            answer: "Put one crate in front of the two balls while they are at the far end. Throw the other onto the first light switch, then use the first crate on the second.",
            spots: None,
        },
    ),
    (
        27,
        Puzzle {
            help: "Do not beat the orcs too soon.",
            answer: "Let an orc step on the switch and slip through the door meanwhile.",
            spots: None,
        },
    ),
    (
        274,
        Puzzle {
            help: "Four holes and three crates: you are the fourth weight.",
            answer: "Stand in a hole, jump out, turn round at once and drop a crate in. After the third, jump into the last hole yourself.",
            spots: None,
        },
    ),
    (
        304,
        Puzzle {
            help: "The golden golems cannot be beaten.",
            answer: "Keep running round them until a switch comes up, and step on it: they stop for good.",
            spots: None,
        },
    ),
    (
        318,
        Puzzle {
            help: "Leave through the one door that is not barred.",
            answer: "Take the four things first. You can fall in here again by the pit above.",
            spots: None,
        },
    ),
    (
        367,
        Puzzle {
            help: "Something must lie on the switch.",
            answer: "Carry the crate over and throw it onto the switch: a lift comes for the far doors.",
            spots: None,
        },
    ),
    (
        391,
        Puzzle {
            help: "Each foe keeps one switch.",
            answer: "Beat all three for the switches. Then put the crate on the switch for the stairs you want: the middle one goes on, the others lead down to the sides.",
            spots: None,
        },
    ),
    (
        418,
        Puzzle {
            help: "The hands float in the shaft.",
            answer: "Fall from the edge near the marked hand and steer onto it.",
            spots: Some(&[(30, 43, "1")]),
        },
    ),
    (
        648,
        Puzzle {
            help: "The box is not for the switch: there is none.",
            answer: "Push the box to the grave, jump onto the grave and walk on into the wall.",
            spots: None,
        },
    ),
    (
        650,
        Puzzle {
            help: "The fire can open more than a wound.",
            answer: "Stand so that the fireball flies past you into the doorway: it opens the door.",
            spots: None,
        },
    ),
    (
        651,
        Puzzle {
            help: "Your sword goes through him.",
            answer: "Strike the empty air at his right side: his ghost stands there. Keep at it without a pause.",
            spots: None,
        },
    ),
    (
        652,
        Puzzle {
            help: "Four alike, but one is the dark one.",
            answer: "Beat the dark skeleton first, the others still standing. It is the one at the upper right of the row.",
            spots: Some(&[(21, 18, "1")]),
        },
    ),
    (
        653,
        Puzzle {
            help: "Walk where nobody seems to walk.",
            answer: "Jump up at the steps on the lower right, then on through the air to the marked place.",
            spots: Some(&[(28, 20, "1")]),
        },
    ),
    (
        654,
        Puzzle {
            help: "Her name is the riddle.",
            answer: "Be silent: stand still, do not jump or swing, and wait.",
            spots: None,
        },
    ),
    (
        655,
        Puzzle {
            help: "Three bubbles, and only one order.",
            answer: "Beat the white one first, then the red one, then the yellow one.",
            spots: None,
        },
    ),
    (657, Puzzle { help: "Greed is the trap.", answer: "Open none of the four chests. Stand and wait.", spots: None }),
    (
        658,
        Puzzle {
            help: "Leave the four foes be, and look at the floor by the wall.",
            answer: "Step on one of the marked places.",
            spots: Some(&[(19, 17, "1"), (20, 18, "2"), (19, 19, "3"), (19, 21, "4"), (20, 22, "5"), (19, 23, "6")]),
        },
    ),
    (
        659,
        Puzzle {
            help: "Not by the sword.",
            answer: "Do not swing. Lift the ball and throw it at the foe.",
            spots: None,
        },
    ),
    (
        750,
        Puzzle {
            help: "All of it runs against the clock.",
            answer: "Press the switch, run straight to the platform, jump to the block and press its switch; then run for the chest.",
            spots: None,
        },
    ),
    (
        751,
        Puzzle {
            help: "The gate opens to polite people.",
            answer: "Read the signs and say yes to every question.",
            spots: None,
        },
    ),
    (
        754,
        Puzzle {
            help: "Not every chest is one.",
            answer: "Four of them are Mimics and none here holds a thing: beat what moves and go on.",
            spots: None,
        },
    ),
    (
        802,
        Puzzle {
            help: "She talks too much.",
            answer: "Walk up to her and wait: she presses the wrong switch herself.",
            spots: None,
        },
    ),
]);
pub static LOADS: Table<i32, &str> = Table(&[
    (0x11, "jar"),
    (0x13, "ball"),
    (0x14, "large ball"),
    (0x16, "crate"),
]);
/// What a thing does once its wait is over: when it comes into sight, when it goes, and when it only moves; null for nothing worth a word.
pub static EFFECTS: &[(&[i32], Option<&str>, &str, &str)] = &[
    // A gate that comes into sight has shut behind Nigel.
    (&[0x67, 0x68], None, "a gate opens", "a gate opens"),
    (&[18], Some("a chest appears"), "a chest goes", "a chest comes down"),
    (&[0x54, 0x55], Some("a switch comes up"), "a switch goes", "a switch comes up"),
    (
        &[0x15, 0x4c, 0x59, 0x5a, 0x5d, 0x71, 0x72, 0x53],
        Some("a platform appears"),
        "a platform goes away",
        "a platform moves",
    ),
    (&[0x49, 0x4a, 0x8d, 0x8e], Some("spikes come up"), "spikes go away", "spikes move"),
];
