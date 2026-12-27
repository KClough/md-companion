// SPDX-License-Identifier: GPL-3.0-only
//! The game's cursor worked by the game's own buttons, for taps on the picture, presses on the page and a controller's
//! sticks. It only reads work RAM.
//!
//! The pad is read every frame, and the cursor goes 2 to 5 pixels with it, faster the longer one way is held. A press is
//! counted then, and acted on at the game's own step some frames later, so one frame of a button is enough and the next
//! press waits until the count is back at 0.

use crate::level::*;
use crate::skills::{aimed, skill};
use shared::stickcursor::StickCursor;
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;
use std::collections::VecDeque;
use widescreen::Spot;

const UP: u32 = 1;
const DOWN: u32 = 2;
const LEFT: u32 = 4;
const RIGHT: u32 = 8;
const WAYS: u32 = UP | DOWN | LEFT | RIGHT;

/// A button: its bit on the console's pad, its place among the game's presses, and its bit as the game keeps it.
#[derive(Clone, Copy)]
struct Button(u32, i32, i32);
const A: Button = Button(64, 0, 0x10);
const B: Button = Button(16, 1, 0x40);
const C: Button = Button(32, 2, 0x80);
const START: Button = Button(128, 3, 0x20);
const X: Button = Button(1024, 4, 0x400);
const Y: Button = Button(512, 5, 0x200);
const Z: Button = Button(256, 6, 0x100);

/// The game's own speeds of the cursor: pixels a frame after so many frames of holding one way.
const SPEED: [i32; 36] = [2, 2, 2, 2, 2, 2, 2, 2, 3, 2, 2, 3, 2, 3, 3, 3, 3, 4, 3, 3, 4, 3, 4, 4, 4, 5, 4, 4, 5, 4, 5, 5, 4, 5, 5, 5];
/// Where the cursor is for a lemming, from its feet: the game takes one whose x is 6 pixels to either side of here and
/// whose feet are 9 pixels above to 10 below.
const TO_LEMMING: [i32; 2] = [-6, -12];
/// The middle of a lemming on the picture, above its feet and right of its x.
const MIDDLE: [i32; 2] = [2, -5];
/// The signs right of the skills, and the height of the middle of a skill's picture, in the cursor's own pixels.
const BOMB_SIGN: [i32; 2] = [0x122, 0xa2];
const FAST_SIGN: [i32; 2] = [0x122, 0xb2];
const SKILL_Y: i32 = 0xa8;
/// Frames: nothing takes longer than the view from end to end.
const PATIENCE: u32 = 480;

/// How far a finger may land from a lemming's middle, in console pixels: about 6 mm at Zoom 4x on a 5.4-inch screen.
const REACH: i32 = 14;
/// The bar in the console's picture: its pictures, and right of the skills two signs above two.
const BAR_TOP: i32 = FIELD_Y + VIEW_H;
const SIGNS_LEFT: i32 = 256;
const SIGNS_MIDDLE: i32 = 288;
const SIGNS_LOWER: i32 = 192;
/// Two taps on the bomb count together within this many frames.
const TWICE: u64 = 180;
/// How many frames the fan blows for a tap, and at most for a finger that stays down without moving.
const PUFF: i32 = 40;
const BLOW: i32 = 300;
/// The right stick moves the view from here on: the game knows one speed for it.
const LOOK: f32 = 0.4;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Order {
    /// The cursor to a place of the console's picture, in the cursor's own pixels.
    Move(i32, i32),
    /// The same and a press there: the bar, and every screen that is no level.
    Click(i32, i32),
    Skill(i32),
    /// Gives the chosen skill to the lemming with this number.
    Give(i32),
    /// Shoots at a place of the level, once the lemming is ready to.
    Aim(i32, i32),
    /// Blows the fan at a place of the picture for so many frames.
    Blow(i32, i32, i32),
    /// The view, by the level's place at the left and top of it.
    View(i32, i32),
    Pause,
    Fast,
    Fan,
    Bomb,
}

/// The cursor on its way.
#[derive(Default)]
struct Cursor {
    orders: VecDeque<Order>,
    age: u32,
    still: u32,
    last: Option<Place>,
    presses: u32,
    /// The age at which a button last went down.
    down: u32,
    /// What was true when the order began: a flag to be turned over, or a count to go down.
    before: Option<i32>,
    was_in_level: bool,
    said: VecDeque<String>,
}

/// The game's B may not go down yet: twice within its few steps means "fast forward".
fn b_waits(ram: &[u8]) -> bool {
    b_lately(ram) && ram.u16(PAD_READ) & B.2 == 0
}

/// Which of the game's own two buttons, X (the one before) or Y (the next one), is the shorter way to a skill; empty
/// places are passed by.
fn way_to(ram: &[u8], place: i32) -> Button {
    let steps = |way: i32| {
        let (mut at, mut n) = (chosen(ram), 0);
        while at != place && n < 8 {
            at = (at + way + 8) & 7;
            while kind_of(ram, at) == 0 && at != place {
                at = (at + way + 8) & 7;
            }
            n += 1;
        }
        n
    };
    if steps(1) <= steps(-1) {
        Y
    } else {
        X
    }
}

impl Cursor {
    /// A new order takes the place of what was asked before, except that a skill asked for is still chosen first.
    fn ask(&mut self, order: Order) {
        let now = self.orders.front().copied();
        match (order, now) {
            (o, Some(Order::Skill(place))) if !matches!(o, Order::Skill(_)) => {
                self.orders.clear();
                self.orders.extend([Order::Skill(place), o]);
            }
            (Order::View(..), Some(Order::View(..))) | (Order::Blow(..), Some(Order::Blow(..))) => {
                self.orders[0] = order;
                (self.age, self.still) = (1, 0);
            }
            _ => {
                self.orders.clear();
                self.orders.push_back(order);
                self.fresh();
            }
        }
    }

    fn fresh(&mut self) {
        (self.age, self.still, self.presses, self.down) = (0, 0, 0, 0);
        (self.last, self.before) = (None, None);
    }

    fn done(&mut self) -> u32 {
        self.orders.pop_front();
        self.fresh();
        0
    }

    fn give_up(&mut self, why: impl Into<String>) -> u32 {
        self.said.clear();
        self.said.push_back(why.into());
        self.done()
    }

    fn cancel(&mut self) {
        self.orders.clear();
        self.fresh();
    }

    /// The buttons for the frame that follows. A button of the player's own takes the cursor back.
    fn frame(&mut self, ram: &[u8], held: u32) -> u32 {
        let Some(&order) = self.orders.front() else { return 0 };
        let playing = in_level(ram);
        if self.age == 0 {
            self.was_in_level = playing;
        }
        self.age += 1;
        if held != 0 || playing != self.was_in_level || (!playing && !matches!(order, Order::Click(..))) {
            self.cancel();
            return 0;
        }
        if self.age > PATIENCE {
            return self.give_up("The hand did not get there.");
        }
        match order {
            Order::Move(x, y) => match self.toward(ram, x, y) {
                0 => self.done(),
                way => way,
            },
            Order::Click(x, y) => self.click(ram, [x, y]),
            Order::Skill(place) => self.choose(ram, place),
            Order::Give(at) => self.give(ram, at),
            Order::Aim(x, y) => self.aim(ram, x, y),
            Order::Blow(x, y, frames) => {
                if !fan(ram) || frames <= 0 {
                    return self.done();
                }
                self.orders[0] = Order::Blow(x, y, frames - 1);
                self.age = 1;
                A.0 | self.toward(ram, x, y.min(FIELD_HAND_MAX_Y))
            }
            Order::View(x, y) => self.look(ram, x, y),
            Order::Pause => self.turn_over(ram, paused(ram), START),
            Order::Fast if six_buttons(ram) => self.turn_over(ram, fast(ram), Z),
            Order::Fast if self.turned(fast(ram)) => self.done(),
            Order::Fast => self.click(ram, FAST_SIGN),
            // Twice: once alone means "follow this lemming".
            Order::Fan => self.turn_over(ram, fan(ram), C),
            Order::Bomb if bombed(ram) => self.done(),
            // Twice in quick succession, as the game wants it.
            Order::Bomb => match self.toward(ram, BOMB_SIGN[0], BOMB_SIGN[1]) {
                0 => self.press(ram, A),
                way => way,
            },
        }
    }

    /// The button for one frame, once the game has acted on the last press and seen the button up; else 0.
    fn press(&mut self, ram: &[u8], button: Button) -> u32 {
        if ram.u8(PRESSED + button.1) != 0 || ram.u16(PAD_READ) & button.2 != 0 || self.down + 1 == self.age {
            return 0;
        }
        self.down = self.age;
        self.presses += 1;
        button.0
    }

    fn turned(&mut self, flag: bool) -> bool {
        *self.before.get_or_insert(i32::from(flag)) != i32::from(flag)
    }

    fn turn_over(&mut self, ram: &[u8], flag: bool, button: Button) -> u32 {
        if self.turned(flag) || self.presses > 6 {
            return self.done();
        }
        self.press(ram, button)
    }

    /// The directions that bring the cursor to a place; 0 once it is there.
    fn toward(&self, ram: &[u8], x: i32, y: i32) -> u32 {
        let at = hand_at(ram);
        let go = |d: i32, down: bool, less, more| {
            if d.abs() * 2 <= next_step(ram, down, d < 0) {
                0
            } else if d < 0 {
                less
            } else {
                more
            }
        };
        go(x.clamp(0, HAND_MAX_X) - at.x, false, LEFT, RIGHT) | go(y.max(0) - at.y, true, UP, DOWN)
    }

    fn click(&mut self, ram: &[u8], to: [i32; 2]) -> u32 {
        let at = hand_at(ram);
        self.still = if self.last == Some(at) { self.still + 1 } else { 0 };
        self.last = Some(at);
        // A screen with no cursor on it takes the press alone.
        let ways = if self.still > 12 { 0 } else { self.toward(ram, to[0], to[1]) };
        if self.presses == 0 {
            return if ways != 0 { ways } else { self.press(ram, A) };
        }
        if ram.u8(PRESSED + A.1) == 0 {
            return self.done();
        }
        0
    }

    fn choose(&mut self, ram: &[u8], place: i32) -> u32 {
        // The fan is put away first: with it in hand no skill is given.
        if fan(ram) {
            return if self.presses > 6 { self.done() } else { self.press(ram, C) };
        }
        if chosen(ram) == place || kind_of(ram, place) == 0 {
            return self.done();
        }
        if !six_buttons(ram) {
            return self.click(ram, [place * 32 + 9, SKILL_Y]);
        }
        self.press(ram, way_to(ram, place))
    }

    /// The view, 2 pixels a frame while B is held; the game stops it at the level's edges. It moves one way at a time,
    /// across before up or down, so the longer way left has each frame.
    fn look(&mut self, ram: &[u8], x: i32, y: i32) -> u32 {
        let now = view_at(ram);
        let [left, top, right, bottom] = view_limits(ram);
        self.still = if self.last == Some(now) { self.still + 1 } else { 0 };
        self.last = Some(now);
        let (dx, dy) = (x.clamp(left, right.max(left)) - now.x, y.clamp(top, bottom.max(top)) - now.y);
        if dx.abs().max(dy.abs()) <= 3 || self.still > 30 {
            return self.done();
        }
        let way = if dx.abs() >= dy.abs() {
            if dx < 0 {
                LEFT
            } else {
                RIGHT
            }
        } else if dy < 0 {
            UP
        } else {
            DOWN
        };
        if b_waits(ram) {
            self.still = 0;
            return 0;
        }
        B.0 | way
    }

    fn aim(&mut self, ram: &[u8], x: i32, y: i32) -> u32 {
        if !aiming(ram) {
            return self.done();
        }
        let view = view_at(ram);
        let to = self.toward(ram, x - view.x - TIP, (y - view.y - TIP).min(FIELD_HAND_MAX_Y));
        if !aim_ready(ram) {
            // Shot, or still getting the bow out, which a pause holds up.
            if paused(ram) {
                return self.give_up("Tap the paw prints to go on, then tap where to shoot.");
            }
            return if self.presses > 0 { self.done() } else { to };
        }
        if to != 0 {
            return to;
        }
        // The game takes no shot at a place too near or behind a wall, and gives six tries.
        if self.presses > 2 {
            return self.give_up("No shot from there. Tap another place.");
        }
        self.press(ram, A)
    }

    fn give(&mut self, ram: &[u8], at: i32) -> u32 {
        let one = lemming(ram, at);
        let place = chosen(ram);
        let kind = kind_of(ram, place);
        let name = skill(kind).map_or("", |s| s.0);
        let left = count_of(ram, place);
        let before = match self.before {
            Some(before) => before,
            None if left == 0 && name.is_empty() => return self.done(),
            None if left == 0 => return self.give_up(format!("{name}: none left.")),
            None => *self.before.insert(left),
        };
        if left < before {
            return if aimed(kind) { self.give_up("Now tap where to shoot.") } else { self.done() };
        }
        let Some(one) = one else { return self.give_up("That lemming is gone.") };
        let view = view_at(ram);
        let steer = self.toward(ram, one.x - view.x + TO_LEMMING[0], (one.y - view.y + TO_LEMMING[1]).min(FIELD_HAND_MAX_Y));
        let h = hand_at(ram);
        let (dx, dy) = (h.x + view.x + 16 - one.x, h.y + view.y + 16 - one.y);
        let on = (4..16).contains(&dx) && (-6..14).contains(&dy);
        if !on || !under_hand(ram) || h.y > FIELD_HAND_MAX_Y {
            return steer;
        }
        if self.presses >= 3 && ram.u8(PRESSED + A.1) == 0 {
            return self.give_up(format!("{name}: not for that lemming now."));
        }
        steer | self.press(ram, A)
    }
}

/// How far the cursor goes in the next frame, held that way (`back`: left or up).
fn next_step(ram: &[u8], down: bool, back: bool) -> i32 {
    if (ram.s16(if down { WAY_Y } else { WAY_X }) < 0) != back {
        return SPEED[0];
    }
    SPEED[ram.u16(if down { HELD_Y } else { HELD_X }).min(35) as usize]
}

/// The lemming a finger meant at a place of the level: the nearest within reach that `takes`.
fn meant(ram: &[u8], x: i32, y: i32, takes: impl Fn(&Lemming) -> bool) -> Option<Lemming> {
    lemmings(ram)
        .filter(|one| takes(one))
        .map(|one| ((x - one.x - MIDDLE[0]).pow(2) + (y - one.y - MIDDLE[1]).pow(2), one))
        .filter(|&(far, _)| far <= REACH * REACH)
        .min_by_key(|&(far, _)| far)
        .map(|(_, one)| one)
}

#[derive(Default)]
struct Lemmings2Hand {
    cursor: Cursor,
    stick: [f32; 2],
    left_stick: [f32; 2],
    slow: StickCursor,
    /// Which way the next frame of a slanted look takes.
    turn: bool,
    without: u32,
    frame: u64,
    bomb_at: Option<u64>,
    /// The drag under way: where it began, and the view then.
    dragged: Option<(Spot, Place)>,
}

impl Lemmings2Hand {
    fn tap(&mut self, rom: &[u8], ram: &[u8], spot: Spot) -> bool {
        let Spot { x, y, .. } = spot;
        if !(0..VIEW_W).contains(&x) || !(0..224).contains(&y) {
            return false;
        }
        // The cursor's finger is `TIP` pixels into it, and the cursor `FIELD_Y` pixels down the picture.
        let at = [x - TIP, y - FIELD_Y - TIP];
        if !in_level(ram) {
            self.cursor.ask(Order::Click(at[0], at[1]));
            return true;
        }
        if y >= BAR_TOP {
            self.bar(x, y);
        } else if y < FIELD_Y {
            return false;
        } else if fan(ram) {
            self.cursor.ask(Order::Blow(at[0], at[1], PUFF));
        } else {
            let view = view_at(ram);
            let (lx, ly) = (x + view.x, y - FIELD_Y + view.y);
            let kind = kind_of(ram, chosen(ram));
            let one = (!aiming(ram)).then(|| meant(ram, lx, ly, |l| can_take(rom, l.doing, kind))).flatten();
            if one.is_none() && !aiming(ram) && meant(ram, lx, ly, |_| true).is_some() {
                let name = skill(kind).map_or("This", |s| s.0);
                self.cursor.said.push_back(format!("{name}: not for that lemming now."));
            }
            self.cursor.ask(match one {
                _ if aiming(ram) => Order::Aim(lx, ly),
                Some(one) => Order::Give(one.at),
                None => Order::Move(at[0], at[1]),
            });
        }
        true
    }

    fn bar(&mut self, x: i32, y: i32) {
        let order = if x < SIGNS_LEFT {
            Order::Skill(x >> 5)
        } else if y >= SIGNS_LOWER {
            if x < SIGNS_MIDDLE {
                Order::Fan
            } else {
                Order::Fast
            }
        } else if x < SIGNS_MIDDLE {
            Order::Pause
        } else {
            return self.bomb();
        };
        self.cursor.ask(order);
    }

    fn bomb(&mut self) {
        if self.bomb_at.take().is_some_and(|at| self.frame - at < TWICE) {
            self.cursor.ask(Order::Bomb);
        } else {
            self.bomb_at = Some(self.frame);
            self.cursor.said.push_back("Tap the bomb again to blow up every lemming.".into());
        }
    }

    /// A finger dragging: the level goes with it as fast as the game scrolls; the fan blows at it.
    fn drag(&mut self, ram: &[u8], from: Spot, now: Spot) -> bool {
        if !in_level(ram) || from.y >= BAR_TOP {
            return false;
        }
        if fan(ram) {
            self.cursor.ask(Order::Blow(now.x - TIP, now.y - FIELD_Y - TIP, BLOW));
            return true;
        }
        let start = match self.dragged {
            Some((began, view)) if began == from => view,
            _ => view_at(ram),
        };
        self.dragged = Some((from, start));
        self.cursor.ask(Order::View(start.x + from.x - now.x, start.y + from.y - now.y));
        true
    }

    fn lifted(&mut self, ram: &[u8], way: &[Spot]) -> bool {
        let last = self.dragged.take();
        let (Some(&from), Some(&to)) = (way.first(), way.last()) else { return false };
        if !in_level(ram) {
            return false;
        }
        // The finger is off the picture: the fan stops with it.
        if fan(ram) {
            self.cursor.cancel();
            return true;
        }
        match last {
            None => {
                let taken = self.drag(ram, from, to);
                self.dragged = None;
                taken
            }
            Some((from, view)) => {
                // The view is on its way already: only the last of the way is new.
                if !self.cursor.orders.is_empty() {
                    self.cursor.ask(Order::View(view.x + from.x - to.x, view.y + from.y - to.y));
                }
                true
            }
        }
    }

    /// The directions for the left stick, which moves the cursor.
    fn move_cursor(&mut self, ram: &[u8], held: u32) -> Option<u32> {
        let step = |axis, back| next_step(ram, axis == 1, back);
        self.slow.ways(self.left_stick, SPEED[35] as f32, true, step).filter(|_| held & B.0 == 0 && in_level(ram))
    }

    /// The buttons the right stick holds: the view moves one way at a time, so for a slant the two take turns.
    fn look_around(&mut self, ram: &[u8], held: u32) -> Option<u32> {
        let [x, y] = self.stick;
        if x.hypot(y) <= LOOK || held & B.0 != 0 || !in_level(ram) {
            return None;
        }
        let across = if x < 0.0 { LEFT } else { RIGHT };
        let up = if y < 0.0 { UP } else { DOWN };
        let slant = x.abs() * 2.0 > y.abs() && y.abs() * 2.0 > x.abs();
        self.turn = !self.turn;
        let way = if if slant { self.turn } else { x.abs() > y.abs() } { across } else { up };
        // Two pushes in quick succession would be the game's two B, its fast forward: the second waits.
        Some(if b_waits(ram) { 0 } else { B.0 | way })
    }
}

impl Hand for Lemmings2Hand {
    fn touch(&mut self, now: &Moment, touch: Touch) -> bool {
        let (rom, ram) = (now.m.rom, now.m.ram);
        match touch {
            Touch::Tap(spot) => self.tap(rom, ram, spot),
            Touch::Drags { from, now } => self.drag(ram, from, now),
            Touch::Lifted { way, still: true } => way.first().is_some_and(|&spot| self.tap(rom, ram, spot)),
            Touch::Lifted { way, .. } => self.lifted(ram, way),
            Touch::Press { what, numbers: [first, second] } => {
                let order = match what {
                    "skill" if (0..8).contains(&first) => Order::Skill(first),
                    "pause" => Order::Pause,
                    "fast" => Order::Fast,
                    "fan" => Order::Fan,
                    "look" => Order::View(first - VIEW_W / 2, second - VIEW_H / 2),
                    _ => return false,
                };
                self.cursor.ask(order);
                true
            }
            _ => false,
        }
    }

    fn right_stick(&mut self, at: [f32; 2]) {
        self.stick = at;
    }

    fn left_stick(&mut self, at: [f32; 2]) {
        self.left_stick = at;
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        self.frame += 1;
        let ram = now.m.ram;
        let (without, more) = match self.look_around(ram, held).or_else(|| self.move_cursor(ram, held)) {
            Some(more) => (WAYS, more),
            None => (0, 0),
        };
        self.without = without;
        // A slow push leaves out frames, but the player has the cursor.
        more | self.cursor.frame(ram, held & !without | more | without)
    }

    fn without(&self) -> u32 {
        self.without
    }

    fn cancel(&mut self) {
        self.cursor.cancel();
        (self.bomb_at, self.dragged) = (None, None);
    }

    fn said(&mut self) -> Option<String> {
        self.cursor.said.pop_front()
    }

    fn busy(&self) -> bool {
        !self.cursor.orders.is_empty()
    }
}

pub static HANDS: Hands = Hands {
    label: "Tap to give skills",
    hint: "Tap a skill, then a lemming. Tap the ground to move the hand there. Drag to look round. Any button takes the hand back.",
    controls: "Tap a skill on the bar, then tap a lemming: the hand goes to it and gives it the skill. After an archer or a roper, tap where to shoot. A tap on the ground only moves the hand; a drag looks round, every way. Tap the fan, then tap or drag where it is to blow; tap it again to put it away. The bomb wants two taps. Tap the paw prints to pause: you can still look round and choose a skill, and giving one goes on with the game. Tap the signs on the game's other screens to press them. Any button of yours stops the hand.",
    on_with_touch: true,
    changes: &[],
    open: |_| Some(Box::new(Lemmings2Hand::default())),
};
