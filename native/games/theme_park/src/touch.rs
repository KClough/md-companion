// SPDX-License-Identifier: GPL-3.0-only
//! Taps and drags on the picture and on the map page, turned into the game's own pad presses, one edge at a time. The
//! park's name can also be typed.

use crate::menus::{entry, pointer, screen, tool, Screen};
use crate::park::{camera, can_pan, cell, Point};
use shared::nameentry::{letters, Grid, Marker, NameEntry, Prompt, A, B};
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;
use std::collections::VecDeque;
use widescreen::Spot;

/// A button: its bit in the byte the game puts the pad together in (`$CDA2`, at `$4FB0`..`$505C`), and on the pad.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Key {
    game: i32,
    pad: u32,
}

const LEFT: Key = Key { game: 1, pad: 4 };
const RIGHT: Key = Key { game: 2, pad: 8 };
const UP: Key = Key { game: 4, pad: 1 };
const DOWN: Key = Key { game: 8, pad: 2 };
const KEY_A: Key = Key { game: 16, pad: A };
const KEY_B: Key = Key { game: 32, pad: B };
const START: Key = Key { game: 128, pad: 0x80 };

/// The squares the pointer can stand on.
fn valid(p: Point) -> bool {
    (1..=46).contains(&p.x) && (1..=43).contains(&p.y)
}

fn toward(p: Point, t: Point) -> Option<Key> {
    if p.x != t.x {
        Some(if p.x < t.x { RIGHT } else { LEFT })
    } else if p.y != t.y {
        Some(if p.y < t.y { DOWN } else { UP })
    } else {
        None
    }
}

/// The way to a menu's choice, up or down first where the menu asks for it.
fn steer(screen: Screen, p: Point, t: Point) -> Option<Key> {
    match screen {
        Screen::Icons if p.y == 117 && t.y != 117 => Some(UP),
        Screen::Buy(_) | Screen::Quick(8) if p.y != t.y => Some(if p.y < t.y { DOWN } else { UP }),
        _ => toward(p, t),
    }
}

/// One press: held until the game has read it, then waited out until it has seen the button released.
struct Press {
    key: Option<Key>,
    wait: i32,
    age: i32,
}

/// What a press asks for in a frame.
enum Pressed {
    Hold(u32),
    /// The game never read the button.
    Unread,
    Over,
}

impl Press {
    fn new(key: Key, wait: i32) -> Self {
        Press { key: Some(key), wait, age: 0 }
    }

    fn next(&mut self, ram: &[u8]) -> Pressed {
        if let Some(key) = self.key {
            if ram.u8(0xcda2) & key.game == 0 {
                self.age += 1;
                return if self.age > 24 { Pressed::Unread } else { Pressed::Hold(key.pad) };
            }
            self.key = None;
        }
        self.wait -= 1;
        if self.wait >= 0 || ram.u8(0xcda2) != 0 {
            Pressed::Hold(0)
        } else {
            Pressed::Over
        }
    }
}

/// The square under a dot of the console's picture, with the camera at `origin`.
fn square(p: Point, origin: Point) -> Point {
    let x = origin.x + (p.x + 104 - (p.y + 1).div_euclid(2)).div_euclid(24) - 8;
    Point { x, y: origin.y + p.y.div_euclid(16) - 6 }
}

/// Above the icon strip.
fn on_ground(p: Point) -> bool {
    (0..192).contains(&p.y)
}

/// Fills the gap between two samples of a drag with steps along one axis each.
fn extend(route: &mut Vec<Point>, end: Point) {
    let Some(&from) = route.last() else { return route.push(end) };
    let (dx, dy) = (end.x - from.x, end.y - from.y);
    let n = dx.abs().max(dy.abs());
    // To the nearest, halves upward.
    let part = |d: i32, i: i32| (2 * d * i + n).div_euclid(2 * n);
    for i in 1..=n {
        let next = Point { x: from.x + part(dx, i), y: from.y + part(dy, i) };
        let last = *route.last().unwrap_or(&from);
        if next.x != last.x {
            route.push(Point { x: next.x, y: last.y });
        }
        if next.y != last.y {
            route.push(next);
        }
    }
}

struct Order {
    screen: Screen,
    tool: i32,
    route: VecDeque<Point>,
    /// Pressed at each place of the route, and on its own when the route is empty.
    action: Option<Key>,
    /// The ground of the square just built on, which must change.
    check: Option<i32>,
    /// Frames left before it is given up.
    left: i32,
}

/// The pointer on its way to a square tapped on the map page.
struct Pan {
    target: Point,
    press: Option<Press>,
    left: i32,
}

fn name_marker(now: &Moment) -> Option<Marker> {
    let ram = now.m.ram;
    let open = now.cpu.r[15] & 0xffff == 0xff04 && ram.u32(0xff30) == 0x554f8 && ram.u32(0xff04) == 0x27ce;
    let length = ram.u8(0xff1b);
    (open && length <= 16).then(|| Marker { x: ram.u8(0x2bb6), y: ram.u8(0x2bbc), text: letters(ram, 0x20dc, length as usize) })
}

/// Start also accepts the park's settings: that choice stays with the player, so nothing ends the name.
static NAME: Grid = Grid {
    rows: &["ABCDEF", "GHIJKL", "MNOPQR", "STUVWX", "YZ "],
    limit: 16,
    wrap: None,
    accept: A,
    erase: B,
    end: (0, -1),
    read: name_marker,
};

struct Finger {
    name: NameEntry,
    order: Option<Order>,
    pan: Option<Pan>,
    press: Option<Press>,
    said: VecDeque<String>,
    /// Frames the game has read no button.
    ready: i32,
    /// A finger drags over the park: its path is taken when it lifts.
    drawing: bool,
}

impl Finger {
    fn start(&mut self, screen: Screen, tool: i32, route: Vec<Point>, action: Option<Key>) -> bool {
        let left = 300 + route.len() as i32 * 50;
        self.order = Some(Order { screen, tool, route: route.into(), action, check: None, left });
        true
    }

    /// A tap on a dot of the console's picture, or a finger that rests there.
    fn choose(&mut self, now: &Moment, p: Point, hold: bool) -> bool {
        self.cancel();
        let Some(screen) = screen(&now.m) else { return false };
        let tool = tool(now.m.ram);
        if screen == Screen::Park {
            if hold || (p.y >= 192 && p.y < 224 && (0..320).contains(&p.x)) {
                return self.start(screen, tool, Vec::new(), Some(START));
            }
            let target = square(p, camera(now.m.ram));
            if !on_ground(p) || !valid(target) {
                return false;
            }
            let place = matches!(tool, 1 | 2 | 3 | 5 | 6 | 7 | 8 | 9 | 11 | 12 | 15 | 17);
            return self.start(screen, tool, vec![target], place.then_some(KEY_A));
        }
        if hold && screen != Screen::Icons {
            let taken = !matches!(screen, Screen::Question | Screen::Offer);
            return taken && self.start(screen, tool, Vec::new(), Some(START));
        }
        let Some(target) = entry(screen, p.x, p.y) else { return false };
        // Only the build icons have quick choices.
        if hold && !(target.y == 69 && target.x != 144 || target.y == 93 && target.x <= 144) {
            return false;
        }
        self.start(screen, tool, vec![target], Some(if hold { KEY_B } else { KEY_A }))
    }

    /// Whether a drag from `from` is the park's: to move over it, or to lay paths and queues.
    fn draws(now: &Moment, from: Point) -> bool {
        screen(&now.m) == Some(Screen::Park) && matches!(tool(now.m.ram), 0 | 2 | 3) && on_ground(from)
    }

    /// The finger of a drag was lifted.
    fn drawn(&mut self, now: &Moment, way: &[Spot]) -> bool {
        self.cancel();
        let path: Vec<Point> = way.iter().map(|s| Point { x: s.x, y: s.y }).collect();
        if screen(&now.m) != Some(Screen::Park) || !path.iter().all(|&p| on_ground(p)) {
            return false;
        }
        let (origin, tool) = (camera(now.m.ram), tool(now.m.ram));
        let cells: Vec<Point> = path.iter().map(|&p| square(p, origin)).collect();
        let (Some(&first), Some(&last)) = (cells.first(), cells.last()) else { return false };
        if tool == 0 {
            let x = (origin.x + first.x - last.x).clamp(1, 46);
            let y = (origin.y + first.y - last.y).clamp(1, 43);
            return self.start(Screen::Park, tool, vec![Point { x, y }], None);
        }
        if !matches!(tool, 2 | 3) || !cells.iter().all(|&p| valid(p)) {
            return false;
        }
        let mut route = Vec::new();
        for p in cells {
            extend(&mut route, p);
            if route.len() > 128 {
                return false;
            }
        }
        self.start(Screen::Park, tool, route, Some(KEY_A))
    }

    fn pan(&mut self, ram: &[u8]) -> u32 {
        let Some(pan) = &mut self.pan else { return 0 };
        pan.left -= 1;
        if pan.left > 0 && can_pan(ram) {
            if let Some(press) = &mut pan.press {
                if let Pressed::Hold(buttons) = press.next(ram) {
                    return buttons;
                }
            }
            if let Some(way) = toward(camera(ram), pan.target) {
                let mut press = Press::new(way, 6);
                let buttons = if let Pressed::Hold(buttons) = press.next(ram) { buttons } else { 0 };
                pan.press = Some(press);
                return buttons;
            }
        }
        self.pan = None;
        0
    }

    fn give_up(&mut self, why: &str) -> u32 {
        self.said.push_back(why.into());
        self.cancel();
        0
    }

    fn follow(&mut self, now: &Moment) -> u32 {
        let ram = now.m.ram;
        let Some(order) = &mut self.order else { return 0 };
        order.left -= 1;
        if order.left <= 0 {
            return self.give_up("Pointer stopped before reaching the target.");
        }
        if let Some(press) = &mut self.press {
            match press.next(ram) {
                Pressed::Hold(buttons) => return buttons,
                Pressed::Unread => return self.give_up("The game did not read the button."),
                Pressed::Over => self.press = None,
            }
            if order.route.is_empty() {
                self.cancel();
                return 0;
            }
        }
        if screen(&now.m) != Some(order.screen) || tool(ram) != order.tool {
            self.cancel();
            return 0;
        }
        let target = order.route.front().copied();
        let park = order.screen == Screen::Park;
        if let (Some(ground), Some(t)) = (order.check, target) {
            if ram.u8(cell(t.x, t.y) + 2) == ground {
                let why = format!("Stopped at {}, {}. The park did not accept that square.", t.x, t.y);
                return self.give_up(&why);
            }
            order.check = None;
            order.route.pop_front();
            if order.route.is_empty() {
                self.cancel();
            }
            return 0;
        }
        let at = if park { camera(ram) } else { pointer(ram) };
        let way = target.and_then(|t| if park { toward(at, t) } else { steer(order.screen, at, t) });
        if let (None, Some(t), false) = (way, target, park) {
            // The arrow glides after the selection changes: wait for it to settle.
            let vram = &now.m.vdp.vram[..];
            if (vram.u16(0xf006) - 128 - t.x).abs() > 2 || (vram.u16(0xf000) - 128 - t.y).abs() > 2 {
                return 0;
            }
        }
        if way.is_none() && order.action.is_none() {
            self.cancel();
            return 0;
        }
        if ram.u8(0xcda2) != 0 {
            return 0;
        }
        self.ready += 1;
        if self.ready < 3 {
            return 0;
        }
        self.ready = 0;
        if way.is_none() {
            match target {
                // A path or a queue: the next square waits for this one's ground to change.
                Some(t) if park && order.action == Some(KEY_A) && matches!(order.tool, 2 | 3) => {
                    order.check = Some(ram.u8(cell(t.x, t.y) + 2));
                }
                _ => order.route.clear(),
            }
        }
        let Some(key) = way.or(order.action) else { return 0 };
        let wait = if way.is_none() { 12 } else if park { 6 } else { 13 };
        let mut press = Press::new(key, wait);
        let buttons = if let Pressed::Hold(buttons) = press.next(ram) { buttons } else { 0 };
        self.press = Some(press);
        buttons
    }
}

impl Hand for Finger {
    fn touch(&mut self, now: &Moment, touch: Touch) -> bool {
        let dot = |s: Spot| Point { x: s.x, y: s.y };
        match touch {
            Touch::Tap(spot) => !spot.display && self.choose(now, dot(spot), false),
            Touch::Rests(spot) => !spot.display && self.choose(now, dot(spot), true),
            Touch::Drags { from, .. } => {
                if !self.drawing && Self::draws(now, dot(from)) {
                    self.cancel();
                    self.drawing = true;
                }
                self.drawing
            }
            Touch::Lifted { way, still } => std::mem::take(&mut self.drawing) && !still && self.drawn(now, way),
            Touch::Map { x, y } => {
                let target = Point { x, y };
                self.cancel();
                self.pan = valid(target).then_some(Pan { target, press: None, left: 850 });
                self.pan.is_some()
            }
            Touch::Gone | Touch::Press { .. } => false,
        }
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        if held != 0 {
            self.cancel();
            return 0;
        }
        if self.pan.is_some() {
            self.pan(now.m.ram)
        } else if self.order.is_some() {
            self.follow(now)
        } else {
            self.name.frame(now, held)
        }
    }

    fn cancel(&mut self) {
        self.name.cancel();
        (self.order, self.pan, self.press, self.ready, self.drawing) = (None, None, None, 0, false);
    }

    fn said(&mut self) -> Option<String> {
        self.said.pop_front().or_else(|| self.name.said())
    }

    fn prompt(&self, now: &Moment) -> Option<Prompt> {
        self.name.prompt(now)
    }

    fn typed(&mut self, now: &Moment, text: &str) -> String {
        self.cancel();
        self.name.enter(now, text)
    }

    fn busy(&self) -> bool {
        self.pan.is_some() || self.name.busy()
    }
}

pub static HANDS: Hands = Hands {
    label: "Tap to scroll and build",
    hint: "Tap the bottom strip for icons. Tap to choose or place. Hold a build icon for quick choices.",
    controls: "Tap the park to scroll or use the selected tool. Drag to pan or lay paths and queues. Hold the park for icons. Press a control to stop.",
    on_with_touch: true,
    changes: &[],
    open: |_| {
        Some(Box::new(Finger {
            name: NameEntry::new(&NAME),
            order: None,
            pan: None,
            press: None,
            said: VecDeque::new(),
            ready: 0,
            drawing: false,
        }))
    },
};
