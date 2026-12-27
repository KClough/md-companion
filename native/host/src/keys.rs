// SPDX-License-Identifier: GPL-3.0-only
//! Keys of a keyboard by position, with the names of `KeyboardEvent.code` in web browsers ("KeyZ" is left of X on every
//! keyboard).

/// The name for an Android key code (`KeyEvent`); `None` for a key that is left to the system.
pub fn name(code: i32) -> Option<&'static str> {
    const DIGITS: [&str; 10] = ["Digit0", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9"];
    const LETTERS: [&str; 26] = [
        "KeyA", "KeyB", "KeyC", "KeyD", "KeyE", "KeyF", "KeyG", "KeyH", "KeyI", "KeyJ", "KeyK", "KeyL", "KeyM", "KeyN", "KeyO", "KeyP",
        "KeyQ", "KeyR", "KeyS", "KeyT", "KeyU", "KeyV", "KeyW", "KeyX", "KeyY", "KeyZ",
    ];
    const F: [&str; 12] = ["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12"];
    const NUMPAD: [&str; 10] =
        ["Numpad0", "Numpad1", "Numpad2", "Numpad3", "Numpad4", "Numpad5", "Numpad6", "Numpad7", "Numpad8", "Numpad9"];
    let of = |names: &[&'static str], first: i32| Some(names[(code - first) as usize]);
    Some(match code {
        7..=16 => return of(&DIGITS, 7),
        29..=54 => return of(&LETTERS, 29),
        131..=142 => return of(&F, 131),
        144..=153 => return of(&NUMPAD, 144),
        19 => "ArrowUp",
        20 => "ArrowDown",
        21 => "ArrowLeft",
        22 => "ArrowRight",
        55 => "Comma",
        56 => "Period",
        57 => "AltLeft",
        58 => "AltRight",
        59 => "ShiftLeft",
        60 => "ShiftRight",
        61 => "Tab",
        62 => "Space",
        66 => "Enter",
        67 => "Backspace",
        68 => "Backquote",
        69 => "Minus",
        70 => "Equal",
        71 => "BracketLeft",
        72 => "BracketRight",
        73 => "Backslash",
        74 => "Semicolon",
        75 => "Quote",
        76 => "Slash",
        82 => "ContextMenu",
        92 => "PageUp",
        93 => "PageDown",
        111 => "Escape",
        112 => "Delete",
        113 => "ControlLeft",
        114 => "ControlRight",
        122 => "Home",
        123 => "End",
        124 => "Insert",
        154 => "NumpadDivide",
        155 => "NumpadMultiply",
        156 => "NumpadSubtract",
        157 => "NumpadAdd",
        158 => "NumpadDecimal",
        160 => "NumpadEnter",
        _ => return None,
    })
}
