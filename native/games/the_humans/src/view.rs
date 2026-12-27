// SPDX-License-Identifier: GPL-3.0-only
//! What the Level page shows of a level.

use crate::level::*;
use crate::wideview::shown_part;
use shared::View;

#[derive(Clone, Default, PartialEq)]
pub struct Part {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}
say::fields!(Part { x, y, w, h });

#[derive(Clone, Default, PartialEq)]
pub struct Action {
    pub action: i32,
    /// It can be done where the human is now.
    pub can: bool,
    /// It is being done: a tap ends it.
    pub on: bool,
    /// How many the witch doctor can still make; -1 for the others.
    pub left: i32,
}
say::fields!(Action { action, can, on, left });

#[derive(Clone, Default, PartialEq)]
pub struct Level {
    pub minutes: i32,
    pub seconds: i32,
    pub here: i32,
    pub needed: i32,
    pub waiting: i32,
    /// The part of the level the game's picture shows.
    pub view: Part,
    /// The humans that can be played: place in the game's list, x and y.
    pub humans: Vec<i32>,
    pub chosen: i32,
    /// The way the chosen one looks: 1 right, -1 left.
    pub way: i32,
    pub goal: Goal,
    pub plates: Plates,
    /// The hindmost first.
    pub figures: Vec<Figure>,
    pub actions: Vec<Action>,
    /// Aiming: the bar is about how hard, and for a throw how high.
    pub aim: Option<&'static str>,
    pub tilt: i32,
}
say::fields!(Level { minutes, seconds, here, needed, waiting, view, humans, chosen, way, goal, plates, figures, actions, aim, tilt });

fn level(rom: &[u8], ram: &[u8]) -> Level {
    let Counts { minutes, seconds, here, needed, waiting } = counts(ram);
    let me = human(ram, chosen(ram));
    let doing = me.map_or(-1, |me| me.doing);
    let [left, top] = view(ram);
    let [wider, width] = shown_part();
    let from = (left - wider).max(0);
    let doctor = me.is_some_and(|me| is_doctor(ram, me.at));
    let actions = bar(ram).map_or_else(Vec::new, |up| up.actions);
    Level {
        minutes,
        seconds,
        here,
        needed,
        waiting,
        view: Part { x: from, y: top, w: LEVEL_W.min(left - wider + width) - from, h: VIEW_H },
        humans: humans(ram).filter(|h| h.doing != doing::TRAPPED).flat_map(|h| [h.at, h.x, h.y]).collect(),
        chosen: chosen(ram),
        way: if faces_left(doing) { -1 } else { 1 },
        goal: goal(ram),
        plates: plates(ram),
        figures: figures(ram, rom),
        actions: actions
            .into_iter()
            .map(|action| Action {
                action,
                can: can_do(ram, action),
                on: (action == action::WAVE && waving(doing)) || (action == action::LADDER && supporting(doing)),
                left: if doctor && action >= action::BURN { in_bag(ram, action) } else { -1 },
            })
            .collect(),
        aim: if throwing(doing) {
            Some("throw")
        } else if jumping(doing) {
            Some("jump")
        } else {
            None
        },
        tilt: if throwing(doing) && !charging(ram) { tilt(ram) } else { 0 },
    }
}

#[derive(Clone, Default)]
pub struct Seen {
    pub level: Option<Level>,
}
say::fields!(Seen { level });

pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        Seen { level: in_level(ram).then(|| level(rom, ram)) }
    }
}
