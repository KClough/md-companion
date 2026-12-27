// SPDX-License-Identifier: GPL-3.0-only
//! Layouts on one screen: the area of the game and the places for panels beside it.
//!
//! A layout has its places in a column at one edge, and the game gets the rest. Each place shows one panel at a time: a
//! pinned one, or in turn the panels that have no place of their own.

use mdprogram::settings::Shape;

/// Size of the console's picture in pixels.
const PICTURE: (i32, i32) = (320, 224);
/// Rows of game pixels that the Third column shows: 1080 rows of the screen at 3x.
const THIRD_ROWS: i32 = 360;
/// The stored value of a place that shows the panels in turn.
pub const CYCLE: &str = "cycle";
pub const PLACES: [&str; 2] = ["Top place", "Bottom place"];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Layout {
    Alone,
    /// A column a quarter of the width: a square place, and one under it.
    Quarter,
    /// A column a third of the width: two places of the same height.
    Third,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Spaces {
    pub game: Area,
    /// Screen pixels per game pixel; `None` for the player's own Zoom.
    pub zoom: Option<u32>,
    pub places: Vec<Area>,
}

impl Layout {
    pub fn name(self) -> &'static str {
        match self {
            Layout::Alone => "Game alone",
            Layout::Quarter => "Quarter column",
            Layout::Third => "Third column",
        }
    }

    /// The value stored in the settings.
    pub fn kept(self) -> &'static str {
        match self {
            Layout::Alone => "hidden",
            Layout::Quarter => "beside",
            Layout::Third => "third",
        }
    }

    pub fn of(kept: &str) -> Layout {
        match kept {
            "beside" => Layout::Quarter,
            "third" => Layout::Third,
            _ => Layout::Alone,
        }
    }

    /// The areas on a screen of this size in pixels; `left` puts the panels on the left.
    pub fn spaces(self, width: i32, height: i32, left: bool) -> Spaces {
        let share = match self {
            Layout::Alone => return Spaces { game: Area { x: 0, y: 0, width, height }, zoom: None, places: Vec::new() },
            Layout::Quarter => 4,
            Layout::Third => 3,
        };
        let column = width / share;
        let x = if left { 0 } else { width - column };
        let top = if self == Layout::Quarter { column.min(height) } else { height / 2 };
        Spaces {
            game: Area { x: if left { column } else { 0 }, y: 0, width: width - column, height },
            zoom: (self == Layout::Third).then_some((height / THIRD_ROWS).max(1) as u32),
            places: vec![Area { x, y: 0, width: column, height: top }, Area { x, y: top, width: column, height: height - top }],
        }
    }

    /// The layouts a screen offers: columns only on a monitor, and only where the game keeps the console's own width.
    pub fn offered(shape: Shape, width: i32, height: i32) -> Vec<Layout> {
        let mut out = vec![Layout::Alone];
        if shape == Shape::Monitor {
            out.extend([Layout::Quarter, Layout::Third].into_iter().filter(|l| {
                let spaces = l.spaces(width, height, false);
                spaces.game.width / spaces.zoom() as i32 >= PICTURE.0
            }));
        }
        out
    }
}

impl Spaces {
    pub fn zoom(&self) -> u32 {
        self.zoom.unwrap_or_else(|| auto_zoom((self.game.width, self.game.height), PICTURE, 1.0) as u32)
    }
}

/// The number of game rows that Auto zoom aims for in widescreen, and the range it accepts for an even fit.
const ROWS: f64 = 270.0;
const ROWS_TAKEN: std::ops::RangeInclusive<f64> = 240.0..=300.0;

/// The integer zoom that Auto picks in widescreen, for a game area of this size, a console picture of size `own` and
/// pixels `aspect` times as wide as high. It shows 240 to 300 rows and fills the width exactly. In order of preference:
/// game pixels that are a whole number of screen pixels wide with no partial row at the bottom, whole pixels only, no
/// partial row only; among equals the one nearest to 270 rows. Without such a zoom, the one nearest to 270 rows. Never so
/// large that the console's own picture does not fit.
pub fn auto_zoom((width, height): (i32, i32), own: (i32, i32), aspect: f64) -> i32 {
    let whole = |v: f64| (v - v.round()).abs() < 1e-6;
    let (wide, high) = (f64::from(width), f64::from(height));
    let most = (height / own.1).min((wide / (f64::from(own.0) * aspect) + 1e-6) as i32).max(1);
    let rank = |zoom: i32| {
        let (n, rows) = (f64::from(zoom), high / f64::from(zoom));
        if !ROWS_TAKEN.contains(&rows) || !whole(wide / (n * aspect)) {
            return None;
        }
        let kind = match (whole(n * aspect), height % zoom == 0) {
            (true, true) => 0.0,
            (true, false) => 1.0,
            (false, true) => 2.0,
            (false, false) => return None,
        };
        Some(kind * 1000.0 + (rows - ROWS).abs())
    };
    let best = (1..=most).filter_map(|zoom| Some((rank(zoom)?, zoom))).min_by(|a, b| a.0.total_cmp(&b.0));
    best.map_or_else(|| ((high / ROWS).round() as i32).clamp(1, most), |(_, zoom)| zoom)
}

/// What a place shows.
#[derive(Clone, Debug, PartialEq)]
pub enum Fill {
    Pinned(String),
    InTurn(Vec<String>),
}

impl Fill {
    /// The value stored in the settings.
    pub fn kept(&self) -> &str {
        match self {
            Fill::Pinned(panel) => panel,
            Fill::InTurn(_) => CYCLE,
        }
    }
}

/// Fills the two places with a game's panels by the player's choices, "" for none. By default the first place is pinned
/// to the panel of the one-press view, or else to the first panel, unless the game has only one. At most one place shows
/// panels in turn.
pub fn fill(panels: &[&str], quick: Option<&str>, chosen: [&str; 2]) -> [Option<Fill>; 2] {
    let first = quick.filter(|q| panels.contains(q)).or(panels.first().copied());
    let normal = [first.filter(|_| panels.len() > 1), Some(CYCLE)];
    let mut picks = [0, 1].map(|n| normal[n].map(|own| if chosen[n] == CYCLE || panels.contains(&chosen[n]) { chosen[n] } else { own }));
    if picks == [Some(CYCLE); 2] {
        picks[1] = panels.first().copied();
    }
    let rest: Vec<String> = panels.iter().filter(|p| !picks.contains(&Some(p))).map(|p| p.to_string()).collect();
    picks.map(|pick| match pick? {
        CYCLE if rest.is_empty() => Some(Fill::InTurn(panels.iter().map(|p| p.to_string()).collect())),
        CYCLE => Some(Fill::InTurn(rest.clone())),
        panel => Some(Fill::Pinned(panel.into())),
    })
}

/// Both places' kept choices after the player picked `value` for one. If both would show panels in turn, the other place
/// is pinned to the first panel it had.
pub fn pick(fills: &[Option<Fill>; 2], place: usize, value: &str) -> [String; 2] {
    std::array::from_fn(|n| match &fills[n] {
        _ if n == place => value.into(),
        None => String::new(),
        Some(Fill::InTurn(panels)) if value == CYCLE => panels.first().cloned().unwrap_or_default(),
        Some(fill) => fill.kept().into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_panel_has_a_place_and_only_one_place_cycles() {
        const ALL: [&str; 3] = ["map", "party", "items"];
        let words = |fills: &[Option<Fill>; 2]| {
            fills.each_ref().map(|fill| match fill {
                None => "-".to_string(),
                Some(Fill::Pinned(panel)) => panel.clone(),
                Some(Fill::InTurn(panels)) => format!("cycle {}", panels.join(" ")),
            })
        };
        for (panels, quick, chosen, expected) in [
            (&ALL[..0], None, ["", ""], ["-", "cycle "]),
            (&ALL[..1], None, ["", ""], ["-", "cycle map"]),
            (&ALL[..1], None, ["map", ""], ["-", "cycle map"]),
            (&ALL, None, ["", ""], ["map", "cycle party items"]),
            (&ALL, Some("items"), ["", ""], ["items", "cycle map party"]),
            (&ALL, Some("gone"), ["gone", "gone"], ["map", "cycle party items"]),
            (&ALL, None, ["cycle", "party"], ["cycle map items", "party"]),
            (&ALL, None, ["cycle", "cycle"], ["cycle party items", "map"]),
            (&ALL, None, ["map", "party"], ["map", "party"]),
        ] {
            assert_eq!(words(&fill(panels, quick, chosen)), expected, "{panels:?} {quick:?} {chosen:?}");
        }
        let now = fill(&ALL, None, ["", ""]);
        assert_eq!(pick(&now, 1, "items"), ["map", "items"]);
        assert_eq!(pick(&now, 0, CYCLE), [CYCLE, "party"]);
        assert_eq!(pick(&fill(&ALL[..1], None, ["", ""]), 1, "map"), ["", "map"]);
    }
}
