// SPDX-License-Identifier: GPL-3.0-only
//! What the pages know of the game: names of places, goals and jobs in our own words, and what the cartridge's
//! numbers stand for.

/// The entry of a number.
pub fn find<K: PartialEq, V: Copy>(table: &[(K, V)], key: K) -> Option<V> {
    table.iter().find(|entry| entry.0 == key).map(|entry| entry.1)
}

/// Elements 1 to 14, as short words; 16 is the weapon's own.
pub static ELEMENTS: &[&str] = &[
    "",
    "force",
    "energy",
    "fire",
    "gravity",
    "ice",
    "holy",
    "lightning",
    "holy word",
    "death blow",
    "life",
    "mind",
    "machine",
    "Efess",
    "destruction",
];

pub static WHO: &[&str] = &[
    "",
    "one enemy",
    "all enemies",
    "self",
    "one ally",
    "all allies",
    "one android",
    "all androids",
    "one ally",
    "all allies",
];

pub static PROFESSIONS: &[&str] = &[
    "Hunter",
    "Scholar",
    "Wizard",
    "Motavian",
    "Numan",
    "Android",
    "Priest",
    "Esper",
];

/// What the story's and the guild's things are for, in our own words; their records say nothing of it.
pub static KEY_WORDS: &[(i32, &str)] = &[
    (140, ""),
    (141, "Turns stone back to life: for Zema"),
    (142, "Burns the trees round Garuberk Tower"),
    (143, "Shows where Rykros is"),
    (144, "Revives one android with full HP"),
    (145, "Brings Rocky the dog home (guild job)"),
    (146, "Penguin food"),
    (147, "Cures the sick student (guild job)"),
    (150, "Drives over sand"),
    (151, "Breaks through ice"),
    (152, "Crosses water"),
];

/// The combination attacks' whole names, in the cartridge's order (its own are cut to ten letters).
pub static COMBO_NAMES: &[&str] = &[
    "Paladin Blow",
    "Firestorm",
    "Blizzard",
    "Conduct Thunder",
    "Grand Cross",
    "Silent Wave",
    "Shooting Star",
    "Tri-blaster",
    "Holocaust",
    "Black Hole",
    "Circuit Breaker",
    "Purify Light",
    "Lethal Image",
    "Destruction",
];

pub static STATS: &[&str] = &["STR", "MNT", "AGI", "DEX", "ATK", "DEF", "MDF"];
pub static KINDS: &[&str] = &["Item", "Weapon", "Weapon", "Two-handed", "Two-handed", "Shield", "Head", "Body"];
/// What each item does, in our own words, from the Phantasy Star Wiki's "Items in Phantasy Star IV"
/// table (phantasystar.fandom.com) and, for the guild-job items, the Hunter's Guild page of the
/// Noxium Elysium fan site (rykros.github.io). Genesis version.
pub static EFFECTS: &[(i32, &str)] = &[
    (125, "Restore about 48 HP"),
    (126, "Restore about 96 HP"),
    (127, "Restore about 320 HP"),
    (128, "Cure poison"),
    (129, "Cure paralysis"),
    (130, "Revive a fallen ally, not an android"),
    (131, "Restore about 128 HP to the party"),
    (132, "Teleport to a town"),
    (133, "Leave a dungeon"),
    (134, "Fully revive a fallen ally, not an android"),
    (144, "Fully revive a fallen android"),
    (145, "Lures Rocky the dog home (guild job)"),
    (147, "Cures the missing student (guild job)"),
];

/// The spot's size in blocks for each shape; the four edges and the odd ones are not boxes.
pub static BOXES: &[(i32, [i32; 2])] = &[
    (1, [4, 4]),
    (2, [2, 2]),
    (3, [1, 1]),
    (9, [2, 1]),
    (10, [1, 6]),
    (11, [4, 2]),
    (12, [1, 2]),
    (13, [6, 1]),
    (14, [4, 1]),
];
pub static EDGES: &[(i32, &str)] = &[(4, "left"), (5, "right"), (6, "top"), (7, "bottom")];
/// Entrances the open field only has once the story has put them there (its RefreshMapLayout).
pub static APPEARS: &[(i32, i32)] = &[(183, 0x43), (191, 0x66), (212, 0x82), (256, 218)];
/// Where each planet's ship stands.
pub static SPACEPORTS: &[i32] = &[191, 212];
/// The map (or maps) each goal of `GOALS` is reached in, entry by entry: the maps whose event lists
/// in the cartridge hold the event that ends that step of the story.
pub static GOAL_MAPS: &[&[i32]] = &[
    &[19],
    &[20],
    &[23],
    &[23],
    &[20],
    &[43],
    &[64],
    &[65],
    &[74],
    &[36],
    &[172],
    &[139],
    &[185],
    &[185],
    &[142],
    &[145],
    &[145],
    &[211],
    &[211],
    &[397],
    &[],
    &[288],
    &[351],
    &[408],
    &[409],
    &[409],
    &[366],
    &[366],
    &[354],
    &[212],
    &[388],
    &[391],
    &[409],
    &[415],
    &[357],
    &[154],
    &[154],
    &[154],
    &[153],
    &[],
    &[246, 251],
    &[366],
    &[350],
    &[212],
    &[264],
    &[264],
    &[264],
    &[264],
    &[264],
    &[264],
    &[254],
];

/// One line per Talk entry, in our own words. Entry 35 has no flag in the game's table; its line is kept for completeness.
pub static GOALS: &[&str] = &[
    "Find Alys in the academy.",
    "Find the academy principal and ask about the job.",
    "Go down to the academy basement, where the monsters are.",
    "Search the academy basement with Hahn.",
    "Make the principal explain the capsules in the basement.",
    "Rescue Professor Holt in Birth Valley, north-east of Piata.",
    "Professor Holt is stone: get the Alshline cure in Molcum, south of Zema.",
    "Molcum is lost: get the Alshline in Tonoe, north of Krup.",
    "Find the Alshline in Tonoe's underground warehouse.",
    "Take the Alshline to Zema and cure the professor's team.",
    "Follow Professor Holt into the depths of Birth Valley.",
    "Rescue the android Demi from Zio's Fort, past the quicksand near Mile (go round by the north).",
    "Find Rune for Alys; first get the Land Rover from the Machine Center, south of Krup.",
    "Take the Land Rover from inside the Machine Center.",
    "Cross the quicksand to Ladea Tower and find Rune.",
    "Climb Ladea Tower for the Psycho-wand, to break Zio's barrier.",
    "Get the Psycho-wand before more of Zio's servants come.",
    "Take the Psycho-wand to Nurvus, under Zio's Fort.",
    "The barrier is down: reach Nurvus and stop it.",
    "Go to the satellite Zelan to restart the climate system; Wren is there.",
    "The trouble comes from the satellite Kuran: find a way there.",
    "Find the spaceship: go to Tyler, north-west of Raja's temple (the Ryuon inn is on the way).",
    "The spaceship is under Tyler: look into the grave there.",
    "Fly the Landale to the satellite Kuran and find what is wrong.",
    "Dezolis is still failing: look into the Garuberk Tower.",
    "Kyra went to the Garuberk Tower alone: go after her.",
    "Ask Lutz how to beat the trees: the Esper Mansion is south-east of Meese.",
    "Go into the Esper Mansion and meet Lutz.",
    "Get the Eclipse Torch from Gumbious Temple, west of the Esper Mansion.",
    "The Torch was stolen: go back to the spaceport and find the Air Castle with the Landale.",
    "Explore the Air Castle.",
    "The trio is beaten: find their boss in the Air Castle and take back the Torch.",
    "The Eclipse Torch is back: head for the Garuberk Tower.",
    "The trees are burnt away: enter the Garuberk Tower.",
    "Dark Force is beaten; go and see the pillars of fire towards Gumbious Temple.",
    "Find the Aero-Prism in the Soldiers' Temple; you need a way across the water from Krup.",
    "Take the Hydrofoil from Krup across to the Soldiers' Temple.",
    "With Seth along, hurry to the Soldiers' Temple.",
    "Use the Aero-Prism to find where Rykros is.",
    "Hurry on to Rykros.",
    "Meet the guardians of the Courage Tower and the Strength Tower so Le Roof will speak.",
    "Follow Rune to the Esper Mansion.",
    "Find Elsydeon, the sword waiting in its cave.",
    "An urgent call from Motavia: go there at once.",
    "Everyone is back together: pick who comes along, then face the Profound Darkness.",
    "Final battle (Hahn with you): go and face the Profound Darkness.",
    "Final battle (Gryz with you): go and face the Profound Darkness.",
    "Final battle (Demi with you): go and face the Profound Darkness.",
    "Final battle (Raja with you): go and face the Profound Darkness.",
    "Final battle (Kyra with you): go and face the Profound Darkness.",
    "Chaz is on his own: climb the Anger Tower alone.",
];

pub struct Job {
    pub name: &'static str,
    pub opens: &'static str,
    /// Each step with the flag that ends it; `item`: only while this is not in the bag yet.
    pub steps: &'static [JobSteps],
}

pub struct JobSteps {
    pub flag: i32,
    pub text: &'static str,
    pub item: Option<i32>,
}

pub const HYDROFOIL: &str = "Opens once you have the Hydrofoil.";
pub static JOB: &[Job] = &[
    Job {
        name: "The Ranch Owner",
        opens: "Opens once Alys is with you.",
        steps: &[
            JobSteps { flag: 0x1a, text: "Talk to the ranch owner in Mile.", item: None },
            JobSteps {
                flag: 0x1b,
                text: "Beat the giant sand worm at the ranch in Mile. It is very strong: come back later if it is too much.",
                item: None,
            },
        ],
    },
    Job {
        name: "Tinkerbell's Dog",
        opens: "Opens once you have the Land Rover.",
        steps: &[
            JobSteps { flag: 0x1f, text: "Talk to Rocky's owner at their house in Aiedo.", item: None },
            JobSteps { flag: 0x24, text: "Buy a Shortcake at the bakery in Aiedo.", item: Some(145) },
            JobSteps {
                flag: 0x24,
                text: "Find Rocky the dog with the Shortcake: look in Termi, Krup and Monsen.",
                item: None,
            },
        ],
    },
    Job {
        name: "Missing Student",
        opens: "Opens after the fight with Zio in Nurvus.",
        steps: &[
            JobSteps { flag: 0x27, text: "Talk to the dorm owner in Piata.", item: None },
            JobSteps { flag: 0x28, text: "Find the student in the church in Kadary.", item: None },
            JobSteps { flag: 0x29, text: "She is sick: buy a Perolymate in Termi.", item: Some(147) },
            JobSteps { flag: 0x29, text: "Take the Perolymate to the old man in the inn in Kadary.", item: None },
            JobSteps { flag: 0x2a, text: "Talk to the student in the inn in Kadary.", item: None },
        ],
    },
    Job {
        name: "Fissure of Fear",
        opens: "Opens after the fight with Zio in Nurvus.",
        steps: &[
            JobSteps { flag: 0x2d, text: "Talk to Tallas' mother in Monsen.", item: None },
            JobSteps { flag: 0x2e, text: "Go down the crevice in Monsen.", item: None },
            JobSteps {
                flag: 0x2f,
                text: "Beat the Fract Ooze at the bottom of the crevice and save Tallas.",
                item: None,
            },
        ],
    },
    Job {
        name: "Stain in Life",
        opens: "Opens once you have the Hydrofoil.",
        steps: &[
            JobSteps { flag: 0x79, text: "Talk to the girls' mother in Uzo.", item: None },
            JobSteps { flag: 0x7a, text: "Find the two girls in the prison in Aiedo.", item: None },
            JobSteps { flag: 0x7b, text: "Ask the prison guard in Aiedo about their bail.", item: None },
            JobSteps { flag: 0x7c, text: "Pay the girls' bail to the guard in Aiedo.", item: None },
            JobSteps { flag: 0x7d, text: "Fetch the girls from their cell in Aiedo.", item: None },
        ],
    },
    Job {
        name: "The Dying Boy",
        opens: "Opens once you have the Hydrofoil.",
        steps: &[
            JobSteps { flag: 0xa9, text: "Talk to Culvers in Torinco.", item: None },
            JobSteps { flag: 0xaa, text: "Buy the copy of Alis' Sword in Termi.", item: Some(138) },
            JobSteps { flag: 0xaa, text: "Take Alis' Sword to the sick boy in Torinco.", item: None },
            JobSteps { flag: 0xab, text: "Talk to Culvers in Torinco again.", item: None },
        ],
    },
    Job {
        name: "Man with a Twist",
        opens: "Opens once you have the Hydrofoil.",
        steps: &[
            JobSteps { flag: 0xae, text: "Talk to Sekreas in Torinco.", item: None },
            JobSteps { flag: 0xaf, text: "Beat King Rappy in the Rappy Cave.", item: None },
        ],
    },
    Job {
        name: "Silver Soldier",
        opens: "Opens once you have the Hydrofoil.",
        steps: &[
            JobSteps { flag: 0xb2, text: "Go to Zema and fight the machines there.", item: None },
            JobSteps { flag: 0xb3, text: "Talk to the old man in Zema.", item: None },
            JobSteps { flag: 0xb4, text: "Go to Vahal Fort.", item: None },
            JobSteps { flag: 0xb6, text: "Go through Vahal Fort and beat the Dominators.", item: None },
        ],
    },
];

/// The place each map number is, in plain words: the map numbers are the public disassembly's
/// (squidfeatures/ps4disasm, ps4.constants.asm, the MapID constants), the names our own reading of them.
/// An unused number, or one whose meaning is unclear, has no name.
pub static PLACES: &[&str] = &[
    "Motavia field",
    "Dezolis field",
    "Rykros field",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "Piata",
    "Piata Academy",
    "Piata Academy near Basement",
    "Piata Academy 2F",
    "Academy Principal's Office",
    "Academy Basement",
    "Academy Basement B1",
    "Academy Basement B2",
    "Piata Dorm",
    "Piata Inn",
    "Piata House 1",
    "Piata Item Shop",
    "Piata House 2",
    "Mile",
    "Mile",
    "Mile Weapon Shop",
    "Mile House 1",
    "Mile Item Shop",
    "Mile House 2",
    "Mile Inn",
    "Zema",
    "Zema House 1",
    "Zema Weapon Shop",
    "Zema Inn",
    "Zema House 2",
    "Zema House 2 B1",
    "Zema Item Shop",
    "Birth Valley",
    "Birth Valley B1",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "Krup",
    "Krup Kindergarten",
    "Krup Weapon Shop",
    "Krup Item Shop",
    "Krup House",
    "Krup Inn",
    "Krup Inn 2F",
    "Molcum",
    "Tonoe",
    "Tonoe Storage Room",
    "Tonoe, Gryz's House",
    "Tonoe House 1",
    "Tonoe House 2",
    "Tonoe Inn",
    "Tonoe Basement",
    "Tonoe Basement B1",
    "Tonoe Basement B2",
    "Tonoe Basement B3",
    "Nalya",
    "Nalya House 1",
    "Nalya House 2",
    "Nalya Item Shop",
    "Nalya House 3",
    "Nalya House 4",
    "Nalya House 5",
    "Nalya Inn",
    "Nalya Inn 2F",
    "Aiedo",
    "Aiedo Bakery",
    "Aiedo Bakery B1",
    "Hunters' Guild",
    "Hunters' Guild Storage",
    "Club Dressing Room",
    "Club",
    "Aiedo Weapon Shop",
    "Aiedo Prison",
    "Aiedo House 1",
    "Chaz's House",
    "Aiedo House 2",
    "Aiedo House 3",
    "Aiedo House 4",
    "Aiedo House 5",
    "Aiedo Supermarket",
    "Aiedo Pub",
    "Rocky's House",
    "Aiedo House 6",
    "Aiedo House 7",
    "Kadary",
    "Kadary Church",
    "Kadary Pub",
    "Kadary Pub 2F",
    "Kadary Storage Room",
    "Kadary House 1",
    "Kadary House 2",
    "Kadary House 3",
    "Kadary Item Shop",
    "Kadary Inn",
    "Kadary Inn 2F",
    "Monsen",
    "Monsen Inn",
    "Monsen House 1",
    "Monsen House 2",
    "Monsen House 3",
    "Monsen House 4",
    "Monsen House 5",
    "Monsen Item Shop",
    "Termi",
    "Termi Item Shop",
    "Termi House 1",
    "Termi Weapon Shop",
    "Termi Inn",
    "Termi House 2",
    "Passageway",
    "Zio Fort",
    "Zio Fort",
    "Zio Fort 2F",
    "Zio Fort 3F West",
    "Zio Fort West Tunnel",
    "Zio Fort, Juza's Room",
    "Zio Fort East Tunnel",
    "Zio Fort 3F East",
    "Zio Fort 4F",
    "Zio Fort 5F",
    "Ladea Tower",
    "Ladea Tower 2F",
    "Ladea Tower 3F",
    "Ladea Tower 4F",
    "Ladea Tower 5F",
    "Ladea Tower 6F",
    "Island Cave",
    "Island Cave 2F",
    "Island Cave 2F",
    "Island Cave",
    "Island Cave B1",
    "Island Cave 3F",
    "Island Cave 4F",
    "Soldiers' Temple, Outside",
    "Soldiers' Temple",
    "Valley Maze",
    "Valley Maze",
    "Valley Maze",
    "Valley Maze",
    "Valley Maze",
    "Valley Maze",
    "Valley Maze",
    "Bio-plant",
    "Bio-plant",
    "Bio-plant",
    "",
    "Bio-plant B1",
    "Bio-plant B2",
    "Bio-plant B2",
    "Bio-plant B3",
    "Bio-plant B3",
    "Bio-plant B4",
    "Bio-plant B4",
    "Bio-plant B4",
    "Wreckage",
    "Wreckage",
    "Wreckage",
    "Wreckage 2F",
    "Wreckage 2F",
    "Wreckage 3F",
    "Wreckage 3F",
    "Wreckage 3F",
    "Wreckage 3F",
    "Machine Center",
    "Machine Center B1",
    "Machine Center B1",
    "Plate System",
    "Plate System 2F",
    "Plate System 3F",
    "Plate System 4F",
    "Plate System 5F",
    "Motavia Spaceport",
    "Climate Center",
    "Climate Center 2F",
    "Climate Center 3F",
    "Climate Center 4F",
    "Weapon Plant",
    "Weapon Plant 2F",
    "Weapon Plant 3F",
    "Weapon Plant 4F",
    "Vahal Fort",
    "Vahal Fort 2F",
    "Vahal Fort 3F",
    "Vahal Fort 4F",
    "Nurvus",
    "Nurvus",
    "Nurvus B1",
    "Nurvus B2",
    "Nurvus B3",
    "Nurvus B1 Tunnel",
    "Nurvus B4",
    "Nurvus B4",
    "Dezolis Spaceport",
    "Nurvus B5",
    "Nurvus B3 Tunnel",
    "Nurvus",
    "Valley Maze Outside",
    "Valley Maze Outside",
    "Passageway near Aiedo",
    "Passageway near Kadary",
    "",
    "",
    "",
    "",
    "Uzo",
    "Uzo House 1",
    "Uzo House 2",
    "Uzo Inn",
    "Uzo House 3",
    "Uzo Item Shop",
    "Torinco",
    "Culver's House",
    "Torinco House 1",
    "Torinco House 2",
    "Torinco Item Shop",
    "Torinco Inn",
    "Monsen Cave",
    "Rappy Cave",
    "",
    "",
    "Le Roof's Room",
    "",
    "Strength Tower",
    "Strength Tower 2F",
    "Strength Tower 3F",
    "Strength Tower 4F",
    "Strength Tower 5F",
    "Courage Tower",
    "Courage Tower 2F",
    "Courage Tower 3F",
    "Courage Tower 4F",
    "Courage Tower 5F",
    "Anger Tower",
    "Anger Tower 2F",
    "Anger Tower 3F",
    "",
    "The Edge",
    "The Edge",
    "The Edge",
    "The Edge",
    "The Edge",
    "The Edge",
    "The Edge",
    "The Edge",
    "The Edge",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "Tyler",
    "Tyler House 1",
    "Tyler Weapon Shop",
    "Tyler Item Shop",
    "Tyler House 2",
    "Tyler Inn",
    "Zosa",
    "Zosa House 1",
    "Zosa House 2",
    "Zosa Weapon Shop",
    "Zosa Item Shop",
    "Zosa Inn",
    "Zosa House 3",
    "Meese",
    "Meese House 1",
    "Meese Item Shop 2",
    "Meese Item Shop 1",
    "Meese Weapon Shop",
    "Meese Inn",
    "Meese Clinic",
    "Meese Clinic 2F",
    "",
    "Jut",
    "Jut House 1",
    "Jut House 2",
    "Jut House 3",
    "Jut House 4",
    "Jut House 5",
    "Jut Weapon Shop",
    "Jut Item Shop",
    "Jut House 6",
    "Jut House 6 2F",
    "Jut House 7",
    "Jut House 8",
    "Jut Inn",
    "Jut Church",
    "Ryuon",
    "Ryuon Item Shop",
    "Ryuon Weapon Shop",
    "Ryuon House 1",
    "Ryuon House 2",
    "Ryuon House 3",
    "Ryuon Pub",
    "Ryuon Inn",
    "Raja Temple",
    "Reshel 1",
    "Reshel 2",
    "Reshel 3",
    "Reshel 2 House",
    "Reshel 2 Weapon Shop",
    "Reshel 3 House 1",
    "Reshel 3 Item Shop",
    "Reshel 3 House 2",
    "Reshel 3 Weapon Shop",
    "Reshel 3 Inn",
    "Reshel 3 House 3",
    "Myst Vale",
    "Myst Vale",
    "Myst Vale",
    "Myst Vale",
    "Myst Vale",
    "Elsydeon Cave",
    "Elsydeon Cave B1",
    "Hangar",
    "Gumbious Entrance",
    "Gumbious",
    "Gumbious 2F",
    "Gumbious B1",
    "Gumbious B2",
    "Gumbious B2",
    "Esper Mansion Entrance",
    "Esper Mansion",
    "Esper Mansion West Room",
    "Esper Mansion East Room",
    "Esper Mansion North",
    "Esper Mansion North East Room",
    "Esper Mansion North West Room",
    "Esper Mansion Courtyard",
    "Inner Sanctuary",
    "Inner Sanctuary B1",
    "Air Castle",
    "Air Castle",
    "Air Castle",
    "Air Castle",
    "Air Castle",
    "Air Castle",
    "Air Castle 2F",
    "Air Castle 2F",
    "Air Castle 2F",
    "Air Castle 2F",
    "Air Castle Inner",
    "Air Castle 2F",
    "Air Castle 2F",
    "Air Castle 2F",
    "Air Castle",
    "Air Castle",
    "Air Castle 2F",
    "Air Castle 2F",
    "Air Castle 2F",
    "Air Castle 3F",
    "Air Castle, XeA-Thoul's Room",
    "Air Castle Inner B1",
    "Air Castle Inner B1",
    "Air Castle Inner B1",
    "Air Castle Inner B2",
    "Air Castle Inner B3",
    "Air Castle Inner B4",
    "Air Castle Inner B5",
    "Zelan Space",
    "Zelan",
    "Zelan 2F",
    "Kuran Space",
    "Kuran",
    "Kuran 2F",
    "Kuran 3F",
    "Kuran 2F",
    "Kuran 2F",
    "Kuran 2F",
    "Kuran 3F",
    "Kuran 2F",
    "Kuran 4F",
    "Garuberk Tower",
    "Garuberk Tower",
    "Garuberk Tower",
    "Garuberk Tower",
    "Garuberk Tower",
    "Garuberk Tower",
    "Garuberk Tower",
    "Air Castle Space",
];

/// Small pictures for the eight elements an attack can have, drawn for these panels (not the game's
/// art): eleven by eleven pixels, shown at whole scales like the game's own letters.
pub static ICON_COLOURS: &[(&str, &str)] = &[
    ("W", "#eeeeee"),
    ("L", "#aaaaaa"),
    ("Y", "#eecc22"),
    ("O", "#eeaa66"),
    ("R", "#ee2266"),
    ("C", "#44cccc"),
    ("G", "#66dd66"),
    ("P", "#aa66ee"),
    ("V", "#5533aa"),
    ("K", "#110022"),
];
pub static ICONS: &[(&str, &str)] = &[
    // A sword: blows and blades.
    (
        "force",
        r#"
.........WW
........WLW
.......WLW.
......WLW..
.....WLW...
.Y..WLW....
.YYWLW.....
..YYW......
.OYYY......
OO..YY.....
O.........."#,
    ),
    // A beam that bursts where it lands: guns.
    (
        "energy",
        r#"
...........
.......C...
...C...C..C
CC..C..C.C.
WWCCC.CWC..
WWWWWWWWWCC
WWCCC.CWC..
CC..C..C.C.
...C...C..C
.......C...
..........."#,
    ),
    (
        "fire",
        r#"
.....R.....
.....RR....
....RRR....
.R.RROR....
.RRROORR.R.
.RROOORRRR.
RRROYOOORR.
RROOYYYOORR
RROYWWYOOR.
.RROWWYORR.
..RRRRRRR.."#,
    ),
    // A heavy dark ball.
    (
        "gravity",
        r#"
...PPPPP...
.PPWWPPPPP.
.PWWPPPPVP.
PPWPPVVVVVP
PPPPVVKVVVP
PPPVVKKKVVP
PPPVVVKVVVP
PPPPVVVVVVP
.PPPPVVVVP.
.PPPPPPPPP.
...PPPPP..."#,
    ),
    (
        "ice",
        r#"
.....W.....
.W..CWC..W.
..W..W..W..
...C.W.C...
.C..WWW..C.
WWWWWCWWWWW
.C..WWW..C.
...C.W.C...
..W..W..W..
.W..CWC..W.
.....W....."#,
    ),
    (
        "holy",
        r#"
....YYY....
....YWY....
....YWY....
YYYYYWYYYYY
YWWWWWWWWWY
YYYYYWYYYYY
....YWY....
....YWY....
....YWY....
....YWY....
....YYY...."#,
    ),
    (
        "lightning",
        r#"
......YYYY.
.....YYYY..
....YYYY...
...YYYY....
..YYYYYYY..
.....YYYY..
....YYY....
...YYY.....
..YYY......
..YY.......
.Y........."#,
    ),
    // A star of light.
    (
        "Efess",
        r#"
.....G.....
.....G.....
....GWG....
....GWG....
..GGWWWGG..
GGWWWWWWWGG
..GGWWWGG..
....GWG....
....GWG....
.....G.....
.....G....."#,
    ),
];
