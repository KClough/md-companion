// SPDX-License-Identifier: GPL-3.0-only
//! Tap to walk (towns only): turns a known route to a square into the game's own button presses (turn left, turn
//! right, step forward), pressed one at a time while the game is watched. The program calls `Walker::pad` once a
//! frame for the button to hold. It reads work RAM; it never writes the game's memory and never sets the position.
//!
//! Measured on the running game, by button input only:
//! - Up steps forward, Down steps back, Left and Right turn. The position and the facing letter change on the frame
//!   the press is read. A press is read only while the game is idle: standing still, a turn is followed by the next
//!   press 13 to 19 frames later and a step 17 to 21; over a walk of 15 steps and 6 turns it was 16 to 25 frames
//!   after a turn and 12 to 27 after a step (about three presses a second). A one-frame tap in between is lost, and a
//!   button held on repeats, so each press is held until its change shows and then let go. A press the game has
//!   already read is still carried out after the button is let go (a walk stopped by the player may end one square or
//!   one turn further on).
//! - Turning to face a door writes the door's sign into the message buffer some 18 frames later with no box, and the
//!   game goes on reading presses. A square with something to say (a service, a gate) reads no press after the step;
//!   its box opens 16 to 45 frames later.
//! - While a message box is open the byte $FF3D04 has its high bit set (the game's copy of the screen's tile map, at
//!   the box's corner); it is 0 walking, in the menu and in a fight.

use crate::foes::in_battle;
use crate::panels::{area_of, facing_of, on_map, passable, route_to, walls_of, AutomapView, Pose, Square, SIDES, SIZE, STEP, X, Y};
use crate::places::{is_town, place_name, SERVICES};
use shared::facts::Table;
use shared::Bytes;

pub const BOX: i32 = 0x3d04;
/// The pad's bits for the three presses (the machine's order: Up, Down, Left, Right).
pub static PRESS_BITS: Table<&'static str, i32> = Table(&[("Up", 1), ("Left", 4), ("Right", 8)]);

/// One press ("Left", "Right" or "Up"), and where the party must be once the game has taken it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PlanStep {
    pub press: &'static str,
    pub expect: Pose,
}

fn side_number(side: &str) -> usize {
    SIDES.iter().position(|&s| s == side).unwrap_or(0)
}

/// Where a press leaves the party: Left and Right turn on the spot, Up steps one square the way it faces.
pub fn after_press(pose: Pose, press: &str) -> Pose {
    let turned = |by: usize| Pose { facing: SIDES[(side_number(pose.facing) + by) % 4], ..pose };
    match press {
        "Left" => turned(3),
        "Right" => turned(1),
        _ => {
            let [dx, dy] = STEP.get(pose.facing).copied().unwrap_or([0, 0]);
            Pose { x: pose.x + dx, y: pose.y + dy, ..pose }
        }
    }
}

/// The presses that walk a route (the squares after the first, each beside the one before, as `route_to` gives them):
/// for each square, the turns that face it (one Left for a quarter turn to the left, one or two Rights otherwise),
/// then Up. None when a square is not beside the one before.
pub fn plan_presses(from: Pose, way: &[Square]) -> Option<Vec<PlanStep>> {
    let mut plan = vec![];
    let mut pose = from;
    for s in way {
        let step = [s.x - pose.x, s.y - pose.y];
        let side = STEP.0.iter().find(|(_, d)| *d == step)?.0;
        let turns: &[&str] = match (side_number(side) + 4 - side_number(pose.facing)) % 4 {
            0 => &["Up"],
            1 => &["Right", "Up"],
            2 => &["Right", "Right", "Up"],
            _ => &["Left", "Up"],
        };
        for press in turns {
            pose = after_press(pose, press);
            plan.push(PlanStep { press, expect: pose });
        }
    }
    Some(plan)
}

/// The party's square and facing in one snapshot, or None when it is not on a map.
pub fn pose_of(ram: &[u8]) -> Option<Pose> {
    facing_of(ram).filter(|_| on_map(ram)).map(|facing| Pose { x: ram.u8(X), y: ram.u8(Y), facing })
}

/// True while one of the game's message boxes is open.
pub fn box_open(ram: &[u8]) -> bool {
    ram.u8(BOX) & 0x80 != 0
}

/// The route a walk takes on the automap: the shortest through sides known to be open. It goes round the squares of
/// the town's services when it can, because stepping on one opens its box and ends the walk, and through them when it
/// cannot.
pub fn way_for(map: &AutomapView, to: Square) -> Option<Vec<Square>> {
    let from = map.party.filter(|_| map.on).map(|p| Square { x: p.x, y: p.y })?;
    let services = SERVICES.iter().filter(|s| s.area == map.area).filter_map(|s| Some(s.y? * SIZE + s.x?));
    let avoid: Vec<_> = services.filter(|&s| s != from.y * SIZE + from.x).collect();
    route_to(&map.cells, from, to, map.outdoor, &avoid).or_else(|| route_to(&map.cells, from, to, map.outdoor, &[]))
}

/// Why a walk cannot be asked for now, or "" when it can.
pub fn walk_refusal(on: bool, map: &AutomapView) -> String {
    if !on {
        "Tap to walk is off (its setting), as in the original game.".into()
    } else if !map.on || map.party.is_none() {
        format!("Tap to walk needs the automap: {}.", if map.why.is_empty() { "no game in progress" } else { map.why })
    } else if !is_town(map.area) {
        "Tap to walk works in towns only.".into()
    } else {
        String::new()
    }
}

/// A press is given up when the game has not taken it after this many frames (27 is the longest seen).
pub const PRESS_TIMEOUT: i32 = 60;
/// Frames with nothing held between two presses.
pub const PRESS_GAP: i32 = 2;

/// What the pages show of a walk.
#[derive(Clone, Debug, PartialEq)]
pub struct WalkView {
    /// The Tap to walk setting.
    pub on: bool,
    /// "" when a walk can be asked for here and now; else why not, in a sentence.
    pub refused: String,
    /// "idle", "walking", "arrived" or "stopped".
    pub state: &'static str,
    /// One plain line: where it is going, that it arrived, or why it stopped.
    pub text: String,
    pub area: i32,
    pub target: Option<Square>,
    /// The squares still to walk, for the map.
    pub way: Vec<Square>,
}
say::fields!(WalkView { on, refused, state, text, area, target, way });

/// One walk at a time. `start` plans it; `pad` is called once a frame before the buttons are passed to the game,
/// reads work RAM and returns the button to hold (0 for none). It stops at once, with one line saying why, and never
/// starts again by itself.
pub struct Walker {
    pub state: &'static str,
    pub text: String,
    pub area: i32,
    pub target: Option<Square>,
    plan: Vec<PlanStep>,
    next: usize,
    at: Option<Pose>,
    held: i32,
    gap: i32,
    /// The button or key that started the walk is still held; it must be released before a press counts as stopping
    /// the walk.
    wait_release: bool,
}

impl Default for Walker {
    fn default() -> Self {
        Self {
            state: "idle",
            text: String::new(),
            area: -1,
            target: None,
            plan: vec![],
            next: 0,
            at: None,
            held: 0,
            gap: 0,
            wait_release: false,
        }
    }
}

const NO_WAY: &str = "No way known yet through the squares on the map.";

impl Walker {
    /// Starts walking `way` (route_to's squares) from where the snapshot has the party, or says why not.
    pub fn start(&mut self, ram: Option<&[u8]>, way: Option<Vec<Square>>) {
        *self = Self::default();
        let Some((ram, pose)) = ram.and_then(|ram| Some((ram, pose_of(ram)?))) else { return self.refuse("No game in progress.") };
        if !is_town(area_of(ram)) {
            return self.refuse("Tap to walk works in towns only.");
        }
        if in_battle(ram) {
            return self.refuse("Not in a fight.");
        }
        if box_open(ram) {
            return self.refuse("The game is showing a message: answer it first.");
        }
        let Some(way) = way else { return self.refuse(NO_WAY) };
        let Some(&target) = way.last() else { return self.refuse("The party is already there.") };
        let Some(plan) = plan_presses(pose, &way) else { return self.refuse(NO_WAY) };
        self.plan = plan;
        self.at = Some(pose);
        self.wait_release = true;
        self.area = area_of(ram);
        self.target = Some(target);
        self.state = "walking";
        self.say();
    }

    /// Stops a walk under way (the Stop button).
    pub fn stop(&mut self, why: &str) {
        if self.state == "walking" {
            self.end("stopped", why.into());
        }
    }

    /// The squares still to walk.
    pub fn way(&self) -> Vec<Square> {
        let steps = self.plan[self.next..].iter().filter(|s| s.press == "Up");
        steps.map(|s| Square { x: s.expect.x, y: s.expect.y }).collect()
    }

    /// One frame: the button to hold for it (PRESS_BITS), or 0. `held`: the player holds a button or key of any kind.
    pub fn pad(&mut self, ram: &[u8], held: bool) -> u32 {
        if self.state != "walking" || self.wait_release && held {
            return 0;
        }
        if held {
            return self.halt("you pressed a button or a key");
        }
        self.wait_release = false;
        let pose = pose_of(ram);
        let here = area_of(ram) == self.area;
        if let Some(want) = self.plan.get(self.next).filter(|s| here && pose == Some(s.expect)) {
            // The game took the press: let go, and wait before the next one.
            self.at = Some(want.expect);
            self.next += 1;
            self.held = 0;
            self.gap = PRESS_GAP;
            self.say();
        }
        if in_battle(ram) {
            return self.halt("a fight started");
        }
        let Some(pose) = pose else { return self.halt("the game left the map") };
        if !here {
            return self.halt(&format!("the party is now in {}", place_name(area_of(ram))));
        }
        if Some(pose) != self.at {
            return self.halt(&format!("the party is at {},{} facing {}, which is not on the way", pose.x, pose.y, pose.facing));
        }
        let Some(&step) = self.plan.get(self.next) else {
            let Square { x, y } = self.target.unwrap_or_default();
            self.end("arrived", format!("Arrived at {x},{y}."));
            return 0;
        };
        if box_open(ram) {
            return self.halt("the game is showing a message");
        }
        if self.gap > 0 {
            self.gap -= 1;
            return 0;
        }
        // Check the side again: it may have closed since the route was planned.
        if step.press == "Up" && !passable(walls_of(ram).u8(pose.y * SIZE + pose.x), pose.facing) {
            return self.halt("the way ahead is not open");
        }
        self.held += 1;
        if self.held > PRESS_TIMEOUT {
            let press = if step.press == "Up" { "a step forward" } else { "a turn" };
            return self.halt(&format!("the game did not take the press ({press})"));
        }
        PRESS_BITS.get(step.press).map_or(0, |&bits| bits as u32)
    }

    pub fn view(&self, on: bool, map: &AutomapView) -> WalkView {
        WalkView {
            on,
            refused: walk_refusal(on, map),
            state: self.state,
            text: self.text.clone(),
            area: self.area,
            target: self.target,
            way: self.way(),
        }
    }

    fn say(&mut self) {
        let left = self.way().len();
        let Square { x, y } = self.target.unwrap_or_default();
        self.text = format!("Walking to {x},{y}: {left} {} to go. Any button stops it.", if left == 1 { "step" } else { "steps" });
    }

    /// Says why a walk was not started (the line the pages show).
    pub fn refuse(&mut self, why: &str) {
        self.end("stopped", why.into());
    }

    fn halt(&mut self, why: &str) -> u32 {
        let at = self.at.map_or(String::new(), |at| format!(" at {},{}", at.x, at.y));
        self.end("stopped", format!("Stopped{at}: {why}."));
        0
    }

    fn end(&mut self, state: &'static str, text: String) {
        self.state = state;
        self.text = text;
        self.plan.clear();
        self.next = 0;
        self.held = 0;
    }
}
