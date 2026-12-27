// SPDX-License-Identifier: GPL-3.0-only
//! How the game works a quarter out, from its code and tables: the places and planes in the cartridge, what a route's
//! flights cost, how many people want to fly it and what it takes. The sum is repeated step for step with the game's
//! own rounding, so that a change can be shown before it is made.

use shared::Bytes;
use std::collections::BTreeMap;

/// The 20 planes, 18 bytes each: name pointer, seats, range, price, first and last year built, fuel, upkeep.
const PLANES: i32 = 0x58eb2;
pub const PLANE_COUNT: usize = 20;
/// 22 pointers to the cities' names, and 22 to the short ones on a route's card.
const CITY_NAMES: i32 = 0x58ce8;
const CITY_SHORT_NAMES: i32 = 0x58c90;
pub const CITY_COUNT: usize = 22;
/// Distance (6.25 miles a unit) and usual fare between two cities, a word each, 22 a row.
const DISTANCES: i32 = 0x584d4;
const FARES: i32 = 0x5889c;
/// What opening a route costs, for each $10K of the two cities' slot fees.
const OPENING: i32 = 0x58eb0;
pub const CONCORDE: usize = 19;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct PlaneModel {
    pub name: String,
    pub seats: i32,
    /// In the game's units of 6.25 miles.
    pub range: i32,
    /// In $10K.
    pub price: i32,
    pub first: i32,
    pub last: i32,
    pub fuel: i32,
    pub upkeep: i32,
}
say::fields!(PlaneModel { name, seats, range, price, first, last, fuel, upkeep });

#[derive(Debug, Default)]
pub struct Tables {
    pub planes: Vec<PlaneModel>,
    pub cities: Vec<String>,
    pub short_names: Vec<String>,
    pub distance: Vec<Vec<i32>>,
    pub fare: Vec<Vec<i32>>,
    pub opening: i32,
}

/// The game's tables, or None where this cartridge does not hold them there.
pub fn tables(rom: &[u8]) -> Option<Tables> {
    if rom.len() < PLANES as usize + PLANE_COUNT * 18 {
        return None;
    }
    let text = |pointer: i32, most: usize| -> String {
        let from = rom.u32(pointer) as usize;
        rom.iter().skip(from).take(most).take_while(|&&b| b != 0).map(|&b| char::from(b)).collect()
    };
    let list = |at: i32| (0..CITY_COUNT as i32).map(|c| text(at + c * 4, 16)).collect::<Vec<_>>();
    let grid = |at: i32| -> Vec<Vec<i32>> {
        let n = CITY_COUNT as i32;
        (0..n).map(|a| (0..n).map(|b| rom.u16(at + a * 2 * n + b * 2)).collect()).collect()
    };
    let planes: Vec<PlaneModel> = (0..PLANE_COUNT as i32)
        .map(|i| {
            let a = PLANES + i * 18;
            let [seats, range, price, first, last, fuel, upkeep] = [4, 6, 8, 10, 12, 14, 16].map(|n| rom.u16(a + n));
            PlaneModel { name: text(a, 12), seats, range, price, first, last, fuel, upkeep }
        })
        .collect();
    let cities = list(CITY_NAMES);
    let plane = |p: &PlaneModel| {
        let mut name = p.name.chars();
        name.next().is_some_and(|c| c.is_ascii_uppercase())
            && (2..=12).contains(&p.name.len())
            && name.all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '-')
            && p.seats >= 100
            && p.first > 1900
            && p.last >= p.first
    };
    let city = |c: &String| {
        c.len() >= 3 && c.starts_with(|c: char| c.is_ascii_uppercase()) && c.chars().all(|c| c.is_ascii_alphabetic() || c == '.' || c == ' ')
    };
    (planes.iter().all(plane) && cities.iter().all(city)).then(|| Tables {
        planes,
        cities,
        short_names: list(CITY_SHORT_NAMES),
        distance: grid(DISTANCES),
        fare: grid(FARES),
        opening: rom.u16(OPENING),
    })
}

/// The game's a x b / c: words in, a word out, 0 for c = 0.
fn share(a: i32, b: i32, c: i32) -> i32 {
    let word = |v: i32| i64::from(v & 0xffff);
    if word(c) == 0 {
        return 0;
    }
    (word(a) * word(b) / word(c) & 0xffff) as i32
}

/// What a route's flights cost in a quarter, in $10K.
fn flight_cost(plane: &PlaneModel, distance: i32, flights: i32, fuel_price: i32) -> i32 {
    let fifth = plane.range / 5;
    let each = share(plane.fuel + fifth * plane.fuel / (fifth + distance).max(1), fuel_price, 100);
    share(distance, each * flights, 100)
}

/// The most flights a week that many planes can make on a route.
pub fn most_flights(model: usize, distance: i32, planes: i32) -> i32 {
    let distance = distance.max(1);
    let ten = if model == CONCORDE { 6000 / distance + 61 } else { 7470 / distance + 24 };
    (ten / 10 * planes).min(0x7f)
}

/// One route as the sum needs it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Flown {
    pub airline: usize,
    pub from: usize,
    pub to: usize,
    pub model: usize,
    pub flights: i32,
    pub fare: i32,
}

/// What the sum reads from work RAM.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct World {
    /// How much fares, service and adverts count; the trade in percent; the start of every route's appeal; the price of
    /// fuel in percent.
    pub fares: i32,
    pub service: i32,
    pub adverts: i32,
    pub trade: i32,
    pub appeal: i32,
    pub fuel: i32,
    /// Each airline's advert and service levels.
    pub levels: Vec<Level>,
    /// For each city: how many it draws, how many set out from it, and its event (0 for none).
    pub draw: Vec<i32>,
    pub set_out: Vec<i32>,
    pub event: Vec<i32>,
    /// The cities of each airline's hotels.
    pub hotels: Vec<Vec<i32>>,
    /// Each airline's advert campaign, the cities advertised and the pairs of cities.
    pub campaign: Vec<Option<i32>>,
    pub campaign_cities: i32,
    pub campaign_pairs: Vec<Vec<Vec<i32>>>,
}
say::fields!(World {
    fares, service, adverts, trade, appeal, fuel, levels, draw, set_out, event, hotels, campaign, campaign_cities,
    campaign_pairs,
});

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Level {
    pub adverts: i32,
    pub service: i32,
}
say::fields!(Level { adverts, service });

#[derive(Clone, Copy, Debug, Default)]
pub struct Outcome {
    /// People wanting each flight, there and back.
    pub wish: i32,
    /// Seats on a flight, there and back.
    pub seats: i32,
    pub sales: i32,
    pub cost: i32,
}

/// How a route draws travellers: 100 is plain, less for a dear fare.
fn appeal(t: &Tables, w: &World, r: &Flown) -> i32 {
    let usual = t.fare[r.from][r.to] * if r.model == CONCORDE { 2 } else { 1 };
    let level = &w.levels[r.airline];
    let a = w.appeal
        + (100 - share(r.fare, 100, usual)) * w.fares / 100
        + w.service * (level.service - 50) / 200
        + w.adverts * (level.adverts - 50) / 200;
    let a = a.max(1);
    if r.fare > usual {
        (a - share(a, share(r.fare - usual, 100, usual), 100)).max(1)
    } else {
        a
    }
}

fn pair(a: usize, b: usize) -> (usize, usize) {
    (a.min(b), a.max(b))
}

/// Each pair of cities' travellers a day, in the game's hundreds, for a set of routes.
fn travellers(w: &World, routes: &[Flown], appeals: &[i32]) -> BTreeMap<(usize, usize), i32> {
    let mut best = [[0; CITY_COUNT]; CITY_COUNT];
    let mut links: [Vec<usize>; CITY_COUNT] = Default::default();
    for (r, &a) in routes.iter().zip(appeals) {
        let most = best[r.from][r.to].max(a);
        (best[r.from][r.to], best[r.to][r.from]) = (most, most);
        links[r.from].push(r.to);
        links[r.to].push(r.from);
    }
    for l in &mut links {
        l.sort_unstable();
        l.dedup();
    }
    let pulls: Vec<i32> = (0..CITY_COUNT)
        .map(|c| links[c].iter().fold(0, |n, &k| (n + share(w.draw[k], best[c][k], 100)) & 0xffff))
        .collect();
    let around: Vec<i32> = links.iter().map(|l| l.iter().map(|&k| pulls[k]).sum()).collect();
    let mut pool = BTreeMap::new();
    let mut add = |a: usize, b: usize, n: i32| {
        let people = pool.entry(pair(a, b)).or_insert(0);
        *people = (*people + n) & 0xffff;
    };
    let mut stay = w.set_out.clone();
    let mut change = [0; CITY_COUNT];
    for (c, l) in links.iter().enumerate().filter(|(_, l)| !l.is_empty()) {
        // The game takes the first city's column here, whatever the pair.
        let rest: i32 = l.iter().map(|&k| pulls[k] - share(w.draw[c], best[c][0], 100)).sum();
        if rest <= 0 {
            continue;
        }
        stay[c] = share(rest, w.set_out[c], around[c] + rest);
        let on = w.set_out[c] - stay[c];
        for &k in l {
            let n = share(pulls[k], on, around[c]);
            change[k] += n;
            add(c, k, n);
        }
    }
    for (c, l) in links.iter().enumerate() {
        for &k in l {
            add(c, k, share(pulls[k], stay[c] + change[c], around[c]).max(1));
        }
    }
    for people in pool.values_mut().filter(|n| **n != 0) {
        *people = share(*people, w.trade + 100, 200);
    }
    pool
}

/// What a city's event does to its routes, by the event's number (the two cities' numbers joined bit by bit).
fn after_event(n: i32, event: i32) -> i32 {
    match event {
        1 | 7 => n + n / 2,
        2 => n + n / 10,
        3 => n - n / 5,
        10 => n - n / 10,
        11 | 12 => n / 10,
        _ => n,
    }
}

/// The quarter's result for the last of `routes`, flown beside the others, by the game's own sum.
pub fn quarter(t: &Tables, w: &World, routes: &[Flown]) -> Outcome {
    let appeals: Vec<i32> = routes.iter().map(|r| appeal(t, w, r)).collect();
    let pool = travellers(w, routes, &appeals);
    let (Some(r), Some(&mine)) = (routes.last(), appeals.last()) else { return Outcome::default() };
    let plane = &t.planes[r.model];
    let key = pair(r.from, r.to);
    let people = after_event(pool.get(&key).copied().unwrap_or(0), (w.event[r.from] | w.event[r.to]) & 0xff);
    let rivals = routes.iter().zip(&appeals).filter(|(o, _)| pair(o.from, o.to) == key).map(|(_, a)| a).sum();
    let hotels = w.hotels[r.airline].iter().filter(|&&c| c as usize == r.from || c as usize == r.to).count() as i32 * 15;
    let mut day = share(share(people, mine + hotels, rivals), mine, 100).max(1);
    if let Some(campaign) = w.campaign[r.airline] {
        if (w.campaign_cities >> r.from) & 1 != 0 || (w.campaign_cities >> r.to) & 1 != 0 {
            day *= 2;
        }
        for (a, pairs) in w.campaign_pairs.iter().enumerate() {
            if pairs.iter().any(|p| pair(p[0] as usize, p[1] as usize) == key) {
                day = if a == r.airline { day * 3 } else { (day + 1) >> 1 };
            }
        }
        if campaign == 3 {
            day *= 2;
        }
    }
    let wish = share(day, 100, 7);
    let seats = plane.seats * 2;
    let room = if r.flights > 7 { seats * r.flights / 7 } else { seats };
    let carried = wish.min(room).min(r.flights * seats).max(1);
    Outcome {
        wish,
        seats: room,
        sales: share(r.fare * 12, carried * r.flights.min(7), 10000).max(1),
        cost: flight_cost(plane, t.distance[r.from][r.to], r.flights, w.fuel),
    }
}
