// SPDX-License-Identifier: GPL-3.0-only
//! Holds spoilers. The way through the story, step by step to its end, told in our own words, and help for single rooms.

use shared::facts::Table;

pub struct Step {
    pub aim: &'static str,
    pub how: &'static [&'static str],
    /// Done once any of these codes holds (`dungeon::holds`), or for -1 to -6 once a room of that floor was entered.
    pub done: &'static [i32],
    pub rooms: &'static [i32],
    /// Can be left out: passed over as soon as a later step is done.
    pub spare: bool,
    /// One thing a room, in the rooms' order: done when all are, and the nearest one left is next.
    pub each: Option<&'static [i32]>,
}

pub const ORBS: [i32; 4] = [0x2030, 0x2031, 0x2032, 0x2033];
pub const WIZARDS: [i32; 8] = [0xd020, 0xd021, 0xd022, 0xd023, 0xd024, 0xd025, 0xd026, 0xd027];
/// More life: the events of the ten chests that hold it.
pub const LIVES: std::ops::RangeInclusive<i32> = 0xd010..=0xd019;

/// In the order the cartridge's own list of the story has them.
pub static STEPS: &[Step] = &[
    Step {
        aim: "Find the stairs under the graveyard",
        how: &[
            "The graveyard lies past the last street of the town.",
            "In the fourth row of stones from its gate, push the one at the upper left end. Stand behind it and push to the lower left.",
        ],
        done: &[0xb004],
        rooms: &[0x00d],
        spare: false,
        each: None,
    },
    Step {
        aim: "Go down to Floor B1",
        how: &[
            "Down the stairs in the graveyard, then on through the passage.",
        ],
        done: &[-1],
        rooms: &[0x100],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get Key 1",
        how: &[
            "Its chest stands on a column of ice, in the room behind three goblins.",
            "Beat all three and the slab door opens.",
        ],
        done: &[0x2028],
        rooms: &[0x104],
        spare: false,
        each: None,
    },
    Step {
        aim: "Hit the box in the room of the four elements",
        how: &[
            "Key 1 opens the door on the way.",
            "The box on the wall there opens a door in the hall of the blue steps. Take the four elements too.",
        ],
        done: &[0xd001],
        rooms: &[0x108],
        spare: false,
        each: None,
    },
    Step {
        aim: "Beat the first great enemy",
        how: &[
            "Its room lies past the water.",
            "It is hurt most from on top: jump onto it and keep swinging.",
        ],
        done: &[0xb011],
        rooms: &[0x12d],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get Key 2",
        how: &[
            "Two chests stand behind the first great enemy: Key 2, and one with more life.",
        ],
        done: &[0x2029],
        rooms: &[0x10f],
        spare: false,
        each: None,
    },
    Step {
        aim: "Hit the box at the top of the stone steps",
        how: &[
            "Key 2 opens the slab door near the start of the floor.",
            "Two slab doors on the way have no lock: a barrel against them blows them open.",
        ],
        done: &[0xd002],
        rooms: &[0x117],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get the Rapier, and hit the box beside it",
        how: &[
            "Roll a barrel to the slab door in the room before.",
            "The box opens the door to the dragon's part of the floor.",
        ],
        done: &[0xd003],
        rooms: &[0x120],
        spare: false,
        each: None,
    },
    Step {
        aim: "Beat the Red Dragon",
        how: &[
            "A fountain in the room before the last door heals you.",
        ],
        done: &[0xb012],
        rooms: &[0x12e],
        spare: false,
        each: None,
    },
    Step {
        aim: "Free the man behind the dragon",
        how: &[
            "Talk to him. The chest beside him holds more life.",
        ],
        done: &[0xb013],
        rooms: &[0x124],
        spare: false,
        each: None,
    },
    Step {
        aim: "Ask the king for the Talisman",
        how: &[
            "The teleporter behind the man you freed takes you to the castle.",
            "The king sits in the throne room.",
        ],
        done: &[0x202e],
        rooms: &[0x000],
        spare: false,
        each: None,
    },
    Step {
        aim: "Pass the barrier to Floor B2",
        how: &[
            "With the Talisman the stairs on Floor B1 are open.",
        ],
        done: &[-2],
        rooms: &[0x200],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get the Gold Key",
        how: &[
            "An old man in a hall of statues gives it to you. Talk to him.",
        ],
        done: &[0x202a],
        rooms: &[0x215],
        spare: false,
        each: None,
    },
    Step {
        aim: "Collect the four orbs",
        how: &[
            "Each lies in a room with a puzzle of its own. This is the nearest one left.",
            "Scrolls on the floor hold clues.",
        ],
        done: &[0xb02c],
        rooms: &[0x224, 0x225, 0x226, 0x227],
        spare: false,
        each: Some(&ORBS),
    },
    Step {
        aim: "Beat Medusa",
        how: &[
            "Whoever took the orbs has dropped you into her room.",
        ],
        done: &[0xb02e],
        rooms: &[0x33d],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get the goblin Costume",
        how: &[
            "A Water Dragon guards the way to its chest.",
            "Put it on under Start, Item, and goblins talk to you and open their gates. You cannot cast while you wear it.",
        ],
        done: &[0x2035],
        rooms: &[0x325],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get Key 3",
        how: &[
            "Goblins open the gates on the way for one who wears the Costume.",
        ],
        done: &[0x202d],
        rooms: &[0x31e],
        spare: false,
        each: None,
    },
    Step {
        aim: "Find the Stone Tablet",
        how: &[
            "Key 3 opens the gate. The man inside has it.",
            "The princess in the castle can read it to you.",
        ],
        done: &[0x2036],
        rooms: &[0x320],
        spare: true,
        each: None,
    },
    Step {
        aim: "Open the Iron Gate to Floor B4",
        how: &[
            "Key 3 opens the kitchen on the way.",
            "The letters on the floor want the name of the king who sealed the demon.",
        ],
        done: &[-4],
        rooms: &[0x333],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get the Crest",
        how: &[
            "The wizards' guards let nobody pass without it.",
            "Its chest rides on a moving stone.",
        ],
        done: &[0x2037],
        rooms: &[0x432],
        spare: false,
        each: None,
    },
    Step {
        aim: "Save the man on trial",
        how: &[
            "Show the Crest at the gates by talking to the guards.",
            "Beat the wizards, then talk to the man.",
        ],
        done: &[0xb048],
        rooms: &[0x434],
        spare: false,
        each: None,
    },
    Step {
        aim: "Beat the Giant Scorpion",
        how: &[
            "It waits behind the room of the trial.",
        ],
        done: &[0xb049],
        rooms: &[0x42c],
        spare: false,
        each: None,
    },
    Step {
        aim: "Get Key 4",
        how: &[
            "The chest is in the hall behind the scorpion.",
        ],
        done: &[0x202c],
        rooms: &[0x406],
        spare: false,
        each: None,
    },
    Step {
        aim: "Win the sword Light Crusader",
        how: &[
            "Key 4 opens the gate to the trial by fire.",
            "Beat the king's armour behind it, and the sword is yours.",
        ],
        done: &[0x2047],
        rooms: &[0x42b],
        spare: false,
        each: None,
    },
    Step {
        aim: "Go down to Floor B5",
        how: &[
            "The stairs are behind the room of the king's armour.",
        ],
        done: &[0xb051],
        rooms: &[0x500],
        spare: false,
        each: None,
    },
    Step {
        aim: "Free the eight wizards",
        how: &[
            "The crystal leads to eight worlds with a wizard in each. It turns by itself: where it points when you jump in is where you go.",
            "In every world beat all there is, room by room, to the last one.",
        ],
        done: &[],
        rooms: &[0x52a, 0x523, 0x51c, 0x515, 0x50e, 0x53e, 0x538, 0x531],
        spare: false,
        each: Some(&WIZARDS),
    },
    Step {
        aim: "Beat the Necromancer",
        how: &[
            "All eight wizards are free. Talk to them in the room of the crystal, then jump in once more.",
        ],
        done: &[0xb05e],
        rooms: &[0x507],
        spare: false,
        each: None,
    },
    Step {
        aim: "Go down to Floor B6",
        how: &[
            "The way down has opened in the room of the crystal.",
        ],
        done: &[-6],
        rooms: &[0x600],
        spare: false,
        each: None,
    },
    Step {
        aim: "Beat the enemy that guards the princess",
        how: &[
            "Its hall is full of candles.",
        ],
        done: &[0xb067],
        rooms: &[0x634],
        spare: false,
        each: None,
    },
    Step {
        aim: "Free the princess",
        how: &[
            "She is two rooms on. Talk to her.",
        ],
        done: &[0xb068],
        rooms: &[0x633],
        spare: false,
        each: None,
    },
    Step {
        aim: "Beat Ramiah",
        how: &[
            "Save first: a save room and a fountain are beside the last hall.",
            "Destroy the four orbs Ramiah holds. Only then can the demon be hurt for good.",
        ],
        done: &[0xb080],
        rooms: &[0x635],
        spare: false,
        each: None,
    },
];

/// Help and answer for the rooms that want more than the general words.
pub static ROOMS: Table<i32, (&str, &str)> = Table(&[
    (0x100, ("The gate at the upper left has no lock.", "Hit the box on the wall beside it with your sword, once.")),
    (0x102, ("The slab door wants light.", "Push the lamp until it stands in line with the door, then hit it until its beam points at the door.")),
    (0x104, ("The chest stands on ice.", "Break the ice with your sword until the chest is down.")),
    (0x107, ("Something heavy must stay on the red plate.", "Push the crate off the top step to the lower right, along the straw blocks, and back to the upper left onto the plate. Jump for the last push.")),
    (0x108, ("The box on the wall opens a door elsewhere on this floor.", "Hit it once. Take the element on each of the four stands.")),
    (0x10c, ("Four cold candles, and a wall that hides something.", "Light all four with your sword: a hidden door opens at the upper right.")),
    (0x11c, ("The gate wants a weight.", "Push the crate onto the red plate and leave it there. Mind the turning beam.")),
    (0x11d, ("The barrier in the middle covers the stairs to Floor B2.", "The king gives you the Talisman that lifts it, once you have freed the man behind the Red Dragon.")),
    (0x11f, ("The slab door wants a blast.", "Roll one barrel to the door at the upper left. The other barrels along the wall keep it on its line. Then hit it.")),
    (0x122, ("Four burning candles, and a wall that hides something.", "Put out all four with your sword: a hidden door opens at the lower left, to gold and a Red Potion.")),
    (0x203, ("The bomb goes off before it reaches the door.", "Hit the clock: time stands still for the bomb. Push it to the slab door, then hit the clock again.")),
    (0x205, ("The stones over the spikes come and go in turn.", "Watch one round first. Jump as the next stone appears, not when you see it.")),
    (0x206, ("The slab door at the lower left wants light. The sword Thunder is behind it.", "Push the lamp until it stands in line with the door, then hit it until its beam points at the door.")),
    (0x213, ("The word on the sign is about the next room.", "It means the half shadow of an eclipse: earth between sun and moon.")),
    (0x215, ("The old man can help you.", "Talk to him: he gives you the Gold Key for the iron gates of this floor.")),
    (0x217, ("Four boxes work the gate together.", "Hit each of the four once, so that all are on.")),
    (0x221, ("Each candle that burns pushes the big stone one way.", "Light the candle whose side the stone should move to, and put it out to stop. The chest under the stone holds more life.")),
    (0x224, ("The four forks want a tune. The Music Box on this floor plays it.", "Hit them in the order of the numbers: front, left, right, back, left, right, front.")),
    (0x225, ("Earth, sun, moon and star. The sign before this room says what they should show.", "Push the statues until the earth, the dark globe, stands exactly between the sun, the white disc, and the moon. The star does not count.")),
    (0x226, ("The four tiles want an order. The scrolls on this floor tell it.", "Step on them in the order of the numbers: left, right, back, front.")),
    (0x227, ("News, and order is important.", "Turn the beam to N, E, W and S, one after the other, and let it rest a moment on each. N is the upper right.")),
    (0x314, ("This lever changes the big hall behind you.", "Pull it: other stones wait in the hall then.")),
    (0x31e, ("The chest with Key 3 is high up.", "Climb by the three moving stones, from the lowest at the front to the highest.")),
    (0x321, ("This lever changes the big hall behind you.", "Pull it: other stones wait in the hall then.")),
    (0x322, ("The bombs go off too soon.", "Hit the clock and time stands still for them. Push one to the gate at the upper right, then hit the clock again.")),
    (0x324, ("Four plates and only three crates.", "Put a crate on three of the plates and stand on the fourth yourself.")),
    (0x333, ("Iron Gate, say the letters. They want a name instead.", "Step on the letters of GARRIOTT in order: G, A, R, R, I, O, T, T. Step off and on again for a double letter.")),
    (0x416, ("The stone moves when you do.", "It goes where your directional pad points, while you stand on it.")),
    (0x41a, ("Each candle that burns pushes the big stone one way.", "Light the candle whose side the stone should move to, and put it out to stop it over the spikes where you need a step.")),
    (0x41f, ("The slab door wants light, and the lamp is inside the ice.", "Break the ice with your sword, then push the lamp in line with the door and hit it until its beam points there.")),
    (0x422, ("The gate has a button high on the wall.", "Push the ice block so that it slides into the button on the upper right wall.")),
    (0x432, ("The Crest lies in the chest on the moving stones.", "Jump from the low stones to the one that carries the chest.")),
    (0x50a, ("Four crystals spin, and one of them spins the other way round.", "Hit the left, the front and the right one once each, so that all spin like the one at the back.")),
    (0x525, ("Hit the machine and see how you jump.", "Each hit changes how strongly you are pulled down. Hit it until you jump high enough.")),
    (0x526, ("Hit the machine and see how you jump.", "Each hit changes how strongly you are pulled down. Hit it until you jump high enough.")),
    (0x530, ("The slab door has a button on the wall.", "Roll a stone ball into the button.")),
    (0x609, ("The stone moves when you do.", "It goes where your directional pad points, while you stand on it.")),
    (0x610, ("A hidden door is in the wall.", "It opens once you have given Water to the thirsty man behind the Silver Key's gate.")),
    (0x632, ("He is thirsty.", "Bring him the drink called Water from the magic shop in town. He tells of a way through the mirror: a hidden door opens near by.")),
]);
