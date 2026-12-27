// SPDX-License-Identifier: GPL-3.0-only
//! Optional hints for the frames of the comic that are more than a fight. Holds spoilers. Each has a nudge and then
//! the answer. Buttons are named by what they do, since the game lets the player deal them out.

struct Entry {
    page: i32,
    panel: i32,
    /// The kind, in work RAM, of the thing that must still stand in the frame; without it the hint holds for the whole frame.
    stands: Option<i32>,
    nudge: &'static str,
    answer: &'static str,
    /// For a frame of more than one room: the hint holds while the hero's feet are higher on the page than this.
    above: Option<i32>,
    /// And while they are at this height or lower.
    below: Option<i32>,
    /// Only while all three item slots are full.
    full_slots: bool,
}

/// In the order they are needed: the first that applies is the one offered.
static HINTS: &[Entry] = &[
    // The burning drum.
    Entry {
        page: 0,
        panel: 2,
        stands: Some(0x1009),
        nudge: "Don't jump it. The flame will burn you.",
        answer: "Stand to its left. Press right and attack together to barge it away.",
        above: None,
        below: None,
        full_slots: false,
    },
    // The manhole.
    Entry {
        page: 0,
        panel: 2,
        stands: None,
        nudge: "The cover comes off.",
        answer: "Crouch and hit it until it breaks. Then stand on the hole and press down.",
        above: None,
        below: None,
        full_slots: false,
    },
    // The rat's cage.
    Entry {
        page: 0,
        panel: 3,
        stands: Some(0x100e),
        nudge: "The cage breaks.",
        answer: "Stand on its right and punch until it's gone.",
        above: None,
        below: None,
        full_slots: false,
    },
    // The table the cage stood on, in the upper room of the same frame.
    Entry {
        page: 0,
        panel: 3,
        stands: None,
        nudge: "The table is the way down.",
        answer: "Jump onto it. Press down again and again until it drops through the floor.",
        above: Some(400),
        below: None,
        full_slots: false,
    },
    // The room under it, until the lever is pulled.
    Entry {
        page: 0,
        panel: 3,
        stands: Some(0x4000),
        nudge: "The lever opens the hatch.",
        answer: "Stand under the lever, jump and attack to pull it. Then step onto the hatch.",
        above: Some(600),
        below: None,
        full_slots: false,
    },
    // The bottom room of that frame, once its drums are broken.
    Entry {
        page: 0,
        panel: 3,
        stands: Some(0x0005),
        nudge: "Punches won't reach it.",
        answer: "Stand a step back from the door. Press up and attack together until it drops.",
        above: None,
        below: Some(600),
        full_slots: false,
    },
    // The sixth frame's upper room, until its switch is pulled.
    Entry {
        page: 0,
        panel: 5,
        stands: Some(0x4000),
        nudge: "The crate can be pushed.",
        answer: "Walk into it until it stands under the switch. Jump onto it and attack.",
        above: Some(800),
        below: None,
        full_slots: false,
    },
    // Its lower room: two more burning drums, then a grate over the way on.
    Entry {
        page: 0,
        panel: 5,
        stands: Some(0x1009),
        nudge: "Don't jump them. The flames will burn you.",
        answer: "Stand to the left of each. Press right and attack together to barge it away.",
        above: None,
        below: Some(800),
        full_slots: false,
    },
    Entry {
        page: 0,
        panel: 5,
        stands: Some(0x100d),
        nudge: "The grate breaks.",
        answer: "Stand on its left and punch until it's gone.",
        above: None,
        below: Some(800),
        full_slots: false,
    },
    // The upper way's ninth frame: the rat's cage again, on a manhole cover.
    Entry {
        page: 0,
        panel: 8,
        stands: Some(0x100e),
        nudge: "The cage breaks.",
        answer: "Stand on its right and punch until it's gone.",
        above: None,
        below: None,
        full_slots: false,
    },
    Entry {
        page: 0,
        panel: 8,
        stands: Some(0x100d),
        nudge: "The cover comes off.",
        answer: "Crouch and hit it until it breaks. Then stand on the hole and press down.",
        above: None,
        below: None,
        full_slots: false,
    },
    // The rat lies on the hole: with no slot free the game only swaps him for an item, and back.
    Entry {
        page: 0,
        panel: 8,
        stands: None,
        nudge: "With full slots, down only swaps items.",
        answer: "Use up an item. Then press down twice on the hole.",
        above: None,
        below: None,
        full_slots: true,
    },
];

/// The first hint that applies to the frame as it stands: its place in the list, nudge and answer. `standing` are the
/// kinds of the things still unbroken, `height` the page row of the hero's feet.
pub fn hint(page: i32, panel: i32, standing: &[i32], height: i32, full_slots: bool) -> Option<(usize, &'static str, &'static str)> {
    let applies = |h: &Entry| {
        (h.page, h.panel) == (page, panel)
            && h.stands.is_none_or(|kind| standing.contains(&kind))
            && h.above.is_none_or(|y| height < y)
            && h.below.is_none_or(|y| height >= y)
            && (!h.full_slots || full_slots)
    };
    HINTS.iter().enumerate().find(|(_, h)| applies(h)).map(|(i, h)| (i, h.nudge, h.answer))
}
