// SPDX-License-Identifier: GPL-3.0-only
//! Spoilers. Who the guardian on the screen is, its strength left, and how it is beaten; and what stands on each square of
//! the dice palace. The game announces each by a list of lines, and keeps where it is in that list: that names the guardian.
//! The ways to beat them are in our words, from the lines the game shows and from Sebrex's walkthrough of the Genesis game
//! (vizzed.com/boards/thread.php?id=89765).

use crate::wideview::{dice_room, playing, ACTIVE, STAGE};
use shared::facts::Table;
use shared::Bytes;

#[derive(Clone, Copy)]
pub struct Known {
    pub name: &'static str,
    pub how: &'static str,
}

pub struct Announced {
    pub from: i32,
    pub to: i32,
    pub name: &'static str,
    pub how: &'static str,
}

pub struct RoomFacts {
    pub name: &'static str,
    pub on: &'static [&'static str],
    pub how: &'static str,
}

/// Where the game is in its list of lines, and what the display of the strength is doing.
pub const LINES: i32 = 0x80c8;
pub const METER: i32 = 0x80c2;
pub const COUNTING: i32 = 0x18;
/// The object the strength belongs to.
pub const WHOSE: i32 = 0x80d6;
/// By the list each is announced with: its place in the cartridge and its end.
pub static ANNOUNCED: &[Announced] = &[
    Announced {
        from: 0x398f0,
        to: 0x39904,
        name: "Papaya Dance",
        how: "Shoot the top of the stem. The balloons and the insects only cost you time.",
    },
    Announced {
        from: 0x39904,
        to: 0x39918,
        name: "Bravoo Man",
        how: "Do not touch the parts that turn green. Beat him before he rests, or his strength comes back. Lightning + Chaser hits all his parts at once.",
    },
    Announced {
        from: 0x39918,
        to: 0x3992c,
        name: "Pinky Roader",
        how: "Its bombs follow you, so keep moving while you fire. On harder levels it jumps at you too.",
    },
    Announced {
        from: 0x3992c,
        to: 0x3993c,
        name: "Swapping Reg",
        how: "When he jumps at you, slide through between his legs. Keep firing at his body.",
    },
    Announced {
        from: 0x399ac,
        to: 0x399c4,
        name: "Orange",
        how: "Do not hang below him: he burns downward. Throw him down onto the plane, that costs him more than throwing him off it.",
    },
    Announced {
        from: 0x39a54,
        to: 0x39a70,
        name: "Black Beat Stepper",
        how: "He is slow. The colour he steps on starts the attack: red a fireball, green a cutter, blue a cracker, yellow a laser.",
    },
    Announced { from: 0x39a70, to: 0x39a80, name: "Final Great Soldier", how: "" },
    Announced {
        from: 0x39a80,
        to: 0x39a98,
        name: "Smash Daisaku",
        how: "In the air, jump over his rush and do not grab him. On foot, keep away and jump over his lowest shots.",
    },
    Announced {
        from: 0x39ab0,
        to: 0x39abc,
        name: "Seven Force",
        how: "The same forms as in the mine, in the open. Do not stay level with it: the tiger rushes along your line.",
    },
    Announced {
        from: 0x39aec,
        to: 0x39b04,
        name: "Duck Battalion",
        how: "Jump off the wall over its rush. When it is wrecked, someone steps out with a gun. Fight that one close up.",
    },
    Announced {
        from: 0x39b04,
        to: 0x39b1c,
        name: "Pink Lobster",
        how: "Keep out of reach of its claws. Your shots burst the bubbles. Near the end it fills the room with them from a corner.",
    },
    Announced { from: 0x39b1c, to: 0x39b30, name: "Orange", how: "" },
    Announced {
        from: 0x39b30,
        to: 0x39b44,
        name: "Black Fly",
        how: "Shoot it before it goes up. Break the ones with arms by their middle. Near the end, go round with its stream of shots.",
    },
    Announced {
        from: 0x39b44,
        to: 0x39b54,
        name: "Green",
        how: "Change to another platform when he throws his stars.",
    },
    Announced {
        from: 0x39b54,
        to: 0x39b6c,
        name: "Golden Silver",
        how: "Shoot the gems, not him. Grey: duck under the shots. Green: bombs that follow you. Blue: a laser. Red: a whip, dash under it when it is up.",
    },
];
/// The three machines at the core have one list. They come one at a time, each an object of its own kind.
pub static CORE: Table<i32, Known> = Table(&[
    (0x420, Known { name: "The Hammer", how: "Stand still, then step aside as the arm comes down." }),
    (
        0x428,
        Known {
            name: "The Runner",
            how: "It throws straight, then slanting, in turn. Its arms hit too, so keep your distance.",
        },
    ),
    (0x534, Known { name: "The Dragon", how: "Dodge its blue flames, and fire while it is near." }),
]);
/// Green's machine. $921A counts the forms still to come; two orders are drawn before the fight, one for each kind of road.
pub const LEFT: i32 = 0x921a;
pub const FORMS_BY_LEVEL: i32 = 0x2679a;
pub const ORDERS: i32 = 0x2757a;
/// Its first form.
pub static SOLDIER: Known = Known {
    name: "Soldier Force",
    how: "Jump just as he reaches for you. Change between floor and ceiling when he throws.",
};
/// By the order's word, 0, 2 or 4: on the road that runs along, and in the shaft.
pub static ALONG: &[Known] = &[
    Known { name: "Tiger Force", how: "Stay on the ceiling. Move when its sight stops: the shot goes there." },
    Known {
        name: "Crab Force",
        how: "It has no weak spot. Jump over the metal balls, and change to the ceiling before the spike grows.",
    },
    Known {
        name: "Blaster Force",
        how: "Keep moving and jumping. After its round of shots it loads anew: that is your moment.",
    },
];
pub static SHAFT: &[Known] = &[
    Known { name: "Tails Force", how: "Stay clear of the spiked tail, and dodge the bursts of shots." },
    Known {
        name: "Urchin Force",
        how: "It rushes to and fro. Stay at the far side from it. Below about 1,500 it shoots balls you can dodge.",
    },
    Known {
        name: "Eagle Force",
        how: "Rush past when wings and tail leave a gap. When it dives, get to the bottom fast.",
    },
];
/// What the palace has behind a square, by the number of the room there ($9800). The names are the ones it announces.
pub static ROOMS: Table<i32, RoomFacts> = Table(&[
    (1, RoomFacts { name: "Valvalion", on: &["Valva-", "lion"], how: "It charges at you. Shoot the head." }),
    (2, RoomFacts { name: "Pit", on: &["Pit"], how: "Destroy them all. Look out for the wall that crushes." }),
    (3, RoomFacts { name: "Curry and Rice", on: &["Curry"], how: "No guns here. Dive at him, get away, and dive again." }),
    (4, RoomFacts { name: "Vortex Base", on: &["Vortex"], how: "Destroy the core. Its lasers bounce off the orbs." }),
    (5, RoomFacts { name: "Black", on: &["Black"], how: "The last fight of the palace." }),
    (6, RoomFacts { name: "Items", on: &["Items"], how: "No fight. Take a weapon and vitality, then leave." }),
    (7, RoomFacts { name: "Rush and Go", on: &["Rush"], how: "Run for the way out. You need not beat the soldiers." }),
    (
        8,
        RoomFacts {
            name: "Super Gondola",
            on: &["Gon-", "dola"],
            how: "Destroy the guns, but keep away from the burning one. The lever stops the skull bombs.",
        },
    ),
    (9, RoomFacts { name: "Destroy", on: &["Smash"], how: "No enemy, only a thing to smash. It gives you vitality." }),
    (10, RoomFacts { name: "Rush and Go", on: &["Rush"], how: "Run for the way out. Look out for the balls that roll." }),
    (
        11,
        RoomFacts {
            name: "Timeron",
            on: &["Time-", "ron"],
            how: "Destroy the core. After ten seconds time runs back and the bombs return to him, so keep off their way.",
        },
    ),
    (12, RoomFacts { name: "Melon Bread", on: &["Melon"], how: "A guardian." }),
    (13, RoomFacts { name: "Minion Soldier", on: &["Minion"], how: "A guardian." }),
    (
        14,
        RoomFacts {
            name: "Abarenbou Gel",
            on: &["Gel"],
            how: "Keep your distance and fire. When it is close, jump off the wall to its other side.",
        },
    ),
    (15, RoomFacts { name: "Phantom", on: &["Phan-", "tom"], how: "A guardian." }),
]);
pub const BOARD: i32 = 0x9800;
pub const MARKER: i32 = 0x8040;
pub const SQUARES: i32 = 19;
/// The room of every square as the palace starts. The game clears a square once it is beaten, so its name is read from here.
pub static LAID: &[i32] = &[31, 1, 6, 11, 10, 13, 12, 9, 2, 7, 6, 15, 4, 3, 14, 8, 6, 31, 5];

#[derive(Clone, PartialEq)]
pub struct Form {
    pub number: i32,
    pub of: i32,
}
say::fields!(Form { number, of });

fn seven_force(rom: &[u8], ram: &[u8]) -> (Known, Form) {
    let more = rom.u16(FORMS_BY_LEVEL + (ram.u16(0xa20a) & 6));
    let number = (more - ram.u16(LEFT) + 1).max(1);
    let form = Form { number, of: more + 1 };
    if number == 1 {
        return (SOLDIER, form);
    }
    // The step of the order moves on as a form is chosen, and round after the third.
    let shaft = ram.u8(0xa981) & 2 != 0;
    let (order, step, forms) = if shaft { (0x921c, 0x9220, SHAFT) } else { (0x9200, 0x921e, ALONG) };
    let order = rom.address(ORDERS + (ram.u16(order) & 0x1c));
    let step = ram.u16(step);
    let which = rom.u16(order + if step == 0 { 4 } else { step - 2 });
    let known = forms.get(which as usize / 2).filter(|_| which % 2 == 0);
    (known.copied().unwrap_or(Known { name: "Seven Force", how: "" }), form)
}

#[derive(Clone)]
pub struct Guardian {
    pub name: &'static str,
    pub how: &'static str,
    pub strength: i32,
    pub form: Option<Form>,
    /// What it began with, where it was seen to begin.
    pub full: Option<i32>,
}
say::fields!(Guardian { name, how, strength, form, full });

/// The four figures at the top of the picture ($38B36), while the game shows them.
pub fn boss_meter(ram: &[u8]) -> Option<i32> {
    if ram.u16(METER) != COUNTING {
        return None;
    }
    (0x8204..0x8220).step_by(8).try_fold(0, |all, at| {
        let digit = ram.u16(at) - 0x87b5;
        (0..10).contains(&digit).then_some(all * 10 + digit)
    })
}

pub fn guardian(rom: &[u8], ram: &[u8]) -> Option<Guardian> {
    let strength = boss_meter(ram).filter(|_| playing(ram))?;
    let whose = ram.u16(WHOSE);
    let kind = if whose >= 0xa800 { ram.u16(whose) } else { 0 };
    if kind == 0x24 && ram.u16(STAGE) == 4 {
        let (Known { name, how }, form) = seven_force(rom, ram);
        return Some(Guardian { name, how, strength, form: Some(form), full: None });
    }
    let at = ram.address(LINES);
    let core = if ram.u16(STAGE) == 20 { CORE.get(kind).copied() } else { None };
    let announced = || ANNOUNCED.iter().find(|g| at > g.from && at <= g.to).map(|g| Known { name: g.name, how: g.how });
    let known = core.or_else(|| dice_fight(ram)).or_else(announced);
    let Known { name, how } = known.unwrap_or(Known { name: "A guardian", how: "" });
    Some(Guardian { name, how, strength, form: None, full: None })
}

pub struct Square {
    /// "start", "fight", "items", "bare", "back" or "black".
    pub kind: &'static str,
    pub name: &'static str,
    /// The name as it goes on the square.
    pub on: &'static [&'static str],
    pub how: &'static str,
    /// Beaten, or taken: nothing is left there.
    pub done: bool,
}
say::fields!(Square { kind, name, on, how, done });

/// The room of a square stays readable while a fight is on; once it is over the game takes it off the board.
fn room_of(ram: &[u8], square: i32) -> i32 {
    ram.u8(BOARD + square * 2 + 1) & 0x1f
}

pub struct Palace {
    /// The square you are on, 0 the start to 18 Black.
    pub here: i32,
    pub squares: Vec<Square>,
}
say::fields!(Palace { here, squares });

/// The square you are on in the palace. Alone, player two has one of their own.
fn here(ram: &[u8]) -> Option<i32> {
    let at = ram.u16(if ram.u8(ACTIVE) & 1 != 0 { MARKER } else { MARKER + 2 });
    (playing(ram) && dice_room(ram) && at % 2 == 0 && at / 2 < SQUARES).then_some(at / 2)
}

pub fn palace(ram: &[u8]) -> Option<Palace> {
    let here = here(ram)?;
    let squares = (0..SQUARES).map(|n| square(ram, n)).collect();
    Some(Palace { here, squares })
}

fn square(ram: &[u8], n: i32) -> Square {
    let room = LAID[n as usize];
    let kind = match (n, room) {
        (0, _) => {
            let how = "You begin here, and the way back leads here.";
            return Square { kind: "start", name: "Start", on: &["Start"], how, done: false };
        }
        (17, _) => {
            let how = "Back to the start. What you have beaten stays beaten.";
            return Square { kind: "back", name: "Way back", on: &["Way", "back"], how, done: false };
        }
        (_, 5) => "black",
        (_, 6) => "items",
        (_, 3) => "bare",
        _ => "fight",
    };
    let RoomFacts { name, on, how } = ROOMS.get(room).expect("every room that is laid is known");
    Square { kind, name, on, how, done: room_of(ram, n) == 0 }
}

/// In the palace the square the player is on tells which guardian it is.
fn dice_fight(ram: &[u8]) -> Option<Known> {
    let square = square(ram, here(ram)?);
    matches!(square.kind, "fight" | "bare").then_some(Known { name: square.name, how: square.how })
}
