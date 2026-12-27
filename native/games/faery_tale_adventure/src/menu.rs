// SPDX-License-Identifier: GPL-3.0-only
//! The game's two menus, Action and Items, and how a tap on a page is carried out in them.

pub const ACTION: i32 = 0;
pub const ITEMS_MENU: i32 = 1;
/// The places in the Action menu that a panel offers.
pub const TAKE: i32 = 2;
pub const LOOK: i32 = 3;
pub const GIVE_GOLD: i32 = 6;
pub const TALK: i32 = 7;
/// Where up and down lead from each place, as the game has it; left and right go one back and one on.
pub static DOWN: &[&[i32]] = &[
    &[2, 4, 6, 7, 8, 9, 3, 0, 5, 1],
    &[7, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 0, 1, 2, 3],
];
pub static UP: &[&[i32]] = &[
    &[7, 9, 0, 6, 1, 8, 2, 3, 4, 5],
    &[11, 12, 13, 14, 1, 2, 3, 0, 4, 5, 6, 7, 8, 9, 10],
];
/// The same buttons as the game writes them down.
pub const READ_B: i32 = 0x10;
pub const READ_C: i32 = 0x20;
/// A command that has not gone through after this many frames is given up.
pub const TOO_LONG: i32 = 240;

use crate::items::ITEMS;
use crate::memory::*;
use crate::view::{carried, dead, in_play};
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;

/// What a tap on the pages asks for: a place of the Action menu, or a thing of the bag to use.
pub const COMMAND: &str = "act";
pub const USE: &str = "use";

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| crate::known(rom).then(|| Box::<Menu>::default() as Box<dyn Hand>),
};

/// As `Genesis::set_buttons` takes them.
const UP_KEY: u32 = 1;
const DOWN_KEY: u32 = 1 << 1;
const LEFT: u32 = 1 << 2;
const RIGHT: u32 = 1 << 3;
const B: u32 = 1 << 4;
const C: u32 = 1 << 5;

/// The direction that starts the shortest way from one place of a menu to another; 0 when there.
pub fn towards(menu: i32, from: i32, to: i32) -> u32 {
    let (Some(down), Some(up)) = (DOWN.get(menu as usize), UP.get(menu as usize)) else { return 0 };
    let count = down.len() as i32;
    let mut seen = vec![from];
    let mut front = vec![(from, 0)];
    while !front.is_empty() {
        let mut next = Vec::new();
        for &(at, first) in &front {
            if at == to {
                return first;
            }
            let Some(i) = usize::try_from(at).ok().filter(|&i| i < down.len()) else { continue };
            for (key, step) in [(LEFT, (at + count - 1) % count), (RIGHT, (at + 1) % count), (UP_KEY, up[i]), (DOWN_KEY, down[i])] {
                if !seen.contains(&step) {
                    seen.push(step);
                    next.push((step, if first != 0 { first } else { key }));
                }
            }
        }
        front = next;
    }
    0
}

/// The game's menu worked by its own buttons: B opens it (and turns from Action to Items), the pad walks to the choice, C
/// takes it, and the menu closes by itself. The game stands still while its menu is open.
#[derive(Default)]
struct Menu {
    /// The menu and the place in it that are wanted.
    order: Option<(i32, i32)>,
    age: i32,
    chosen: bool,
}

impl Menu {
    fn ask(&mut self, menu: i32, choice: i32) {
        if self.order.is_none() {
            *self = Menu { order: Some((menu, choice)), age: 0, chosen: false };
        }
    }

    fn done(&mut self) -> u32 {
        self.order = None;
        0
    }

    /// The buttons for the frame that follows. A button of the player's own takes the hand back.
    fn press(&mut self, ram: &[u8], held: u32) -> u32 {
        let Some((menu, choice)) = self.order else { return 0 };
        self.age += 1;
        if held != 0 || !in_play(ram) || dead(ram) || ram.u8(PAUSED) != 0 || self.age > TOO_LONG + 1 {
            return self.done();
        }
        // A fade, or a map the game holds up: the menu does not answer until it is over.
        if ram.u8(HELD_UP) != 0 {
            return if self.chosen { self.done() } else { 0 };
        }
        let read = ram.u8(PAD_READ);
        // A button counts when it goes down: one the game still has as held is let go first.
        let unless = |mark: i32, button: u32| if read & mark != 0 { 0 } else { button };
        if ram.u8(MENU_OPEN) == 0 {
            return if self.chosen { self.done() } else { unless(READ_B, B) };
        }
        if ram.u8(MENU) != menu {
            return unless(READ_B, B);
        }
        match towards(menu, ram.u8(CHOICE), choice) {
            0 => {
                self.chosen = true;
                unless(READ_C, C)
            }
            way => way,
        }
    }
}

impl Hand for Menu {
    fn touch(&mut self, now: &Moment, touch: Touch) -> bool {
        match touch {
            Touch::Press { what: COMMAND, numbers: [choice, _] } => self.ask(ACTION, choice),
            Touch::Press { what: USE, numbers: [item, _] } => {
                let usable = carried(now.m.ram).iter().any(|b| b.item == item && b.usable);
                let Some(choice) = ITEMS.get(item as usize).and_then(|i| i.r#use).filter(|_| usable) else { return false };
                self.ask(ITEMS_MENU, choice);
            }
            _ => return false,
        }
        true
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        self.press(now.m.ram, held)
    }

    fn cancel(&mut self) {
        *self = Menu::default();
    }

    fn said(&mut self) -> Option<String> {
        None
    }

    fn busy(&self) -> bool {
        self.order.is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_way_through_a_menu_is_the_shortest() {
        assert_eq!(towards(ACTION, 0, 2), DOWN_KEY);
        assert_eq!(towards(ACTION, 0, 9), LEFT);
        assert_eq!(towards(ITEMS_MENU, 3, 3), 0);
    }
}
