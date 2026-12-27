// SPDX-License-Identifier: GPL-3.0-only
//! A drawn map that is dragged and pinched, for maps that are not made of tiles. The game says how its map lies in a
//! window for a zoom.

use mdpages::map::Point;
use mdpages::ui::Gesture;

/// The largest zoom, in pixels a cell.
const LARGEST: f32 = 64.0;

/// A magnified view: so many pixels a cell, with this place in the middle, or the player where there is none.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Zoom {
    pub cell: f32,
    pub centre: Option<Point>,
}

/// How a map lies in its window.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Plan {
    pub cell: f32,
    /// The place of the map in the middle.
    pub centre: Point,
    /// It is larger than the whole map would be.
    pub zoomed: bool,
}

/// What there is to show, and the window it is shown in.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Land {
    /// Left, top, right and bottom in cells, with the margin.
    pub sides: [f32; 4],
    /// Where the player is.
    pub here: Option<Point>,
    /// The window's size.
    pub room: Point,
    /// The most pixels a cell when the whole of it is shown.
    pub most: f32,
}

impl Land {
    pub fn plan(&self, zoom: Option<Zoom>) -> Plan {
        let ([left, top, right, bottom], [w, h]) = (self.sides, self.room);
        let middle = [(left + right) / 2.0, (top + bottom) / 2.0];
        let fit = (w / (right - left)).min(h / (bottom - top)).min(self.most);
        let Some(Zoom { cell, centre }) = zoom.filter(|z| z.cell > fit) else { return Plan { cell: fit, centre: middle, zoomed: false } };
        let want = centre.or(self.here).unwrap_or(middle);
        let centre = [0, 1].map(|i| {
            let (from, to, half) = (self.sides[i], self.sides[i + 2], self.room[i] / 2.0 / cell);
            if to - from <= 2.0 * half { middle[i] } else { want[i].clamp(from + half, to - half) }
        });
        Plan { cell, centre, zoomed: true }
    }

    /// The zoom to so many pixels a cell round the player; none where the whole of it shows about as large.
    pub fn near(&self, cell: f32) -> Option<Zoom> {
        (cell > self.plan(None).cell * 1.25).then_some(Zoom { cell, centre: None })
    }
}

/// The zoom after a gesture. `plan` says how the map lies for a zoom, None for the whole of it; `room` is the window's size.
pub fn moved(plan: impl Fn(Option<Zoom>) -> Plan, zoom: Option<Zoom>, room: Point, gesture: Gesture) -> Option<Zoom> {
    let now = plan(zoom);
    let cell = (now.cell * gesture.zoom).min(LARGEST);
    if cell <= plan(None).cell {
        return None;
    }
    // What lay under the fingers goes with them.
    let place = |i: usize| {
        let off = gesture.at[i] - room[i] / 2.0;
        now.centre[i] + off / now.cell - (off + gesture.by[i]) / cell
    };
    let want = Zoom { cell, centre: Some([place(0), place(1)]) };
    Some(Zoom { centre: Some(plan(Some(want)).centre), ..want })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_map_goes_with_the_fingers() {
        let plan = |zoom: Option<Zoom>| match zoom {
            Some(z) => Plan { cell: z.cell, centre: z.centre.unwrap_or([5.0, 5.0]), zoomed: true },
            None => Plan { cell: 10.0, centre: [10.0, 10.0], zoomed: false },
        };
        let near = moved(plan, None, [200.0, 200.0], Gesture { at: [150.0, 100.0], by: [0.0; 2], zoom: 2.0 });
        assert_eq!(near, Some(Zoom { cell: 20.0, centre: Some([12.5, 10.0]) }));
        let on = moved(plan, near, [200.0, 200.0], Gesture { at: [0.0; 2], by: [40.0, -20.0], zoom: 1.0 });
        assert_eq!(on, Some(Zoom { cell: 20.0, centre: Some([10.5, 11.0]) }));
        assert_eq!(moved(plan, on, [200.0, 200.0], Gesture { at: [0.0; 2], by: [0.0; 2], zoom: 0.4 }), None);
        assert_eq!(moved(plan, None, [200.0, 200.0], Gesture { at: [0.0; 2], by: [9.0; 2], zoom: 1.0 }), None);
    }
}
