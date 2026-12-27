// SPDX-License-Identifier: GPL-3.0-only
//! Decides what each screen shows. The game gets the largest screen, whatever id the system gave it, and the second
//! screen is the smallest of the others.

/// Anything narrower or lower than this many pixels is ignored; some handhelds report a fake screen.
const LEAST_SIDE: f32 = 200.0;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum State {
    /// Private to another app, or no longer there.
    Unfit,
    Asleep,
    On,
}

/// A screen as the system reports it.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Display {
    pub id: i32,
    pub width: f32,
    pub height: f32,
    /// Dots per inch across and down. The system's values can be wrong.
    pub dpi: [f32; 2],
    /// The density that sets the size of the system's text.
    pub density: f32,
    pub state: State,
}

/// Screens for which the system gives no real value: model, size, and the pixels per inch that the maker states.
const KNOWN: [(&str, f32, f32, f32); 1] = [("Retroid Pocket Duo", 1280.0, 960.0, 356.0)];

/// Pixels per millimetre of the physical screen.
pub fn per_mm(model: &str, width: f32, height: f32, dpi: [f32; 2], density: f32) -> f32 {
    // The same round number in both directions is not a measured value.
    if dpi[0] == dpi[1] && (dpi[0] == density || dpi[0] % 40.0 == 0.0) {
        let known = KNOWN.iter().find(|(name, w, h, _)| {
            name.eq_ignore_ascii_case(model) && w.max(*h) == width.max(height) && w.min(*h) == width.min(height)
        });
        if let Some((_, _, _, dpi)) = known {
            return dpi / 25.4;
        }
    }
    if sane(dpi) {
        (dpi[0] + dpi[1]) / 2.0 / 25.4
    } else {
        (if density > 0.0 { density } else { 160.0 }) / 25.4
    }
}

fn sane(dpi: [f32; 2]) -> bool {
    dpi.iter().all(|d| (60.0..1200.0).contains(d))
}

/// In square millimetres, or in pixels if one of the screens does not know its size.
fn area(display: &Display, real: bool) -> f32 {
    let pixels = display.width * display.height;
    if real {
        pixels / (display.dpi[0] * display.dpi[1])
    } else {
        pixels
    }
}

fn others(displays: &[Display], own: i32, state: State) -> impl Iterator<Item = &Display> {
    displays
        .iter()
        .filter(move |d| d.id != own && d.state == state && d.width.min(d.height) >= LEAST_SIDE)
}

fn real(displays: &[Display], own: i32) -> bool {
    displays.iter().filter(|d| d.id == own).chain(others(displays, own, State::On)).all(|d| sane(d.dpi))
}

/// The id of the second screen, if the app is on the screen `own`.
pub fn second(displays: &[Display], own: i32) -> Option<i32> {
    let real = real(displays, own);
    others(displays, own, State::On).min_by(|a, b| area(a, real).total_cmp(&area(b, real))).map(|d| d.id)
}

/// Whether there is a second screen, on or asleep.
pub fn two(displays: &[Display], own: i32) -> bool {
    others(displays, own, State::On).chain(others(displays, own, State::Asleep)).next().is_some()
}

/// The id of the largest screen, if the app is not on it. The game should start again there.
pub fn larger(displays: &[Display], own: i32) -> Option<i32> {
    let real = real(displays, own);
    let here = displays.iter().find(|d| d.id == own)?;
    others(displays, own, State::On)
        .filter(|d| area(d, real) > area(here, real))
        .max_by(|a, b| area(a, real).total_cmp(&area(b, real)))
        .map(|d| d.id)
}

#[cfg(test)]
mod tests {
    use super::*;

    const TOP: Display =
        Display { id: 0, width: 1920.0, height: 1080.0, dpi: [369.0, 369.0], density: 369.0, state: State::On };
    const BOTTOM: Display =
        Display { id: 2, width: 1280.0, height: 960.0, dpi: [320.0, 320.0], density: 320.0, state: State::On };

    #[test]
    fn two_screens() {
        let both = [BOTTOM, TOP];
        assert_eq!((second(&both, 0), larger(&both, 0), two(&both, 0)), (Some(2), None, true));
        assert_eq!((second(&both, 2), larger(&both, 2)), (Some(0), Some(0)));
    }

    #[test]
    fn one_screen_or_one_asleep() {
        let asleep = [TOP, Display { state: State::Asleep, ..BOTTOM }];
        assert_eq!((second(&asleep, 0), two(&asleep, 0)), (None, true));
        let pretend = [TOP, Display { width: 1.0, height: 1.0, ..BOTTOM }, Display { state: State::Unfit, ..BOTTOM }];
        assert_eq!((second(&pretend, 0), two(&pretend, 0)), (None, false));
    }

    #[test]
    fn millimetres() {
        let duo = |model| per_mm(model, 1280.0, 960.0, [320.0; 2], 320.0);
        assert!((duo("Retroid Pocket Duo") - 14.02).abs() < 0.01);
        assert!((duo("Another") - 12.60).abs() < 0.01);
        assert!((per_mm("Another", 100.0, 100.0, [0.0; 2], 0.0) - 6.30).abs() < 0.01);
    }
}
