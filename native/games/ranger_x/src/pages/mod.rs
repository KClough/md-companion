// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Ranger X: health, power and flight, the special weapons with what the power is good for, and on
//! request the repairs and weapons lying in the stage.

use crate::status::{Reader, Status};
use mdpages::ui::{Own, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wanted};
use shared::watched::Watched;

const STYLE: &str = "
.rx { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.6); height: 100%; font-size: calc(var(--mm) * 5.4); line-height: 1.12; color: #fff; }
.rx .gauges { display: flex; flex-direction: column; gap: calc(var(--mm) * 1); padding: 0 .3em; }
.rx .pair { display: flex; gap: .9em; }
.rx .gauge { display: flex; width: 50%; gap: .4em; align-items: center; white-space: nowrap; }
.rx .name { width: 3.6em; }
.rx .bar { flex: 1; height: .6em; background: #22314a; border-radius: .3em; overflow: hidden; }
.rx .fill { height: 100%; background: #ffe95e; }
.rx .power .fill { background: #42e08a; }
.rx .flight .fill { background: #6fb4ff; }
.rx b { width: 2.7em; text-align: right; }
.rx .low b { color: #ff9a7a; }
.rx .low .fill { background: #ff6a3c; }
.rx .weapons { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: calc(var(--mm) * 1); }
.rx .weapon { flex: 1 0 auto; max-height: 3.2em; display: flex; justify-content: space-between; gap: .6em; align-items: center; padding: .12em .5em; border: 2px solid #3d5c96; border-radius: calc(var(--mm) * 1.2); background: #0d1a33; }
.rx .weapon.chosen { border-color: #ffb02e; background: #3a2608; }
.rx .does { color: #b9d4ff; }
.rx .what { display: flex; gap: .3em; }
.rx .weapon b { width: auto; }
.rx .weapon.short b { color: #ff9a7a; }
.rx .foot { display: flex; align-items: center; justify-content: space-between; gap: .6em; padding: 0 .3em; min-height: calc(var(--mm) * 12); }
.rx .tap { min-height: calc(var(--mm) * 12); padding: 0 .8em; font-weight: bold; background: #1d3f7a; border: 2px solid #9fc4ff; border-radius: .4em; }
.rx .tap.on { background: #1c4a2c; border-color: #5dff8a; }
.rx .find { display: flex; gap: 1em; padding: 0 .3em; }
.rx .where { color: #ffe25b; }
.rx-wait { font-size: calc(var(--mm) * 5.4); color: #fff; }
";

/// What can be pressed: the button for the repairs and weapons lying in the stage.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Show;

pub struct Pages {
    pub watched: Watched<Reader>,
    show: bool,
}

type P<'a> = Page<'a, Act<Show>>;

/// What the program before this one kept.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if record("finds.json").is_some_and(|bytes| bytes == b"true") {
        kept.fill("finds", "on");
    }
}

fn gauge(p: &mut P, kind: &str, name: &str, now: i32) {
    let low = if now < 25 { "low" } else { "" };
    p.el("div", &["gauge", kind, low], |p| {
        p.say("span", &["name"], name);
        p.el("div", &["bar"], |p| p.sized("div", &["fill"], Own::percent(now as f32), |_| {}));
        p.say("b", &[], &format!("{now}%"));
    });
}

fn status(p: &mut P, game: &Status, show: bool) {
    p.el("div", &["gauges"], |p| {
        p.el("div", &["pair"], |p| {
            gauge(p, "", "Health", game.health);
            if let Some(bike) = game.bike {
                gauge(p, "", "Bike", bike);
            }
        });
        p.el("div", &["pair"], |p| {
            gauge(p, "power", "Power", game.power);
            gauge(p, "flight", "Flight", game.flight);
        });
    });
    p.el("div", &["weapons"], |p| {
        for w in &game.weapons {
            let chosen = if w.chosen { "chosen" } else { "" };
            let short = if w.ready { "" } else { "short" };
            p.el("div", &["weapon", chosen, short], |p| {
                p.el("div", &["what"], |p| {
                    p.say("span", &[], w.name);
                    p.say("span", &["does"], w.does);
                });
                p.say("b", &[], &w.left);
            });
        }
    });
    p.el("div", &["foot"], |p| {
        let change = match () {
            _ if game.joined => "Weapons can be changed now",
            _ if game.bike.is_none() => "Get into the craft to change",
            _ => "Get into the bike to change",
        };
        p.say("span", &[], change);
        let classes: &[&str] = if show { &["tap", "on"] } else { &["tap"] };
        p.button(classes, Act::Do(Show), |p| p.text(if show { "Hide what lies here" } else { "Show what lies here" }));
    });
    if show {
        for f in &game.finds {
            p.el("div", &["find"], |p| {
                p.say("div", &[], f.what);
                p.say("span", &["where"], &f.r#where);
            });
        }
        if game.finds.is_empty() {
            p.say("div", &["find"], "No repair or weapon lies in this stage now.");
        }
    }
}

impl Pages {
    pub fn new(kept: &Kept) -> Pages {
        Pages { watched: Watched::new(Reader::default()), show: kept.is_on("finds", false) }
    }
}

impl Game for Pages {
    type Ask = Show;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.4, 6.75], look: &[] };
    const FIRST: &'static str = "weapons";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("weapons", "Weapons")]
    }

    fn wanted(&self) -> Option<Wanted> {
        None
    }

    fn page<'a>(&'a self, _id: &str, _room: Room<'a>, p: &mut P<'a>) {
        let Some(game) = self.watched.seen().and_then(|seen| seen.game.as_ref()) else {
            return p.say("div", &["rx-wait"], "Start a stage to see your weapons.");
        };
        p.el("div", &["rx"], |p| status(p, game, self.show));
    }

    fn ask(&mut self, _ask: Show, kept: &mut Kept) -> Option<&'static str> {
        self.show = !self.show;
        kept.turn("finds", self.show);
        None
    }
}
