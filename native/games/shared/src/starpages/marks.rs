// SPDX-License-Identifier: GPL-3.0-only
//! The markers on a map: the party, the part the console shows, chests and places entered.

use crate::pages::PictureShown;
use mdpages::map::{At, Point};
use mdpages::ui::{Colour, Pen};
use mdpages::{signs, Room};

const WHITE: Colour = [255, 255, 255, 255];
const PLACE: Colour = [0xf2, 0xd1, 0x6b, 255];
const LID: Colour = [0x14, 0x16, 0x1c, 255];

/// The party, in pixels of the map.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stands {
    pub x: i32,
    pub y: i32,
    /// In degrees: 0 to the right, 90 down.
    pub angle: i32,
}
say::fields!(Stands { x, y, angle });

/// The part of the map that the console shows.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Screen {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub pixel_aspect: f64,
}
say::fields!(Screen { x, y, width, height, pixel_aspect });

impl Screen {
    /// The part of the map in the picture, when the console's own begins at `x`, `y`.
    pub fn at(x: i32, y: i32, shown: PictureShown) -> Screen {
        Screen { x: x - shown.left, y: y - shown.top, width: shown.width, height: shown.height, pixel_aspect: shown.aspect }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Chest {
    pub x: i32,
    pub y: i32,
    pub opened: bool,
    /// One of Phantasy Star IV's white ones.
    pub white: bool,
}
say::fields!(Chest { x, y, opened, white });

/// A place on the map that was entered, and the map it leads to.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Place {
    pub x: i32,
    pub y: i32,
    pub to: i32,
}
say::fields!(Place { x, y, to });

/// All of it, in pixels of the map.
pub struct Marks<'a> {
    pub party: Option<Stands>,
    pub screen: Option<Screen>,
    pub chests: &'a [Chest],
    pub places: &'a [Place],
}

impl Marks<'_> {
    /// `dot`: how many of the map's pixels one of the land's is; more than 1 for the simple map. `middle` draws what lies
    /// under the party's arrow, and is told where that is and how far it reaches.
    pub fn draw(&self, pen: &mut Pen, at: &At, room: &Room, dot: f32, middle: impl FnOnce(&mut Pen, Option<(Point, f32)>)) {
        let unit = room.unit;
        let to = |x: i32, y: i32| at.to([x as f32 / dot, y as f32 / dot]);
        // The party glides from one step to the next, and what the console shows with it.
        let party = self.party.map(|party| {
            let still = to(party.x, party.y);
            let here = at.target.map_or(still, |t| at.to(t));
            (here, [here[0] - still[0], here[1] - still[1]], party.angle as f32)
        });
        if let Some(screen) = self.screen.filter(|_| dot == 1.0) {
            let shift = party.map_or([0.0; 2], |(_, by, _)| [by[0] / at.scale[0], by[1] / at.scale[1]]);
            let part = [screen.x as f32 + shift[0], screen.y as f32 + shift[1], screen.width as f32, screen.height as f32];
            at.frame(pen, part, (1.5 * room.ratio).round().max(2.0), WHITE);
        }
        let radius = (10.0 * at.scale[0] / dot).round().max((2.2 * unit).round());
        for place in self.places {
            let [x, y] = to(place.x, place.y);
            pen.circle(x, y, radius, (radius / 4.0).round().max(2.0), PLACE);
        }
        self.chests.iter().for_each(|c| chest(pen, at, c, to(c.x, c.y), unit));
        let long = (3.2 * unit).round().max((16.0 * at.scale[0] / dot).round());
        middle(pen, party.map(|(here, _, _)| (here, long * 0.7)));
        if let Some(([x, y], _, angle)) = party {
            let (sin, cos) = angle.to_radians().sin_cos();
            signs::arrow(pen, [x + cos * long * 0.45, y + sin * long * 0.45], angle, long);
        }
    }
}

fn chest(pen: &mut Pen, at: &At, c: &Chest, to: Point, unit: f32) {
    let side = (8.0 * at.scale[0]).round().max((2.4 * unit).round()).max(6.0);
    let [x, y] = to.map(|v| (v - side / 2.0).round());
    let (rim, out) = ((side / 14.0).round().max(1.0), (side / 7.0).round().max(2.0));
    let (edge, ground, lid): (Colour, Colour, Colour) = match (c.white, c.opened) {
        (true, false) => ([0x1a, 0x27, 0x40, 255], [0xf2, 0xf5, 0xfc, 255], [0x4b, 0x65, 0x87, 255]),
        (true, true) => ([0x1a, 0x27, 0x40, 255], [0xa7, 0xb1, 0xc2, 255], [0x4b, 0x65, 0x87, 255]),
        (false, false) => ([0xff, 0xf6, 0xdc, 255], [0xf0, 0xb0, 0x00, 255], LID),
        (false, true) => ([0xff, 0xf6, 0xdc, 255], [0x8d, 0x92, 0x9c, 255], LID),
    };
    pen.fill(x - out, y - out, side + out * 2.0, side + out * 2.0, LID);
    pen.fill(x - rim, y - rim, side + rim * 2.0, side + rim * 2.0, edge);
    pen.fill(x, y, side, side, ground);
    pen.fill(x, y + (side / 3.0).round(), side, (side / 7.0).round().max(1.0), lid);
}
