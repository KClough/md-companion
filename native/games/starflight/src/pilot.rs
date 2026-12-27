// SPDX-License-Identifier: GPL-3.0-only
//! Works the game's own controls for the player, one job at a time: an order at the Bridge, a flight, or a walk to one of the
//! starport's doors. It presses only what a player could press, stops at the first surprise with one line that says why, and
//! never tries again by itself. Any press of the player's stops it.
//!
//! What the game does with the ship (revision 01):
//! - Thrust adds at most 4 to the velocity a frame, and a push past an axis's limit is thrown away. In hyperspace every frame
//!   of it costs fuel; inside a system it costs none, and the ship coasts a long way.
//! - Inside a system each body pulls the ship ($00E5F6): nothing from a distance of 8 on, more than thrust can beat within
//!   about 5. Breaking orbit turns the pull off for 80 frames ($FFB780), so the way out of any pull is into orbit and out.
//! - The ship goes into orbit ($00E788) when the game looks twice near a planet and finds the heading in the other half than
//!   the one it noted ($FFADDC, armed by $FFADDA). In orbit the game turns the ship by itself.
//! - In hyperspace the game pauses the flight for a few seconds now and then ($00C27A), and goes on with no press.
//! - In the starport's corridor the crew walks one pixel a frame, and Up enters the door in front.

use crate::addresses::Addresses;
use crate::course::{self, CLEAR, WELL};
use crate::orders::{self, busy, At, Door, Order, Sphere, A, C, CREW_ROWS, DOORS, FUEL_FLOOR, LEFT, ORDERS, RIGHT, STATION_NAMES, STATION_ROWS, UP};
use crate::point::{at as point, Point};
use shared::Bytes;

/// Frames after which a press is given up: the game draws a list within 20.
const PRESS_TIMEOUT: i32 = 90;
/// Frames C is held to close a window, and those that flight runs before the next press.
const CLOSE_PRESS: i32 = 8;
const CLOSE_SETTLE: i32 = 12;
const RELEASE_TIMEOUT: i32 = 60;
/// Thrust that moves nothing for this long ends the flight. The game may hold the ship for up to 172 frames.
const STALL: i32 = 360;
const IN_SYSTEM: i32 = 7200;
const SETTLE: i32 = 600;
/// Frames of thrust out of a pull before going into orbit is tried instead, those to get into orbit, and tries of all that.
const ESCAPE: i32 = 240;
const CAPTURE: i32 = 1500;
const TRIES: i32 = 3;
const PULSE: i32 = 8;
/// Frames of a walk, and of one that gets nowhere. The corridor is 575 places long.
const WALK: i32 = 1500;
const WALK_STALL: i32 = 60;
/// Frames the crew stands at the door before Up, and the most until the room shows.
const DOOR_SETTLE: i32 = 10;
const ROOM: i32 = 240;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Progress {
    #[default]
    Idle,
    Working,
    Done,
    Stopped,
}

/// What a page may ask for.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Wanted {
    Order(&'static str),
    /// To a place of the galaxy; `star` when it is one.
    Fly { to: Point, star: bool },
    Door { id: &'static str, fast: bool },
    /// To the planet with this record.
    Planet(i32),
    Leave,
    Stop,
}

/// What can be asked for now, and how the job goes. Each `&str` says why not, "" when it can.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct View {
    /// The cartridge is one the pilot knows; else nothing is offered.
    pub known: bool,
    /// One for each of `ORDERS`.
    pub orders: Vec<&'static str>,
    pub fly: &'static str,
    pub state: Progress,
    /// What it is doing, that it is done, or why it stopped.
    pub text: String,
    pub target: Option<Point>,
    pub doors: &'static str,
    pub in_corridor: bool,
    /// The door a walk is going to.
    pub going: Option<&'static str>,
    /// The planets of this system: number and record.
    pub planets: Vec<(i32, i32)>,
    pub local: &'static str,
}

/// The player's own presses: the console's buttons, and any key or button at all.
#[derive(Clone, Copy, Debug, Default)]
pub struct Held {
    pub buttons: u32,
    pub any: bool,
}

/// What the game shows once it took a press.
#[derive(Clone, Copy, PartialEq)]
enum Expect {
    CrewList,
    CrewRow(i32),
    Orders,
    OrderRow(i32),
    /// No list any more: the order is given.
    Given,
}

struct Command {
    order: &'static Order,
    holding: u32,
    expect: Expect,
    from: At,
    frames: i32,
    releasing: u32,
    /// Frames since C was given to close a window first; 0 for none.
    closing: i32,
}

#[derive(Clone, Copy, PartialEq)]
enum Stage {
    Walk,
    /// Up is held until the corridor is left.
    Enter,
    Inside,
}

struct Walk {
    door: &'static Door,
    stage: Stage,
    fast: bool,
    frames: i32,
    still: i32,
    last: i32,
    settled: i32,
    entering: i32,
}

#[derive(Clone, Copy, PartialEq)]
enum Goal {
    Galaxy,
    /// With its number and record.
    Planet(i32, i32),
    /// Out into hyperspace.
    Edge,
}

#[derive(Clone, Copy, PartialEq)]
enum Phase {
    /// Waits for the heading, then breaks orbit.
    Orbit,
    /// Thrusts out of a pull.
    Escape,
    /// Brings the ship into orbit.
    Capture,
    /// Flies round the bodies.
    Cruise,
    Settle,
    Hyper,
}

struct Flight {
    /// In plain flight on the last frame, with nothing for the player to see.
    cruising: bool,
    to: Point,
    star: bool,
    goal: Goal,
    phase: Phase,
    frames: i32,
    total: i32,
    aim: i32,
    /// The heading out of a pull, and the body it is of; -1 when not chosen.
    band: i32,
    leave: i32,
    tries: i32,
    fuel: i32,
    still: i32,
    stalled: i32,
    pulse: i32,
    fine: [i32; 4],
    busy: i32,
}

impl Flight {
    /// The planet flown to, -1 for none.
    fn dest(&self) -> i32 {
        if let Goal::Planet(_, index) = self.goal { index } else { -1 }
    }

    fn enter(&mut self, phase: Phase) {
        (self.phase, self.frames) = (phase, 0);
    }
}

enum Job {
    Command(Command),
    Walk(Walk),
    Fly(Flight),
}

/// The end of a job, or the buttons to hold for this frame.
enum Next {
    Hold(u32),
    Done(String),
    Halt(String),
}
use Next::{Done, Halt, Hold};

fn halt(why: &str) -> Next {
    Halt(why.into())
}

/// The windows of Scan and Analyse only show what was found, and C closes them.
fn is_readout(order: &Order) -> bool {
    matches!(order.id, "scan" | "analyse")
}

#[derive(Default)]
pub struct Pilot {
    known: bool,
    pub state: Progress,
    pub text: String,
    job: Option<Job>,
    asked: Option<Wanted>,
    wait_release: bool,
    /// The last order was one of `is_readout`, and its window may be open.
    readout: bool,
}

impl Pilot {
    pub fn new(rom: &[u8], a: &Addresses) -> Pilot {
        Pilot { known: orders::is_known(rom, a), ..Pilot::default() }
    }

    /// Taken up at the next frame.
    pub fn ask(&mut self, wanted: Wanted) {
        if !self.known {
            return;
        }
        if wanted == Wanted::Stop {
            self.asked = None;
            if self.job.is_some() {
                self.end(Progress::Stopped, "Stopped.".into());
            }
            return;
        }
        self.asked = Some(wanted);
    }

    /// A saved state was loaded or the game rewound.
    pub fn reset(&mut self) {
        *self = Pilot { known: self.known, readout: self.readout, ..Pilot::default() };
    }

    /// Whether the player should run the game fast now: on a walk asked to be fast, and in plain flight across the galaxy.
    pub fn hurries(&self) -> bool {
        match &self.job {
            Some(Job::Walk(walk)) => walk.fast,
            Some(Job::Fly(flight)) => flight.cruising,
            _ => false,
        }
    }

    /// The buttons to hold for the frame to come.
    pub fn pad(&mut self, ram: &[u8], a: &Addresses, held: Held) -> u32 {
        if !self.known {
            return 0;
        }
        if let Some(wanted) = self.asked.take() {
            self.begin(ram, a, wanted);
        }
        let Some(mut job) = self.job.take() else { return 0 };
        let pressed = held.any || held.buttons != 0;
        let next = if self.wait_release && pressed {
            Hold(0)
        } else if pressed {
            halt("you pressed a button or a key")
        } else {
            self.wait_release = false;
            match &mut job {
                Job::Command(job) => self.command(ram, a, job),
                Job::Walk(job) => walk(ram, a, job),
                Job::Fly(job) => self.fly(ram, a, job),
            }
        };
        match next {
            Hold(buttons) => {
                self.job = Some(job);
                return buttons;
            }
            Done(text) => {
                self.end(Progress::Done, text);
                self.readout = matches!(&job, Job::Command(c) if is_readout(c.order)) || self.readout;
            }
            Halt(why) => self.end(Progress::Stopped, format!("Stopped: {why}.")),
        }
        0
    }

    pub fn view(&self, ram: &[u8], a: &Addresses) -> View {
        let mut out = View { known: self.known, state: self.state, text: self.text.clone(), ..View::default() };
        if !self.known {
            return out;
        }
        let off = |why: &'static str| if self.job.is_some() { "busy" } else { why };
        let closes = self.readout && orders::at_work(ram, a) == Some(0);
        out.orders = ORDERS.iter().map(|order| off(orders::order_refused(ram, order, a, closes))).collect();
        out.fly = orders::flight_refused(ram, a);
        out.doors = off(orders::door_refused(ram, a));
        out.in_corridor = orders::in_corridor(ram, a).is_some();
        out.planets = orders::planets(ram, a).iter().map(|(n, s)| (*n, s.index)).collect();
        out.local = off(orders::local_refused(ram, a));
        match &self.job {
            Some(Job::Walk(walk)) => out.going = Some(walk.door.id),
            Some(Job::Fly(flight)) if flight.goal == Goal::Galaxy => out.target = Some(flight.to),
            _ => {}
        }
        out
    }

    fn end(&mut self, state: Progress, text: String) {
        (self.job, self.state, self.text) = (None, state, text);
    }

    fn begin(&mut self, ram: &[u8], a: &Addresses, wanted: Wanted) {
        self.job = None;
        let refused = |name: &str, why: &str| Err(format!("{name}: {why}."));
        let found: Result<(Job, String), String> = match wanted {
            Wanted::Stop => return,
            Wanted::Order(id) => {
                let Some(order) = ORDERS.iter().find(|o| o.id == id) else { return };
                let closes = self.closes(ram, a);
                match orders::order_refused(ram, order, a, closes) {
                    "" => {
                        let job = Command { order, holding: 0, expect: Expect::Given, from: At::Flight, frames: 0, releasing: 0, closing: closes as i32 };
                        Ok((Job::Command(job), format!("{}: {}…", STATION_NAMES[order.station], order.label)))
                    }
                    why => refused(order.label, why),
                }
            }
            Wanted::Fly { to, star } => {
                let is_there = ram.u8(a.ram.location_class + 1) == 2 && point(ram.u16(a.ram.system_x), ram.u16(a.ram.system_y)) == to;
                match orders::flight_refused(ram, a) {
                    "" if is_there => refused("Fly here", "the ship is in that system"),
                    "" => Ok((flight(ram, a, to, star, Goal::Galaxy), format!("Flying to {}, {}. Any button stops it.", to.x, to.y))),
                    why => refused("Fly here", why),
                }
            }
            Wanted::Door { id, fast } => {
                let Some(door) = DOORS.iter().find(|d| d.id == id) else { return };
                match orders::in_corridor(ram, a) {
                    Some(last) => {
                        let job = Walk { door, stage: Stage::Walk, fast, frames: 0, still: 0, last, settled: 0, entering: 0 };
                        Ok((Job::Walk(job), format!("Going to {}. Any button stops it.", door.label)))
                    }
                    None => refused(door.label, orders::door_refused(ram, a)),
                }
            }
            Wanted::Planet(index) => {
                let planet = orders::planets(ram, a).into_iter().find(|p| p.1.index == index);
                let name = planet.map_or("Leave the system".into(), |p| format!("Planet {}", p.0));
                match (orders::local_refused(ram, a), planet) {
                    ("", Some((number, s))) => {
                        let far = [ram.u16(a.ram.coord_x) - s.x, ram.u16(a.ram.coord_y) - s.y];
                        if ram.u8(a.ram.in_orbit) == 1 && far.iter().all(|d| d.abs() <= 1) {
                            refused(&name, "the ship is in orbit round it")
                        } else {
                            let job = flight(ram, a, point(s.x, s.y), false, Goal::Planet(number, index));
                            Ok((job, format!("Flying to planet {number}. Any button stops it.")))
                        }
                    }
                    ("", None) => refused(&name, "no such planet here"),
                    (why, _) => refused(&name, why),
                }
            }
            Wanted::Leave => match orders::local_refused(ram, a) {
                "" => {
                    let star = orders::spheres(ram, a)[0];
                    Ok((flight(ram, a, point(star.x, star.y), false, Goal::Edge), "Flying out of the system. Any button stops it.".into()))
                }
                why => refused("Leave the system", why),
            },
        };
        match found {
            Ok((job, text)) => (self.job, self.text, self.state, self.wait_release) = (Some(job), text, Progress::Working, true),
            Err(text) => self.end(Progress::Stopped, text),
        }
    }

    fn closes(&mut self, ram: &[u8], a: &Addresses) -> bool {
        self.readout &= matches!(orders::at(ram, a), At::Other(_));
        self.readout && orders::at_work(ram, a) == Some(0)
    }

    /// C, the station's row, A, the order's row, A. Each press waits for the game to show that it took it.
    fn command(&mut self, ram: &[u8], a: &Addresses, job: &mut Command) -> Next {
        let at = orders::at(ram, a);
        let (order, rows) = (job.order, STATION_ROWS[job.order.station]);
        if job.closing > 0 {
            // The window goes when C is let go again; flight then runs a moment before it takes a button.
            if at != At::Flight {
                job.closing += 1;
                return match job.closing {
                    n if n > PRESS_TIMEOUT => halt("the game did not take the press"),
                    n => Hold(if n < CLOSE_PRESS { C } else { 0 }),
                };
            }
            job.closing = if job.closing < PRESS_TIMEOUT + CLOSE_SETTLE { job.closing.max(PRESS_TIMEOUT) + 1 } else { 0 };
            return Hold(0);
        }
        if job.holding != 0 {
            let came = match (job.expect, at) {
                (Expect::CrewList, At::Crew { .. }) | (Expect::Given, At::Other(_) | At::Flight) => true,
                (Expect::CrewRow(want), At::Crew { row }) => row == want,
                (Expect::Orders, At::Station { station, .. }) => station == order.station,
                (Expect::OrderRow(want), At::Station { station, row }) => station == order.station && row == want,
                _ => false,
            };
            if came {
                (job.releasing, job.holding, job.frames) = (job.holding, 0, 0);
                if job.expect == Expect::Given {
                    self.readout = false;
                    return Done(format!("{}: {}.", STATION_NAMES[order.station], order.label));
                }
                return Hold(0);
            }
            if at != job.from && !(matches!(at, At::Other(_)) && job.from == At::Flight) {
                return halt("the game did something else");
            }
            job.frames += 1;
            return if job.frames > PRESS_TIMEOUT { halt("the game did not take the press") } else { Hold(job.holding) };
        }
        if job.releasing != 0 {
            if ram.u8(a.ram.pad_held) as u32 & job.releasing != 0 {
                job.frames += 1;
                return if job.frames > RELEASE_TIMEOUT { halt("the game did not see the button let go") } else { Hold(0) };
            }
            (job.releasing, job.frames) = (0, 0);
        }
        let after = |row: i32, step: u32, rows: i32| if step == UP { (row + rows - 1) % rows } else { (row + 1) % rows };
        let (press, expect) = match at {
            At::Flight => (C, Expect::CrewList),
            At::Crew { row } => match course::step_toward(row, order.station as i32, CREW_ROWS) {
                0 => (A, Expect::Orders),
                step => (step, Expect::CrewRow(after(row, step, CREW_ROWS))),
            },
            At::Station { station, row } if station == order.station => match course::step_toward(row, order.row, rows) {
                0 => (A, Expect::Given),
                step => (step, Expect::OrderRow(after(row, step, rows))),
            },
            At::Other(why) => return halt(why),
            At::Station { .. } => return halt("another station's list is open"),
        };
        job.expect = expect;
        (job.holding, job.from, job.frames) = (press, at, 0);
        Hold(press)
    }

    fn fly(&mut self, ram: &[u8], a: &Addresses, job: &mut Flight) -> Next {
        let class = ram.u8(a.ram.location_class + 1);
        let bottom = ram.address(a.ram.stack_top);
        let is_free = bottom == a.rom.flight_idle;
        job.frames += 1;
        job.cruising = job.goal == Goal::Galaxy && is_free;
        if class != 2 && class != 3 {
            return halt("the ship is no longer in flight");
        }
        if !matches!(job.phase, Phase::Settle | Phase::Hyper) {
            return self.through_system(ram, a, job, class, bottom);
        }
        if class != 3 {
            let is_there = point(ram.u16(a.ram.system_x), ram.u16(a.ram.system_y)) == job.to;
            return halt(if is_there { "the ship is in the system" } else { "the ship entered a star system" });
        }
        if job.phase == Phase::Settle {
            // The game changes scene: nothing is pressed until flight is back and has run a moment.
            if !is_free {
                job.still = 0;
                return if job.frames > SETTLE { halt(busy(bottom, a)) } else { Hold(0) };
            }
            job.still += 1;
            if job.still < 30 {
                return Hold(0);
            }
            if job.goal == Goal::Edge {
                return Done("Out of the system, in hyperspace.".into());
            }
            (job.phase, job.aim, job.still, job.fine) = (Phase::Hyper, -1, 0, [-1; 4]);
        }
        if !is_free {
            job.busy += 1;
            if bottom != a.rom.hyper_pause || job.busy > SETTLE {
                return halt(busy(bottom, a));
            }
            (job.aim, job.fine) = (-1, [-1; 4]);
            return Hold(0);
        }
        job.busy = 0;
        self.steer(ram, a, job)
    }

    /// Out of orbit and out of any pull, then round the bodies to the planet or out of the system.
    fn through_system(&mut self, ram: &[u8], a: &Addresses, job: &mut Flight, class: i32, bottom: i32) -> Next {
        if class == 3 {
            if let Goal::Planet(..) = job.goal {
                return halt("the ship left the system");
            }
            job.enter(Phase::Settle);
            job.still = 0;
            return Hold(0);
        }
        job.total += 1;
        if job.total > IN_SYSTEM {
            return Halt(match job.goal {
                Goal::Planet(number, _) => format!("the ship did not reach planet {number}"),
                _ => "the ship did not leave the system".into(),
            });
        }
        let all = orders::spheres(ram, a);
        if all.is_empty() {
            return halt("the system's table is not readable");
        }
        let at = [ram.u16(a.ram.coord_x), ram.u16(a.ram.coord_y)];
        let heading = ram.u16(a.ram.heading);
        let in_orbit = ram.u8(a.ram.in_orbit) == 1;
        let index = job.dest();
        let dest = all.iter().find(|s| s.index == index).copied();
        let near = |s: &Sphere, reach: i32| (at[0] - s.x).abs().max((at[1] - s.y).abs()) <= reach;
        let far = |s: &Sphere| (s.x - at[0]).pow(2) + (s.y - at[1]).pow(2);
        let is_free = bottom == a.rom.flight_idle;
        let asks = bottom == a.rom.message || bottom == a.rom.encounter;
        if in_orbit && dest.is_some_and(|d| near(&d, 3)) {
            if !is_free && !asks {
                job.busy += 1;
                if job.busy <= SETTLE {
                    return Hold(0);
                }
            }
            return Done(format!("In orbit round planet {}.", number_of(job)));
        }
        if !is_free {
            // Coming into orbit the game is busy a moment; anything else stops the flight.
            job.busy += 1;
            return if !all.iter().any(|s| near(s, 4)) || asks || job.busy > SETTLE { halt(busy(bottom, a)) } else { Hold(0) };
        }
        job.busy = 0;
        let want = way_out(ram, a, job, at, &all);
        if in_orbit {
            if job.phase != Phase::Orbit {
                job.enter(Phase::Orbit);
                job.band = -1;
            }
            if job.band < 0 {
                job.leave = course::nearest(&all, at);
                job.band = course::escape(&all, at, want, index, -1);
            }
            return match heading >> 3 == job.band {
                true => Hold(UP | A),
                false if job.frames > 600 => halt("the ship does not turn in orbit"),
                false => Hold(0),
            };
        }
        let pull = course::pull_of(&all, at, index);
        if job.phase == Phase::Orbit {
            // Orbit is broken: straight out on the heading the ship has, while the pull is off.
            job.enter(Phase::Escape);
            job.tries += 1;
        }
        if job.phase == Phase::Escape {
            let left = all.iter().find(|s| s.index == job.leave);
            if let Some((index, _)) = pull.filter(|_| job.leave < 0) {
                job.leave = index;
            }
            match pull {
                Some((index, _)) if left.is_some_and(|l| far(l) < CLEAR * CLEAR) => {
                    if job.frames <= ESCAPE {
                        if job.band < 0 {
                            job.band = course::escape(&all, at, want, job.dest(), job.leave);
                        }
                        let turn = course::turn_toward(heading, job.band);
                        return Hold(if turn == 0 { UP } else { turn });
                    }
                    if job.tries >= TRIES || index == 0 {
                        return halt(held_by(index));
                    }
                    job.enter(Phase::Capture);
                }
                _ => {
                    job.enter(Phase::Cruise);
                    job.aim = -1;
                }
            }
        }
        if job.phase == Phase::Capture {
            let wanted = pull.map_or(index, |p| p.0);
            if let Some(s) = all.iter().find(|s| s.index == wanted && far(s) <= 36) {
                return self.capture(ram, a, job, heading, s.index == index);
            }
            // Slid out past it: on, or back, from here.
            job.enter(Phase::Cruise);
            job.aim = -1;
        }
        // A pull the course could not keep clear of is left as at the start.
        if let Some((index, far)) = pull.filter(|p| p.1 < (WELL - 1) * (WELL - 1)) {
            if job.tries >= TRIES {
                return halt(held_by(index));
            }
            job.enter(if far <= 25 && index != 0 { Phase::Capture } else { Phase::Escape });
            (job.band, job.leave) = (-1, index);
            job.tries += (job.phase == Phase::Escape) as i32;
            return Hold(0);
        }
        if dest.is_some_and(|d| far(&d) <= 25) {
            job.enter(Phase::Capture);
            return Hold(0);
        }
        let here = at.map(f64::from);
        let target = dest.map_or([here[0] + want[0] * 400.0, here[1] + want[1] * 400.0], |d| [d.x as f64, d.y as f64]);
        let others: Vec<Sphere> = all.iter().filter(|s| s.index != index).copied().collect();
        let way = course::round(here, target, &others);
        let (dx, dy) = (way[0] - here[0], way[1] - here[1]);
        let long = dx.hypot(dy);
        if long < 0.5 {
            return Hold(0);
        }
        // Thrust goes where the ship's way differs from the way wanted (a full speed is 256): it slides for a long time after a
        // turn. Toward the planet flown to it goes slower as it nears, so that the planet's pull can hold the ship.
        let pace = if dest.is_some() && way == target { (long / 16.0).clamp(0.25, 1.0) } else { 1.0 };
        let east = dx / long * pace - ram.s16(a.ram.vel_x) as f64 / 256.0;
        let north = dy / long * pace + ram.s16(a.ram.vel_y) as f64 / 256.0;
        let (east, north) = if east.hypot(north) < 0.25 { (dx, dy) } else { (east, north) };
        if job.aim < 0 || course::off_course(east, north, job.aim) > 0.75 {
            job.aim = course::direction_to(east, north);
        }
        if job.frames % 60 == 0 {
            self.text = match job.goal {
                Goal::Planet(number, _) => format!("Flying to planet {number}. Any button stops it."),
                _ => "Flying out of the system. Any button stops it.".into(),
            };
        }
        match course::turn_toward(heading, job.aim) {
            0 => Hold(UP),
            turn => Hold(turn | if is_near(heading >> 3, job.aim) { UP } else { 0 }),
        }
    }

    /// Into orbit round the planet whose pull holds the ship: coasts until the pull has nearly stopped it, then turns into the
    /// other half from the heading the game noted at its last look. `own`: it is the planet flown to.
    fn capture(&mut self, ram: &[u8], a: &Addresses, job: &mut Flight, heading: i32, own: bool) -> Next {
        let number = number_of(job);
        if job.frames == 1 {
            self.text = if own {
                format!("Bringing the ship into orbit round planet {number}. Any button stops it.")
            } else {
                "Held by a planet's pull: going into orbit to leave it. Any button stops it.".into()
            };
        }
        if job.frames > CAPTURE {
            return if own {
                Halt(format!("the ship did not go into orbit round planet {number}"))
            } else {
                halt("the ship is held by a planet's pull and did not go into orbit to leave it. Fly clear by hand, then ask again")
            };
        }
        let speed = ram.s16(a.ram.vel_x).abs() + ram.s16(a.ram.vel_y).abs();
        if speed > 48 && job.frames < 900 || ram.u8(a.ram.orbit_armed) != 1 {
            return Hold(0);
        }
        let is_south = |heading: i32| (32..96).contains(&heading);
        let goal = if is_south(ram.u16(a.ram.orbit_heading)) { 0 } else { 8 };
        Hold(if is_south(heading) == is_south(goal * 8) { 0 } else { course::turn_toward(heading, goal) })
    }

    /// Across hyperspace to the place, and to rest on it.
    fn steer(&mut self, ram: &[u8], a: &Addresses, job: &mut Flight) -> Next {
        let r = &a.ram;
        let (fuel, heading) = (ram.u16(r.fuel), ram.u16(r.heading));
        let (dx, dy) = (job.to.x - ram.u16(r.coord_x), job.to.y - ram.u16(r.coord_y));
        let far = dx.abs().max(dy.abs());
        // The view follows the ship only near the screen's edge, so the ship's place on the screen counts too.
        let fine = [r.fine_x, r.fine_y, r.ship_screen_x, r.ship_screen_y].map(|at| ram.u16(at));
        let moved = job.fine[0] >= 0 && fine != job.fine;
        job.fine = fine;
        job.still = if moved { 0 } else { job.still + 1 };
        // The game lets A enter a system from the star's square and those west, north and north-west of it ($00BFE4).
        let at_star = job.star && (0..=1).contains(&dx) && (-1..=0).contains(&dy);
        let enters = at_star && ram.u16(r.star_here) != 0;
        let is_settling = far == 0 || at_star && job.pulse == 0;
        // The game's own flag may come up some frames after the ship has stopped at a star.
        if is_settling && job.still >= 20 && (enters || far == 0 && (!at_star || job.still >= 120)) {
            let Point { x, y } = job.to;
            return Done(if enters { format!("Over the star at {x}, {y}: press A to enter the system.") } else { format!("Arrived at {x}, {y}.") });
        }
        if is_settling && (job.still < 20 || at_star && job.still < 120) {
            return Hold(0);
        }
        let left = fuel as f64 / 10.0;
        if fuel <= FUEL_FLOOR {
            return halt("the fuel is nearly gone");
        }
        if fuel * 2 <= job.fuel && job.fuel - fuel > 5 {
            return Halt(format!("half the fuel is used ({left:.1} left). Fly here again goes on"));
        }
        let (east, north) = (dx as f64, dy as f64);
        if job.aim < 0 || course::off_course(east, north, job.aim) > 0.75 {
            job.aim = course::direction_to(east, north);
        }
        let turn = course::turn_toward(heading, job.aim);
        if far >= 2 {
            job.stalled = if moved { 0 } else { job.stalled + 1 };
            if job.stalled > STALL {
                return halt("the ship does not move");
            }
            if job.frames % 60 == 0 {
                self.text = format!("Flying to {}, {}: {far} to go, fuel {left:.1}. Any button stops it.", job.to.x, job.to.y);
            }
            // Thrust only while an axis can still take its whole push: every frame of it costs the same fuel.
            let push = course::room_to_push(heading >> 3, ram.s16(r.vel_x), ram.s16(r.vel_y), ram.u16(r.speed_cap));
            let thrust = if push { UP } else { 0 };
            return Hold(match turn {
                0 => thrust,
                _ if is_near(heading >> 3, job.aim) && moved => turn | thrust,
                _ => turn,
            });
        }
        // Close by: short bursts, each coasted out, so that the ship stops on the place.
        if turn != 0 {
            return Hold(turn);
        }
        if job.pulse > 0 {
            job.pulse -= 1;
            return Hold(UP);
        }
        if job.still >= 10 {
            job.stalled += 1;
            if job.stalled > 40 {
                return halt("the ship does not reach the place");
            }
            job.pulse = PULSE;
        }
        Hold(0)
    }
}

fn flight(ram: &[u8], a: &Addresses, to: Point, star: bool, goal: Goal) -> Job {
    let mut job = Flight {
        cruising: false,
        to,
        star,
        goal,
        phase: Phase::Hyper,
        frames: 0,
        total: 0,
        aim: -1,
        band: -1,
        leave: -1,
        tries: 0,
        fuel: ram.u16(a.ram.fuel),
        still: 0,
        stalled: 0,
        pulse: 0,
        fine: [-1; 4],
        busy: 0,
    };
    if ram.u8(a.ram.location_class + 1) != 3 {
        let at = [ram.u16(a.ram.coord_x), ram.u16(a.ram.coord_y)];
        job.phase = match course::pull_of(&orders::spheres(ram, a), at, job.dest()) {
            _ if ram.u8(a.ram.in_orbit) == 1 => Phase::Orbit,
            None => Phase::Cruise,
            Some((index, far)) if far <= 25 && index != 0 => Phase::Capture,
            Some(_) => Phase::Escape,
        };
    }
    Job::Fly(job)
}

fn number_of(job: &Flight) -> i32 {
    if let Goal::Planet(number, _) = job.goal { number } else { 0 }
}

/// At most one step from the aim, either way round.
fn is_near(band: i32, aim: i32) -> bool {
    let off = (band - aim).abs() % 16;
    off.min(16 - off) <= 1
}

/// The way the flight wants to go from here, one unit long.
fn way_out(ram: &[u8], a: &Addresses, job: &Flight, at: [i32; 2], all: &[Sphere]) -> [f64; 2] {
    let system = [ram.u16(a.ram.system_x), ram.u16(a.ram.system_y)];
    let [dx, dy] = match job.goal {
        Goal::Planet(..) => all.iter().find(|s| s.index == job.dest()).map_or([0; 2], |d| [d.x - at[0], d.y - at[1]]),
        Goal::Edge => [at[0] - all[0].x, at[1] - all[0].y],
        Goal::Galaxy => [job.to.x - system[0], job.to.y - system[1]],
    }
    .map(f64::from);
    let long = dx.hypot(dy);
    if long == 0.0 {
        let (east, north) = ((ram.u16(a.ram.heading) >> 3) as f64 * std::f64::consts::PI / 8.0).sin_cos();
        return [east, north];
    }
    [dx / long, dy / long]
}

fn held_by(index: i32) -> &'static str {
    if index == 0 {
        "the ship is held by the star's pull. Fly clear by hand, then ask again"
    } else {
        "the ship is held by a planet's pull and cannot get clear. Fly clear by hand, then ask again"
    }
}

/// Left or Right until the crew is at the door, then Up into the room.
fn walk(ram: &[u8], a: &Addresses, job: &mut Walk) -> Next {
    let door = job.door;
    job.frames += 1;
    if job.stage == Stage::Inside {
        if orders::in_room(ram, a) {
            let the = if matches!(door.id, "trade" | "dock") { "the " } else { "" };
            return Done(format!("In {the}{}.", door.label));
        }
        job.entering += 1;
        return if job.entering > ROOM { Halt(format!("{} did not open", door.label)) } else { Hold(0) };
    }
    let place = orders::in_corridor(ram, a);
    if job.stage == Stage::Enter {
        let Some(place) = place else {
            (job.stage, job.entering) = (Stage::Inside, 0);
            return Hold(0);
        };
        job.entering += 1;
        return match place {
            _ if place != door.x => halt("the crew moved away from the door"),
            _ if job.entering > PRESS_TIMEOUT => Halt(format!("the door of {} did not open", door.label)),
            _ => Hold(UP),
        };
    }
    let Some(place) = place else {
        let is_port = ram.u8(a.ram.location_class + 1) == 1;
        return halt(if is_port { "the crew is no longer in the corridor" } else { "the game left the starport" });
    };
    if place == door.x {
        job.settled += 1;
        if job.settled < DOOR_SETTLE {
            return Hold(0);
        }
        (job.stage, job.entering) = (Stage::Enter, 0);
        return Hold(UP);
    }
    job.settled = 0;
    job.still = if place == job.last { job.still + 1 } else { 0 };
    job.last = place;
    if job.still > WALK_STALL {
        return halt("the crew does not move");
    }
    if job.frames > WALK {
        return Halt(format!("the crew did not reach {}", door.label));
    }
    Hold(if place < door.x { RIGHT } else { LEFT })
}
