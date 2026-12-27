// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Alien Soldier: the four weapons with their ammunition, health and the guardian's.

use crate::status::{Reader, Status};
use mdpages::ui::{Own, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wanted};
use shared::watched::Watched;

const STYLE: &str = "
.as { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.8); height: 100%; font-size: calc(var(--mm) * 6); line-height: 1.1; color: #e6ecff; }
.as b { color: #fff; }
.as .line { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .1em .8em; padding: 0 .3em; }
.as .weapons { flex: 1; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.4); min-height: 0; }
.as .weapon { flex: 1 0 auto; display: flex; gap: .5em; align-items: center; padding: .15em .4em; border: 2px solid #35428a; border-radius: calc(var(--mm) * 1.2); background: #0c1230; font-size: 1.15em; }
.as .weapon .name { width: 4.6em; }
.as .weapon b { width: 3em; text-align: right; }
.as .weapon.chosen { border-color: #ffb02e; background: #33240a; }
.as .weapon.low b { color: #ff8a5c; }
.as .bar { flex: 1; height: .62em; background: #26305e; border-radius: .31em; overflow: hidden; }
.as .bar span { display: block; height: 100%; background: #6fa4ff; }
.as .low .bar span { background: #ff6a3c; }
.as .boss { flex-wrap: nowrap; }
.as .boss .bar { align-self: center; }
.as .boss .bar span { background: #ff9a2e; }
.as .burns { color: #ffd23c; }
";

type P<'a> = Page<'a, Act<()>>;

pub struct Pages {
    pub watched: Watched<Reader>,
}

fn bar(p: &mut P, left: i32) {
    p.el("div", &["bar"], |p| p.sized("span", &[], Own::percent(left as f32), |_| {}));
}

fn weapons(p: &mut P, game: &Status) {
    p.el("div", &["as"], |p| {
        p.el("div", &["line"], |p| {
            p.el("span", &[], |p| {
                p.text("Health ");
                p.say("b", &[], &format!("{} of {}", game.health, game.full));
            });
            match game.burns {
                true => p.say("span", &["burns"], "Dash burns"),
                false => p.say("span", &[], &format!("Dash burns at {}", game.full)),
            }
        });
        p.el("div", &["weapons"], |p| {
            for w in &game.weapons {
                let mut classes = vec!["weapon"];
                classes.extend(w.chosen.then_some("chosen"));
                classes.extend((w.left < 25).then_some("low"));
                p.el("div", &classes, |p| {
                    p.say("span", &["name"], w.name);
                    bar(p, w.left);
                    p.say("b", &[], &if w.left != 0 { format!("{}%", w.left) } else { "Empty".to_string() });
                });
            }
        });
        p.el("div", &["line"], |p| {
            p.say("span", &[], if game.moving { "Shoots while moving" } else { "Stands still to shoot" });
        });
        if let Some(boss) = game.boss {
            p.el("div", &["line", "boss"], |p| {
                p.say("span", &[], "Boss");
                bar(p, boss);
                p.say("b", &[], &format!("{boss}%"));
            });
        }
    });
}

#[allow(clippy::new_without_default)]
impl Pages {
    pub fn new() -> Pages {
        Pages { watched: Watched::new(Reader::default()) }
    }
}

impl Game for Pages {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[] };
    const FIRST: &'static str = "weapons";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("weapons", "Weapons")]
    }

    fn wanted(&self) -> Option<Wanted> {
        self.watched.seen()?.game.as_ref().map(|_| Wanted { page: "weapons", scene: "" })
    }

    fn page<'a>(&'a self, _id: &str, _room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        match &seen.game {
            Some(game) => weapons(p, game),
            None => p.say("div", &["as"], "Start a stage to see your weapons."),
        }
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }
}
