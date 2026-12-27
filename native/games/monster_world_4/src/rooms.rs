// SPDX-License-Identifier: GPL-3.0-only
//! Names of areas and rooms by the numbers at $FFCBB2 and $FFCBB4. A room's key is area * 65536 + room.

use shared::facts::Table;

pub static AREAS: Table<i32, &str> = Table(&[
    (0, "Estafan"),
    (1, "Rapadagna City"),
    (4, "Royal Palace"),
    (5, "Altar Road"),
    (6, "Sky Castle Approach"),
    (7, "Stream Sanctuary Approach"),
    (8, "Handera Volcano Approach"),
    (10, "Ice Pyramid Approach"),
    (12, "Underground Fort"),
    (13, "Tower of Silence"),
    (14, "Stream Sanctuary"),
    (15, "Handera Volcano"),
    (16, "Sky Castle"),
    (17, "Ice Pyramid"),
]);
pub static ROOMS: Table<i32, Table<i32, &str>> = Table(&[
    (
        0,
        Table(&[
            (0, "Estafan Village"),
            (1, "Asha’s house"),
            (2, "Clifftop"),
            (3, "Estafan Road · West"),
            (4, "Estafan Road · Mid"),
            (5, "Estafan Road · East"),
            (6, "Estafan Road · Save point"),
            (7, "Estafan Road · Gate"),
            (8, "Grandmother’s room"),
        ]),
    ),
    (
        1,
        Table(&[
            (0, "Rapadagna · East Market"),
            (1, "Rapadagna · West Market"),
            (2, "Rapadagna · Upper Terrace"),
            (3, "Rapadagna · Gate Hall Front"),
            (4, "Rapadagna · Palace Steps"),
            (5, "Rapadagna · West Street"),
            (6, "Rapadagna · Elemental Gate Hall"),
            (7, "Rapadagna · Fruit Tree"),
            (8, "Rapadagna · Central Square"),
            (9, "Rapadagna · Central Square"),
            (10, "Rapadagna · Castle Promenade"),
            (11, "Rapadagna · East Street"),
            (12, "Rapadagna · Lower Market"),
            (13, "Rapadagna · Upper Walk"),
            (14, "Rapadagna · Town Outskirts"),
            (15, "Rapadagna · South Street"),
        ]),
    ),
    (
        4,
        Table(&[
            (0, "Royal Palace · Entrance"),
            (1, "Royal Palace · Queen’s Room"),
            (2, "Royal Palace · Stair Hall"),
            (3, "Royal Palace · Portrait Hall"),
            (4, "Royal Palace · West Treasure Room"),
            (5, "Royal Palace · East Treasure Room"),
            (6, "Royal Palace · West Wing"),
            (7, "Royal Palace · East Wing"),
            (8, "Royal Palace · Antechamber"),
            (9, "Royal Palace · Map Gallery"),
            (10, "Royal Palace · Queen’s Room"),
            (11, "Royal Palace · Antechamber"),
            (12, "Royal Palace · Entrance"),
            (13, "Royal Palace · Way Down"),
            (14, "Royal Palace · Queen’s Room"),
            (15, "Royal Palace · Queen’s Room"),
        ]),
    ),
    (
        5,
        Table(&[
            (0, "Altar Road · West"),
            (1, "Altar Road · Upper Path"),
            (2, "Altar of Courage"),
            (3, "Altar Road · Ridge"),
            (4, "Altar Road · Crossing"),
            (5, "Altar Road · Ruins"),
            (6, "Altar Road · Approach"),
            (7, "Altar Road · Shrine"),
            (8, "Altar Road · Outskirts"),
        ]),
    ),
    (
        6,
        Table(&[
            (0, "Sky Castle Approach · West"),
            (1, "Sky Castle Approach · Summit"),
            (2, "Sky Castle Approach · Wind Gate"),
            (3, "Sky Castle Approach · Clouds"),
        ]),
    ),
    (
        7,
        Table(&[
            (0, "Stream Sanctuary Approach · West"),
            (1, "Stream Sanctuary Approach · Bridge"),
            (2, "Stream Sanctuary Approach · Shallows"),
            (3, "Stream Sanctuary Approach · Falls"),
            (4, "Stream Sanctuary · Entrance"),
            (5, "Stream Sanctuary Approach · Cove"),
            (6, "Stream Sanctuary Approach · Moon Gate"),
            (7, "Stream Sanctuary Approach · Path"),
            (8, "Stream Sanctuary Approach · Shore"),
            (9, "Stream Sanctuary Approach · Crossing"),
        ]),
    ),
    (
        8,
        Table(&[
            (0, "Handera Volcano Approach · West"),
            (1, "Handera Volcano Approach · Foothills"),
            (2, "Handera Volcano Approach · Slope"),
            (3, "Handera Volcano Approach · Ledge"),
            (4, "Handera Volcano Approach · Earth Gate"),
            (5, "Handera Volcano Approach · Ridge"),
            (6, "Handera Volcano Approach · Trail"),
            (7, "Handera Volcano Approach · Save point"),
            (8, "Handera Volcano · Entrance"),
        ]),
    ),
    (
        10,
        Table(&[
            (0, "Ice Pyramid Approach · Dunes"),
            (1, "Ice Pyramid · Entrance"),
            (2, "Ice Pyramid Approach · Sun Gate"),
            (3, "Ice Pyramid Approach · Oasis"),
            (4, "Ice Pyramid Approach · Sands"),
            (5, "Ice Pyramid Approach · Ridge"),
            (6, "Ice Pyramid Approach · Crossing"),
            (7, "Ice Pyramid Approach · Basin"),
        ]),
    ),
    (
        12,
        Table(&[
            (0, "Underground Fort · Entrance"),
            (1, "Underground Fort · Last Room"),
            (2, "Underground Fort · Last Hall"),
        ]),
    ),
    (
        13,
        Table(&[
            (1, "Tower of Silence · Lower Hall, sage"),
            (2, "Tower of Silence · Middle Hall"),
            (3, "Tower of Silence · Upper Hall, sage"),
            (18, "Tower of Silence · Chamber"),
            (21, "Tower of Silence · Top"),
        ]),
    ),
    (
        14,
        Table(&[
            (0, "Stream Sanctuary · Entrance"),
            (17, "Stream Sanctuary · Save room"),
            (23, "Stream Sanctuary · Water Wizard"),
            (28, "Stream Sanctuary · Well"),
        ]),
    ),
    (
        15,
        Table(&[
            (0, "Handera Volcano · Entrance"),
            (2, "Handera Volcano · Save room"),
            (12, "Handera Volcano · Flame Wizard"),
            (26, "Handera Volcano · Deep Save room"),
        ]),
    ),
    (
        16,
        Table(&[
            (0, "Sky Castle · Cloud Wizard"),
            (1, "Sky Castle · Courtyard"),
            (14, "Sky Castle · Save room"),
            (20, "Sky Castle · Upper Save room"),
        ]),
    ),
    (
        17,
        Table(&[
            (0, "Ice Pyramid 1 · Entrance"),
            (4, "Ice Pyramid · Ice Wizard"),
            (28, "Ice Pyramid 2 · Save room"),
            (52, "Ice Pyramid 2 · Save room"),
            (69, "Ice Pyramid 3 · Save room"),
            (71, "Ice Pyramid 1 · Save room"),
        ]),
    ),
]);

/// Which of the pyramid's three doors a room lies behind: no way leads from one part to another.
fn pyramid_part(room: i32) -> i32 {
    match room {
        0..=26 | 53 | 70.. => 1,
        27..=52 | 65 => 2,
        _ => 3,
    }
}

pub fn room_name(key: i32) -> String {
    let (area, room) = (key >> 16, key & 0xffff);
    if let Some(name) = ROOMS.get(area).and_then(|rooms| rooms.get(room)) {
        return name.to_string();
    }
    match AREAS.get(area) {
        Some(name) if area == 17 => format!("{name} {} · Room {room}", pyramid_part(room)),
        Some(name) => format!("{name} · Room {room}"),
        None => format!("Area {area} · Room {room}"),
    }
}

/// A room's name, without its area when Asha is in that area.
pub fn name_from(here: i32, to: i32) -> String {
    let name = room_name(to);
    match name.split_once(" · ") {
        Some((area, room)) if room_name(here).strip_prefix(area).is_some_and(|rest| rest.starts_with(" · ")) => room.to_string(),
        _ => name,
    }
}
