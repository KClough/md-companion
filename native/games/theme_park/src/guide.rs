// SPDX-License-Identifier: GPL-3.0-only
//! What the pages tell a player before money is spent, and what the park is about to do: every ride, shop, stall and member
//! of staff the game offers, what the visitors inside want, and what comes next. All of it is worked out from work RAM by
//! the cartridge's own sums.

use crate::park::{has_park, object, s32, s8, LAST_OBJECT, RIDE, SCREEN, SHOP, SIDE, STAFF as WORKER, VISITOR};
use crate::tables::{land_facts, loan_rate, ride_facts, shop_facts, RideFacts, ShopFacts, MONTHS, RIDES, SHOPS, STAFF};
use shared::Bytes;

const PARK: i32 = 0x1d7a;
const COMPANY: i32 = 0xc672;
/// The record at $1D04 (always $0B72 in this cartridge): months, talks and the last month's takings.
const BOOK: i32 = 0xb72;
/// The game's clock.
const CLOCK: i32 = 0x1cfc;
pub const YEAR: i64 = 4800;
pub const MONTH: i64 = 400;

pub fn ride_name(kind: i32) -> &'static str {
    RIDES.get(kind as usize).copied().unwrap_or("Ride")
}

/// The date a count of the game's ticks falls on. The first park opens in January 1995.
pub fn date(tick: i64) -> String {
    format!("{} {}", MONTHS[(tick % YEAR / MONTH) as usize], 1995 + tick / YEAR)
}

pub struct Visitor {
    pub x: i32,
    pub y: i32,
    pub mood: i32,
    pub money: i32,
    pub food: i32,
    pub drink: i32,
    pub tired: i32,
    pub rides: i32,
    pub litter: i32,
    /// Ticks since this visitor last got somewhere, while in a queue; 0 out of one.
    pub queue: i64,
    pub has: i32,
}
say::fields!(Visitor { x, y, mood, money, food, drink, tired, rides, litter, queue, has });

/// The visitor whose object stands at `a`.
fn visitor_at(r: &[u8], a: i32) -> Visitor {
    let waits = i64::from(r.u32(CLOCK)) - i64::from(r.u32(a + 0x3c));
    Visitor {
        x: r.u8(a + 6),
        y: r.u8(a + 8),
        mood: r.s16(a + 0x2a),
        money: r.u16(a + 0x7a),
        food: s8(r, a + 0x75),
        drink: s8(r, a + 0x7e),
        tired: r.s16(a + 0x5e),
        rides: r.u8(a + 0x80),
        litter: r.u8(a + 0x82),
        queue: if r.u8(a + 12) == 12 { waits.max(0) } else { 0 },
        has: r.u16(a + 0x78),
    }
}

pub struct Want {
    pub id: &'static str,
    pub count: usize,
    /// Where the visitors who want it stand, as squares of the plot.
    pub at: Vec<i32>,
}
say::fields!(Want { id, count, at });

/// The conditions under which the game itself puts a thought over a visitor's head ($4D43C); the most frequent first.
fn wants(all: &[Visitor], rides: i32, unhappy: i32) -> Vec<Want> {
    let tests: [(&str, &dyn Fn(&Visitor) -> bool); 10] = [
        ("hungry", &|v| v.food < 1),
        ("thirsty", &|v| v.drink < 1),
        ("stuffed", &|v| v.food > 8 || v.drink > 8),
        ("toilet", &|v| v.food > 5 || v.drink > 5),
        ("bored", &|v| rides > 0 && v.rides >= rides || rides > 3 && v.rides >= (rides * 3) >> 2),
        ("queue", &|v| v.queue > 3000),
        ("tired", &|v| v.tired > 7000),
        ("poor", &|v| v.money < 400),
        ("litter", &|v| v.litter > 8),
        ("unhappy", &|v| v.mood < unhappy),
    ];
    let want = |(id, test): (&'static str, &dyn Fn(&Visitor) -> bool)| {
        let at: Vec<i32> = all.iter().filter(|v| test(v)).map(|v| v.y * SIDE + v.x).collect();
        (!at.is_empty()).then(|| Want { id, count: at.len(), at })
    };
    let mut found: Vec<Want> = tests.into_iter().filter_map(want).collect();
    found.sort_by_key(|w| std::cmp::Reverse(w.count));
    found
}

/// The sums behind a day's visitors, read once so a page can ask about any ticket price ($19FA0).
#[derive(Clone, Default, PartialEq)]
pub struct Gate {
    pub ticket: i64,
    /// What the rides and shops are worth to a visitor.
    pub pull: i64,
    pub rate: i64,
    pub seats: i64,
    pub bus: i64,
    pub rides: i32,
    pub land: [i32; 3],
    pub dropped: i64,
}
say::fields!(Gate { ticket, pull, rate, seats, bus, rides, land, dropped });

/// The number of the player's country.
const LAND: i32 = COMPANY + 5;

fn read_gate(rom: &[u8], r: &[u8]) -> Gate {
    let long = |at| i64::from(r.u32(at));
    Gate {
        ticket: r.u16(PARK + 0x22).into(),
        pull: long(PARK + 0x8e) + (long(PARK + 0x10e) >> 1),
        rate: r.u16(PARK + 6).into(),
        seats: (r.u8(PARK) + s8(r, PARK + 0x26)).into(),
        bus: r.u8(PARK).into(),
        rides: r.u8(PARK + 0x86),
        land: land_facts(rom, s8(r, LAND)),
        dropped: r.u16(BOOK + 0x6fa).into(),
    }
}

/// The highest ticket at which nobody on the way stays at home; `more`: with so much more fun.
pub fn fair_ticket(g: &Gate, more: i64) -> i64 {
    (((g.pull + more) * g.rate) as u32 >> 7).into()
}

/// Visitors one bus brings, as the game shows them; each stands for four who pay.
pub fn busload(g: &Gate, ticket: i64) -> i64 {
    let fair = fair_ticket(g, 0);
    if g.pull <= 3 || fair == 0 {
        return 0;
    }
    let mut n = g.seats - (ticket - fair) * g.seats / fair;
    let (need, full, plus, of) = match g.rides {
        ..8 => (g.land[0], 500, 200, 700),
        8..16 => (g.land[1], 3000, 1000, 4000),
        _ => (g.land[2], 5000, 2000, 7000),
    };
    if need < full {
        n = n * i64::from(need + plus) / of;
    }
    n = n.min(g.bus) - g.dropped;
    n = n / 4 + i64::from(n % 4 != 0);
    if n > 2 {
        n = (n >> 1) + (n & 1);
    }
    n.max(0)
}

/// The dearest ticket that still fills the bus as full as a cheap one, and the one that takes the most.
pub fn ticket_advice(g: &Gate) -> (i64, i64) {
    let fair = fair_ticket(g, 0);
    let best = busload(g, fair >> 1);
    let (mut full, mut most) = (0, 0);
    for t in (0..=(2 * fair).min(2500)).step_by(2) {
        let n = busload(g, t);
        if n >= best {
            full = t;
        }
        if n * t >= busload(g, most) * most {
            most = t;
        }
    }
    (full, most)
}

pub struct RideOffer {
    pub kind: i32,
    pub name: &'static str,
    pub cost: i64,
    pub fun: i32,
    pub holds: i32,
    /// Turns before it blows up with nobody to mend it.
    pub turns: i32,
    pub fair: i64,
    pub owned: i32,
}
say::fields!(RideOffer { kind, name, cost, fun, holds, turns, fair, owned });

/// Turns until the wear reaches twice the ride's own figure ($50CF4, $514F4).
fn turns_left(rom: &[u8], kind: i32, strength: i32, mut wear: i32, runs: i32, long: i32) -> i32 {
    let RideFacts { frames, track, .. } = ride_facts(rom, kind);
    let mut n = 0;
    while wear < 2 * strength && n < 999 {
        n += 1;
        wear += if track { (7 - frames) >> 1 } else { 7 - frames + (long >> 8) + (runs + n) / 6 };
    }
    n
}

/// A ride's facts, fourteen bytes each: cost, how many it holds, strength +6, fun +7, the length of a turn, whether it is known.
fn ride_row(kind: i32) -> i32 {
    0x58c + 14 * kind
}

fn ride_offer(rom: &[u8], r: &[u8], kind: i32, g: &Gate, owned: i32) -> RideOffer {
    let a = ride_row(kind);
    let fun = r.u8(a + 7);
    RideOffer {
        kind,
        name: ride_name(kind),
        cost: r.u32(a).into(),
        fun,
        holds: r.u16(a + 4),
        turns: turns_left(rom, kind, r.u8(a + 6), 0, 0, r.u16(a + 8)),
        fair: fair_ticket(g, (fun / (owned + 1)).into()),
        owned,
    }
}

#[derive(Clone)]
pub struct Extra {
    pub name: &'static str,
    pub amount: i32,
}
say::fields!(Extra { name, amount });

#[derive(Clone)]
pub struct ShopOffer {
    pub kind: i32,
    pub name: &'static str,
    pub cost: i64,
    pub stock: i32,
    pub price: i32,
    /// What a sale or a game earns on average, all the people of a visitor counted.
    pub earns: i32,
    pub food: i32,
    pub drink: i32,
    pub extra: Option<Extra>,
    /// A stall's chance in 100, and the chance at which it stops earning.
    pub chance: i32,
    pub even: i32,
    pub pull: Option<i32>,
    facts: ShopFacts,
}
say::fields!(ShopOffer { kind, name, cost, stock, price, earns, food, drink, extra, chance, even, pull });

/// What `people` bring in at this price. The game rolls 0 to 127 against a stall's chance.
fn earning(stall: bool, price: i32, stock: i32, chance: i32, people: i32) -> f64 {
    let lost = if stall { f64::from(chance * 128 / 100) / 128.0 * f64::from(stock) } else { f64::from(stock) };
    f64::from(people) * (f64::from(price) - lost)
}

impl ShopOffer {
    /// To the nearest.
    pub fn earns_at(&self, price: i32, people: i32) -> i32 {
        (earning(self.pull.is_some(), price, self.stock, self.chance, people) + 0.5).floor() as i32
    }

    /// Would this visitor buy, or play, at this price? The game's own sum for someone passing the door ($1A428). `bear`: see
    /// `Guide::bear`.
    pub fn sells_to(&self, v: &Visitor, price: i32, bear: i32) -> bool {
        let f = &self.facts;
        if v.money <= price || v.has & f.bit != 0 {
            return false;
        }
        if f.r#type == 8 {
            return v.money / 12 + v.mood / 8 - 2 * price + (self.chance - 10) * 32 + (self.stock >> 3) + 2 * f.pull.unwrap_or(0) > 0;
        }
        let Some(share) = (price * 100).checked_div(self.stock) else { return false };
        let over = 2 * (share - bear - 100);
        if f.r#type == 4 {
            return (v.money >> 3) + v.mood / 16 - over - (f.usual >> 1) + 50 > 0;
        }
        if !(v.food < 9 && f.r#type & 1 != 0) && !(v.drink < 9 && f.r#type & 2 != 0) {
            return false;
        }
        let fill = 32 * (f.food + f.drink - v.food - v.drink);
        v.mood / 16 + fill + (v.money >> 3) - price - over > 0
    }

    /// What a price does to the mood of whoever pays it: nothing at a quarter over cost ($1A98A, $1AD74).
    pub fn mood_at(&self, price: i32) -> i32 {
        let share = (price * 100).checked_div(self.stock).filter(|_| self.pull.is_none());
        share.map_or(0, |share| -((share - 125) / if self.facts.r#type == 4 { 16 } else { 4 }))
    }
}

/// A shop's facts, twelve bytes each: cost, what the goods cost, price, chance, the extra's amount, whether it is known.
fn shop_row(kind: i32) -> i32 {
    0xa90 + 12 * kind
}

fn shop_offer(rom: &[u8], r: &[u8], kind: i32, people: i32) -> ShopOffer {
    let a = shop_row(kind);
    let (name, extra) = SHOPS[kind as usize];
    let facts = shop_facts(rom, kind);
    let (stock, price, chance) = (r.u16(a + 4), r.u16(a + 6), r.u8(a + 8));
    let mut offer = ShopOffer {
        kind,
        name,
        cost: r.u32(a).into(),
        stock,
        price,
        earns: 0,
        food: facts.food,
        drink: facts.drink,
        extra: extra.map(|name| Extra { name, amount: r.u8(a + 9) }),
        chance,
        even: (0..100).find(|&even| earning(true, price, stock, even, 1) <= 0.0).unwrap_or(100),
        pull: facts.pull,
        facts,
    };
    offer.earns = offer.earns_at(price, people);
    offer
}

pub struct StaffOffer {
    pub kind: i32,
    pub name: &'static str,
    pub hire: i32,
    pub wage: i32,
    pub have: i32,
}
say::fields!(StaffOffer { kind, name, hire, wage, have });

pub struct RideNow {
    pub x: i32,
    pub y: i32,
    pub kind: i32,
    pub wear: i32,
    /// The wear at which it blows up.
    pub end: i32,
    pub left: i32,
    /// A mechanic is on the way or at work.
    pub mending: bool,
}
say::fields!(RideNow { x, y, kind, wear, end, left, mending });

pub struct ShopNow {
    pub x: i32,
    pub y: i32,
    pub kind: i32,
}
say::fields!(ShopNow { x, y, kind });

/// A round of talks: the offer and what is asked, in tenths of a percent.
pub struct Talk {
    /// "staff" or "suppliers".
    pub who: &'static str,
    pub offer: i32,
    pub asked: i32,
}
say::fields!(Talk { who, offer, asked });

pub struct NextThing {
    pub name: &'static str,
    /// "ride" or "shop".
    pub what: &'static str,
    /// What still has to be spent on research.
    pub need: i64,
}
say::fields!(NextThing { name, what, need });

#[derive(Clone, PartialEq)]
pub struct Menu {
    /// "rides", "shops" or "staff".
    pub list: &'static str,
    pub kinds: Vec<i32>,
    pub on: i32,
    /// A shop's own page, where its price is set.
    pub set: bool,
}
say::fields!(Menu { list, kinds, on, set });

/// What the buying menu, the quick choices or a shop's own page has under the hand.
fn menu_now(r: &[u8]) -> Option<Menu> {
    let screen = r.u16(SCREEN);
    let list = match screen {
        0x36 => Some("rides"),
        0x3a => Some("shops"),
        0x3c => Some("staff"),
        _ => None,
    };
    let menu = |list, kinds: Vec<i32>, at: i32| kinds.get(at as usize).copied().map(|on| Menu { list, kinds, on, set: false });
    // $C048: fourteen bytes an entry, the kind at +10; $1A36 is the entry in the middle.
    if let Some(list) = list {
        return menu(list, (0..r.u8(0x220e).min(35)).map(|i| r.u8(0x7dc + 14 * i + 10)).collect(), r.u8(0x1a36));
    }
    if screen == 0x16 || screen == 0x23 {
        let a = object(r.u16(0x1ccc));
        let on = r.u16(a + 0x76);
        let shop = r.u16(0x1ccc) <= LAST_OBJECT && r.u8(a + 4) == SHOP && (on as usize) < SHOPS.len();
        return shop.then(|| Menu { list: "shops", kinds: Vec::new(), on, set: true });
    }
    // $418DE: the quick choices keep the same facts at $1AE, and the hand's column and row at $2BB6, $2BBC.
    if screen != 0 || r.u8(0xcda4) != 1 || r.u8(0xcdb6) != 3 || r.u16(0x211c) != 0 {
        return None;
    }
    let quick = match r.u8(0x1ac) {
        1 => "rides",
        2 => "shops",
        4 => "staff",
        _ => return None,
    };
    let kinds = (0..35).take_while(|i| r.u16(0x1ae + 14 * i) != 0).map(|i| r.u8(0x1b8 + 14 * i)).collect();
    menu(quick, kinds, r.u8(0x2bbc) * 4 + r.u8(0x2bb6))
}

pub struct Mood {
    pub happy: i32,
    pub unhappy: i32,
    pub all: Vec<i32>,
}
say::fields!(Mood { happy, unhappy, all });

pub struct Money {
    pub income: i64,
    pub wages: i64,
    pub interest: i64,
    pub research: i64,
    pub net: i64,
    /// The income is that of a whole month.
    pub whole: bool,
    /// When it runs out.
    pub dry: Option<String>,
}
say::fields!(Money { income, wages, interest, research, net, whole, dry });

/// The first tick at which the game may call each kind of talks ($58D6C, $58E20).
pub struct Talks {
    pub staff: i64,
    pub goods: i64,
}
say::fields!(Talks { staff, goods });

pub struct Guide {
    pub now: i64,
    /// How many people each visitor stands for.
    pub people: i32,
    pub menu: Option<Menu>,
    pub gate: Gate,
    pub cash: i64,
    pub mood: Mood,
    /// How far over its cost, in hundredths, visitors bear a price.
    pub bear: i32,
    pub visitors: Vec<Visitor>,
    pub wants: Vec<Want>,
    pub rides: Vec<RideNow>,
    pub shops: Vec<ShopNow>,
    pub ride_offers: Vec<RideOffer>,
    pub shop_offers: Vec<ShopOffer>,
    pub staff: Vec<StaffOffer>,
    pub research: i64,
    pub next: Vec<NextThing>,
    pub money: Money,
    pub talk: Option<Talk>,
    pub strike: bool,
    pub no_goods: bool,
    pub talks: Talks,
}
say::fields!(Guide {
    now, people, menu, gate, cash, mood, bear, visitors, wants, rides, shops, ride_offers, shop_offers, staff, research, next, money,
    talk, strike, no_goods, talks
});

/// The screens of a park already running. Setup keeps the last park's record in memory, so its screens stay out.
const SCREENS: [i32; 15] = [0, 0x14, 0x16, 0x1c, 0x23, 0x32, 0x36, 0x38, 0x3a, 0x3c, 0x3e, 0x42, 0x4a, 0x4c, 0x56];

pub fn read_guide(rom: &[u8], r: &[u8]) -> Option<Guide> {
    let screen = r.u16(SCREEN);
    if !SCREENS.contains(&screen) || !has_park(r) {
        return None;
    }
    let long = |at| i64::from(r.u32(at));
    let now = long(CLOCK);
    let people = r.u16(0x30) * 4 / r.u16(0x1994).max(1);
    let gate = read_gate(rom, r);
    let mut owned = [0; RIDES.len()];
    let (mut rides, mut shops, mut visitors, mut have) = (Vec::new(), Vec::new(), Vec::new(), [0; 4]);
    for a in (1..=LAST_OBJECT).map(object) {
        let (x, y, kind) = (r.u8(a + 6), r.u8(a + 8), r.u16(a + 0x76));
        match r.u8(a + 4) {
            VISITOR if r.u8(a + 0x7c) != 255 => visitors.push(visitor_at(r, a)),
            WORKER => have[r.u8(a + 0x51) as usize & 3] += 1,
            SHOP => shops.push(ShopNow { x, y, kind }),
            RIDE if (kind as usize) < RIDES.len() => {
                owned[kind as usize] += 1;
                let (strength, wear, door) = (r.u8(ride_row(kind) + 6), r.u16(a + 0x1e), r.u16(a + 0x48));
                rides.push(RideNow {
                    x,
                    y,
                    kind,
                    wear,
                    end: 2 * strength,
                    left: turns_left(rom, kind, strength, wear, r.u16(a + 0x84), r.u16(a + 0x24)),
                    mending: (1..=LAST_OBJECT).contains(&door) && r.u16(object(door) + 0x4a) > 0,
                });
            }
            _ => {}
        }
    }
    let land = 1u32.wrapping_shl(s8(r, LAND) as u32);
    let offered = |k: usize| ride_facts(rom, k as i32).lands & land != 0;
    let ride_open = |k: usize| r.u8(ride_row(k as i32) + 10) & 1 != 0 && offered(k);
    let shop_open = |k: usize| r.u8(shop_row(k as i32) + 10) & 1 != 0;
    let spent = long(0x19a6);
    let need = |level: i32| (85 * (8 * i64::from(level) + 1) - spent).max(0);
    let rides_next = (0..).zip(RIDES).filter(|&(k, _)| !ride_open(k) && offered(k));
    let rides_next = rides_next.map(|(k, name)| (name, "ride", ride_facts(rom, k as i32).research));
    let shops_next = (0..).zip(SHOPS).filter(|&(k, _)| !shop_open(k));
    let shops_next = shops_next.map(|(k, (name, _))| (name, "shop", shop_facts(rom, k as i32).research));
    let next = rides_next.chain(shops_next).filter(|&(.., research)| research != 0);
    let mut next: Vec<NextThing> = next.map(|(name, what, research)| NextThing { name, what, need: need(research) }).collect();
    next.sort_by_key(|n| n.need);
    let staff: Vec<StaffOffer> = (0..)
        .zip(STAFF)
        .map(|(kind, name)| {
            let wage = r.u16(0x2482 + 22 * kind);
            StaffOffer { kind, name, hire: wage, wage, have: have[kind as usize] }
        })
        .collect();
    let wages: i64 = staff.iter().map(|s| i64::from(s.have * s.wage)).sum();
    let interest = i64::from(s32(r, COMPANY + 0x12)) * i64::from(loan_rate(rom, s8(r, LAND))) / 10000 / 12;
    let research = long(0x1c5e);
    let whole = now >= MONTH;
    let takings = if whole { [0x336, 0x3ca] } else { [0x306, 0x39a] };
    let income = i64::from(people) * takings.into_iter().map(|at| long(BOOK + at)).sum::<i64>();
    let cash = i64::from(s32(r, COMPANY + 10));
    let net = income - wages - interest - research;
    let dry = || date(now + (cash.max(0) as f64 / -net as f64 * MONTH as f64).floor() as i64);
    let (last_wage, last_goods) = (long(PARK + 0xcc), long(PARK + 0xe8));
    let who = match screen {
        0x32 => Some("staff"),
        0x4c => Some("suppliers"),
        _ => None,
    };
    let unhappy = r.s16(PARK + 4);
    let mut ride_offers: Vec<RideOffer> =
        (0..RIDES.len()).filter(|&k| ride_open(k)).map(|k| ride_offer(rom, r, k as i32, &gate, owned[k])).collect();
    ride_offers.sort_by_key(|o| o.cost);
    let mut shop_offers: Vec<ShopOffer> = (0..SHOPS.len()).filter(|&k| shop_open(k)).map(|k| shop_offer(rom, r, k as i32, people)).collect();
    shop_offers.sort_by_key(|o| o.cost);
    Some(Guide {
        now,
        people,
        menu: menu_now(r),
        cash: cash - i64::from(s32(r, COMPANY + 14)),
        mood: Mood { happy: r.s16(PARK + 2), unhappy, all: visitors.iter().map(|v| v.mood).collect() },
        bear: r.u16(PARK + 8),
        wants: wants(&visitors, gate.rides, unhappy),
        visitors,
        rides,
        shops,
        ride_offers,
        shop_offers,
        staff,
        research,
        next,
        money: Money { income, wages, interest, research, net, whole, dry: (net < 0).then(dry) },
        talk: who.map(|who| Talk { who, offer: s32(r, 0x476), asked: s32(r, 0x1a38) }),
        strike: r.u8(BOOK + 0x6bc) > 0,
        no_goods: r.u8(BOOK + 0x6bd) > 0,
        talks: Talks {
            staff: (3 * YEAR).max(last_wage + 2 * YEAR).max(last_goods + YEAR),
            goods: (3 * YEAR).max(last_goods + 2 * YEAR).max(last_wage + YEAR),
        },
        gate,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_dear_ticket_leaves_seats_empty() {
        let g = Gate { ticket: 100, pull: 400, rate: 64, seats: 80, bus: 80, rides: 4, land: [550, 1500, 3000], dropped: 0 };
        let fair = fair_ticket(&g, 0);
        assert_eq!((fair, busload(&g, fair), busload(&g, 2 * fair)), (200, 10, 0));
        let (full, most) = ticket_advice(&g);
        assert!((fair..2 * fair).contains(&full) && busload(&g, most) * most >= busload(&g, full) * full);
    }
}
