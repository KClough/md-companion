// SPDX-License-Identifier: GPL-3.0-only
//! The page Status.

use super::{tap, Ask, P};
use crate::levels::HELMETS;
use crate::player::{Player, Views, CONTROLS};
use mdpages::ui::when;

/// What diamonds buy with the helmet worn.
fn powers(p: &mut P, player: &Player, units: f32) {
    let helmet = &HELMETS[player.helmet as usize];
    let now = helmet.buys(player.diamonds);
    for (n, power) in helmet.powers.iter().enumerate() {
        let then = match now {
            Some(now) if now > n => format!("Now the {} one", helmet.powers[now].cost),
            Some(now) if now == n => format!("Leaves {}", player.diamonds - power.cost),
            _ => format!("Needs {} more", power.cost - player.diamonds),
        };
        p.el("div", &["power", when(now == Some(n), "ready"), when(units < BESIDE, "beside")], |p| {
            if units < BESIDE {
                return p.el("div", &["buys"], |p| {
                    p.say("div", &["what"], &format!("{} {}", power.cost, power.name));
                    p.say("div", &["then"], &then);
                });
            }
            p.say("b", &["cost"], &power.cost.to_string());
            p.el("div", &["buys"], |p| {
                p.el("div", &["line"], |p| {
                    p.say("span", &["what"], power.name);
                    p.say("span", &["then"], &then);
                });
                if units >= 90.0 {
                    p.say("div", &[], power.does);
                }
            });
        });
    }
}

/// A page less wide than this is the bar beside the picture: nothing can be pressed there, and the game shows its own
/// figures next to it.
const BESIDE: f32 = 55.0;

/// `buttons`: what A, B, C and Start are called. `units`: the width of the page.
pub fn status(p: &mut P, v: &Views, hint: bool, buttons: &[String; 4], units: f32) {
    p.el("div", &["kid"], |p| {
        let Some(player) = &v.player else { return p.say("div", &[], "Start a level") };
        p.el("div", &["line"], |p| {
            p.say("strong", &[], &player.name);
            p.say("b", &[], &player.time);
        });
        let beside = units < BESIDE;
        if !beside {
            p.el("div", &["line"], |p| {
                p.say("span", &[], &format!("Hits {} of {}", player.hp, player.most));
                p.say("span", &[], &format!("Lives {}", player.lives));
                p.say("span", &[], &format!("Diamonds {}", player.diamonds));
            });
        }
        p.el("div", &["line"], |p| {
            p.say("strong", &[], player.form);
            if !player.goal.is_empty() && !beside {
                tap(p, "Hint", hint, Ask::Hint);
            }
        });
        if hint && !player.goal.is_empty() {
            p.say("p", &["clue"], player.goal);
        }
        let named = |button: &str| &buttons[["A", "B", "C"].iter().position(|b| *b == button).unwrap_or(0)][..];
        let [run, jump, special] = CONTROLS[player.controls as usize].map(named);
        let helmet = &HELMETS[player.helmet as usize];
        if !helmet.does.is_empty() {
            p.say("p", &[], helmet.does);
        }
        if !helmet.special.is_empty() {
            p.el("div", &["move"], |p| {
                p.say("b", &["key"], special);
                p.say("span", &[], helmet.special);
            });
        }
        // The buttons on the screen say so themselves.
        if (run, jump) != ("Run", "Jump") {
            p.el("div", &["move both"], |p| {
                for (button, does) in [(jump, "Jump"), (run, "Run")] {
                    p.el("div", &["move"], |p| {
                        p.say("b", &["key"], button);
                        p.say("span", &[], does);
                    });
                }
            });
        }
        p.say("p", &[], &format!("Diamonds buy powers. Hold {run}, press {}", buttons[3]));
        powers(p, player, units);
    });
}
