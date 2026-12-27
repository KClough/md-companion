// SPDX-License-Identifier: GPL-3.0-only
//! A place: on the galaxy's map, in a star system's fine units, or a cell of a planet's map.

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Point {
    pub x: i32,
    pub y: i32,
}
say::fields!(Point { x, y });

/// Whole map coordinates end here. Every star lies inside.
pub const GALAXY: Point = Point { x: 250, y: 220 };

pub fn at(x: i32, y: i32) -> Point {
    Point { x, y }
}

impl Point {
    pub fn far(self, other: Point) -> f64 {
        ((self.x - other.x) as f64).hypot((self.y - other.y) as f64)
    }

    pub fn is_on_galaxy(self) -> bool {
        (0..=GALAXY.x).contains(&self.x) && (0..=GALAXY.y).contains(&self.y)
    }

    /// "125,100": how the log names a star system.
    pub fn key(self) -> String {
        format!("{},{}", self.x, self.y)
    }
}
