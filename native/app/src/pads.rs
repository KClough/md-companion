// SPDX-License-Identifier: GPL-3.0-only
//! Maps controllers and keyboards to the console's buttons and the player's other actions.

use mdhost::pad;
use mdprogram::keys::{pad_name, Keymap, Pad, System, SystemButtons, ACTIONS, CONSOLE_BUTTONS, SELECT, START};

/// The host's buttons in the order of the standard gamepad layout. The player's layouts are stored as these numbers.
const NUMBERS: [u32; 16] = [
    pad::A, pad::B, pad::X, pad::Y, pad::L1, pad::R1, pad::L2, pad::R2, pad::SELECT, pad::START, pad::L3, pad::R3,
    pad::UP, pad::DOWN, pad::LEFT, pad::RIGHT,
];
/// The console's bits (`ControlPad::buttons`) of the first `ACTIONS`, in their order.
const CONSOLE: [u32; CONSOLE_BUTTONS] = [0, 1, 2, 3, 6, 4, 5, 7, 10, 9, 8, 11];
const UP_DOWN: u32 = 0b0011;
const LEFT_RIGHT: u32 = 0b1100;
/// Buttons that save, load and change the slot while Select is held.
const PARTNERS: u32 = 1 << 4 | 1 << 5 | 1 << 14 | 1 << 15;
/// How far the right stick is pushed for a flick, how near the middle it must return before the next, and the frames the
/// button is held.
const FLICK: f32 = 0.5;
const MIDDLE: f32 = 0.25;
const TAPPED: u8 = 2;

/// Y, which marks the moment with Select.
const MARK: u32 = 3;
/// The console's buttons in the order of its bits.
const CONSOLE_NAMES: [&str; CONSOLE_BUTTONS] = ["Up", "Down", "Left", "Right", "B", "C", "A", "Start", "Z", "Y", "X", "Mode"];

/// The controllers by their names, for the log and Input display.
#[derive(Default)]
pub struct Controllers {
    names: Vec<(i32, String)>,
    /// The one used last.
    last: Option<i32>,
    /// The keyboard or the on-screen controls, if they were used after that.
    other: Option<&'static str>,
}

impl Controllers {
    pub fn name(&mut self, device: i32, name: Option<String>) {
        self.names.retain(|(d, _)| *d != device);
        self.names.extend(name.map(|name| (device, name)));
    }

    pub fn knows(&self, device: i32) -> bool {
        self.names.iter().any(|(d, _)| *d == device)
    }

    pub fn is_there(&self) -> bool {
        !self.names.is_empty()
    }

    /// The keyboard or the on-screen controls were used.
    pub fn used(&mut self, other: &'static str) {
        self.other = Some(other);
    }

    /// See `used`; None after a button of a controller.
    pub fn other(&self) -> Option<&'static str> {
        self.other
    }

    fn of(&self, device: Option<i32>) -> &str {
        self.names.iter().find(|(d, _)| Some(*d) == device).map_or("Controller", |(_, name)| name)
    }

    /// Notes a press, and returns its line for the log.
    pub fn press(&mut self, device: i32, button: u32, down: bool) -> String {
        (self.last, self.other) = (Some(device), None);
        let pressed = common(button);
        let code = if pressed.buttons != 0 { pad_name(&pressed.buttons.trailing_zeros().to_string()) } else { "left stick".into() };
        format!("{}: {code} {}", self.of(self.last), if down { "down" } else { "up" })
    }

    /// The line for Input display: the device used last, and the console's buttons that are held.
    pub fn words(&self, console: u32) -> String {
        let names: Vec<&str> = CONSOLE_NAMES.iter().enumerate().filter(|(n, _)| console >> n & 1 != 0).map(|(_, name)| *name).collect();
        format!("{}: {}", self.other.unwrap_or(self.of(self.last)), if names.is_empty() { "nothing pressed".into() } else { names.join(" ") })
    }
}

/// Converts the host's button bits to the standard layout, with the left stick.
pub fn common(bits: u32) -> Pad {
    let side = |less: u32, more: u32| f32::from(bits & pad::LEFT_STICK * more != 0) - f32::from(bits & pad::LEFT_STICK * less != 0);
    Pad {
        buttons: (0..16).filter(|n| bits & NUMBERS[*n] != 0).fold(0, |out, n| out | 1 << n),
        left: (side(pad::LEFT, pad::RIGHT), side(pad::UP, pad::DOWN)),
        right: (0.0, 0.0),
    }
}

/// All controllers merged into one, with presses that began and ended since the last frame.
fn merged(pads: &[mdhost::Pad]) -> Pad {
    let mut all = Pad::default();
    for from in pads {
        let bits = from.held | from.pressed;
        all.buttons |= common(bits).buttons;
        let [x, y, right_x, right_y] = from.sticks;
        for (stick, to) in [((x, y), &mut all.left), ((right_x, right_y), &mut all.right)] {
            if stick.0.abs().max(stick.1.abs()) > to.0.abs().max(to.1.abs()) {
                *to = stick;
            }
        }
    }
    all
}

/// What the player holds and asks for in a frame.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Held {
    /// For the console's first pad.
    pub console: u32,
    pub fast: bool,
    pub rewind: bool,
    pub asked: Option<System>,
    /// The controller's right stick, as `shared::touch::Hand::right_stick` takes it.
    pub right_stick: [f32; 2],
    pub left_stick: [f32; 2],
}

impl Held {
    /// Adds what is held elsewhere than on a controller.
    pub fn and(self, other: Held) -> Held {
        let mut console = self.console | other.console;
        // A real pad cannot press two opposite directions.
        for both in [UP_DOWN, LEFT_RIGHT] {
            if console & both == both {
                console &= !both;
            }
        }
        Held { console, fast: self.fast || other.fast, rewind: self.rewind || other.rewind, ..self }
    }
}

/// A keyboard's keys that are down.
#[derive(Default)]
pub struct Keys {
    down: Vec<&'static str>,
    /// Went down since the last frame, so that a press shorter than a frame still counts.
    pressed: Vec<&'static str>,
}

impl Keys {
    pub fn change(&mut self, name: &'static str, down: bool) {
        self.down.retain(|key| *key != name);
        if down {
            self.down.push(name);
            self.pressed.push(name);
        }
    }

    pub fn holds(&self, name: &str) -> bool {
        self.down.contains(&name)
    }

    pub fn release(&mut self) {
        self.down.clear();
        self.pressed.clear();
    }

    /// What the keys mean for the coming frame.
    pub fn read(&mut self, map: &Keymap) -> Held {
        let mut held = Held::default();
        for key in self.down.iter().copied().chain(self.pressed.drain(..)) {
            match map.action(key) {
                Some("fast") => held.fast = true,
                Some("rewind") => held.rewind = true,
                action => {
                    let at = ACTIONS.iter().take(CONSOLE_BUTTONS).position(|(name, _)| Some(*name) == action);
                    held.console |= at.map_or(0, |at| 1 << CONSOLE[at]);
                }
            }
        }
        held
    }
}

pub struct PadReader {
    map: Keymap,
    system: SystemButtons,
    /// What is held now was meant for something else: the game gets nothing until all of it is released.
    stale: bool,
    /// Whether the buttons for Save state and Load state were held in the last frame.
    saves: [bool; 2],
    /// Select with Y marks the moment.
    pub marks: bool,
    /// The console's button for a flick of the right stick to each side, as in `facts::Game::right_stick`.
    pub flicks: &'static [(&'static str, &'static str)],
    flicked: bool,
    /// The button of the last flick, and the frames it is still held.
    tapped: (u32, u8),
}

impl PadReader {
    pub fn new(map: Keymap) -> PadReader {
        PadReader { map, system: SystemButtons::default(), stale: true, saves: [false; 2], marks: false, flicks: &[], flicked: false, tapped: (0, 0) }
    }

    /// Changes the layout. What is held stays held.
    pub fn set_map(&mut self, map: Keymap) {
        self.map = map;
    }

    pub fn await_release(&mut self) {
        self.stale = true;
    }

    fn flick(&mut self, (x, y): (f32, f32)) -> u32 {
        let far = x.abs().max(y.abs());
        self.flicked &= far >= MIDDLE;
        if far > FLICK && !self.flicked {
            let side = if x.abs() >= y.abs() { if x < 0.0 { "left" } else { "right" } } else if y < 0.0 { "up" } else { "down" };
            let button = self.flicks.iter().find(|(to, _)| *to == side).map(|(_, button)| *button);
            let at = ACTIONS.iter().position(|(action, _)| Some(*action) == button);
            (self.flicked, self.tapped) = (true, (at.map_or(0, |at| 1 << CONSOLE[at]), TAPPED));
        }
        let (button, left) = self.tapped;
        self.tapped.1 = left.saturating_sub(1);
        if left > 0 { button } else { 0 }
    }

    pub fn read(&mut self, pads: &[mdhost::Pad]) -> Held {
        let mut pad = merged(pads);
        // Also while the rest is ignored, so that a stick held since then does not count as a flick.
        let flick = self.flick(pad.right);
        let (mut asked, hide_start) = self.system.update(pad.buttons, self.marks);
        // Select alone opens the menu, unless the player assigned something else to it.
        if asked == Some(System::Select) {
            asked = (self.map.action(&SELECT.to_string()) == Some("menu")).then_some(System::Menu);
        }
        if pad.down(SELECT) {
            pad.buttons &= !PARTNERS;
        }
        if pad.down(SELECT) && self.marks {
            pad.buttons &= !(1 << MARK);
        }
        if hide_start {
            pad.buttons &= !(1 << START);
        }
        let holds = |action: &str| pad.holds(action, &self.map);
        if self.stale {
            self.tapped.1 = 0;
            self.stale = ACTIONS.iter().any(|(action, _)| holds(action));
            return Held { asked, ..Default::default() };
        }
        for (n, (action, ask)) in [("save", System::SaveState), ("load", System::LoadState)].into_iter().enumerate() {
            let now = holds(action);
            if now && !self.saves[n] {
                asked = Some(ask);
            }
            self.saves[n] = now;
        }
        let held = ACTIONS.iter().zip(CONSOLE).filter(|((action, _), _)| holds(action));
        let console = held.fold(flick, |out, (_, bit)| out | 1 << bit);
        let sticks = (pad.right.into(), pad.left.into());
        Held { console, fast: holds("fast"), rewind: holds("rewind"), asked, right_stick: sticks.0, left_stick: sticks.1 }.and(Held::default())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdprogram::keys::Places;

    fn read(reader: &mut PadReader, held: u32) -> Held {
        reader.read(&[mdhost::Pad { held, ..Default::default() }])
    }

    #[test]
    fn buttons_stand_where_the_hand_expects_them() {
        let mut reader = PadReader::new(Keymap::pad(false, &Places::new()));
        assert_eq!(read(&mut reader, pad::START), Held::default(), "held since before the game");
        read(&mut reader, 0);
        // A, B and C in a row from left to right, as X, A and B on the controller.
        for (button, bit) in [(pad::X, 6), (pad::A, 4), (pad::B, 5), (pad::START, 7), (pad::UP, 0), (pad::RIGHT, 3)] {
            assert_eq!(read(&mut reader, button).console, 1 << bit);
        }
        assert_eq!(read(&mut reader, pad::UP | pad::DOWN).console, 0);
        assert!(read(&mut reader, pad::R1).fast && read(&mut reader, pad::L1).rewind);
        // With Select held the shoulders are not fast forward and rewind.
        read(&mut reader, pad::SELECT);
        let save = read(&mut reader, pad::SELECT | pad::R1);
        assert_eq!(save, Held { asked: Some(System::SaveState), ..Default::default() });
        assert_eq!(read(&mut reader, 0).asked, None);
        read(&mut reader, pad::SELECT);
        assert_eq!(read(&mut reader, 0).asked, Some(System::Menu));
    }

    #[test]
    fn the_left_stick_is_told_with_its_amount_too() {
        let mut reader = PadReader::new(Keymap::pad(false, &Places::new()));
        let mut read = |x| {
            let held = reader.read(&[mdhost::Pad { sticks: [x, 0.0, 0.0, 0.0], ..Default::default() }]);
            (held.console, held.left_stick)
        };
        assert_eq!([read(0.0), read(0.3), read(1.0)], [(0, [0.0; 2]), (0, [0.3, 0.0]), (1 << 3, [1.0, 0.0])]);
    }

    #[test]
    fn a_flick_of_the_right_stick_is_one_tap() {
        let mut reader = PadReader::new(Keymap::pad(false, &Places::new()));
        reader.flicks = &[("left", "X"), ("up", "Y")];
        let mut read = |x, y| reader.read(&[mdhost::Pad { sticks: [0.0, 0.0, x, y], ..Default::default() }]).console;
        assert_eq!([read(-1.0, 0.0), read(-1.0, 0.0)], [0, 0], "held since before the game");
        assert_eq!(read(0.0, 0.0), 0);
        let (x, y) = (1 << 10, 1 << 9);
        assert_eq!([read(-0.9, 0.3), read(-0.4, 0.0), read(-0.9, 0.0), read(0.1, 0.0), read(0.2, -0.8)], [x, x, 0, 0, y]);
    }
}
