// SPDX-License-Identifier: GPL-3.0-only
//! The Status page: both sides' armour, energy, ammo, money, HQ, bases, units and what each HQ is building, and the unit
//! the player's jet carries. What the other side can buy now stays off until it is asked for once.

use super::{Ask, P};
use crate::figures::unit_short;
use crate::panels::{SideView, MAX_AMMO, MAX_ARMOUR, MAX_FUEL, MAX_HQ};
use crate::reader::HzViews;
use crate::touch::ShopItem;
use mdpages::ui::when;
use mdpages::Act;

pub const STYLE: &str = "
.hz-status { display: flex; flex-direction: column; gap: calc(var(--u) * 1.5); width: 100%; height: 100%; overflow: hidden auto; font-size: calc(var(--u) * 5); line-height: 1.15; color: #e8ebf2; }
.hz-status > * { flex: none; }
.hz-status .table { display: grid; grid-template-columns: repeat(3, auto); justify-content: space-between; align-items: center; column-gap: calc(var(--u) * 3); row-gap: calc(var(--u) * 0.4); text-align: right; white-space: nowrap; }
.hz-status .label { text-align: left; color: #c5cad6; }
.hz-status .you { color: #ff4040; }
.hz-status .cpu { color: #4fc3ff; }
.hz-status .head { font-weight: 600; }
.hz-status button { min-height: calc(var(--u) * 10); box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--u) * 1.5); background: #1b202b; padding: 0 calc(var(--u) * 3); }
.hz-status button.lit { border-color: #ffd36b; }
.hz-status .low { color: #ff9b3d; }
";

pub const LOOK: &str = "
.look .hz-status .head { font-size: var(--gs-head); }
.look .hz-status .figure { color: var(--gs-figure); }
.look .hz-status .low { color: #ff9b3d; }
.look .hz-status .label, .look .hz-status .note { color: var(--gs-text); }
.look .hz-status button { background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .hz-status button.lit { color: var(--gs-figure); }
";

/// "INF, FWA" or, when it is most of them, "all but GRM".
fn listed(all: &[&str], can: &[&str]) -> String {
    let not: Vec<&str> = all.iter().filter(|n| !can.contains(n)).copied().collect();
    match (can.len(), not.len()) {
        (0, _) => "nothing".into(),
        (_, 0) => "all of them".into(),
        (can, few) if few < can => format!("all but {}", not.join(", ")),
        _ => can.join(", "),
    }
}

const ATTACK_HQ: i32 = 10;

/// What the other side's money pays for now: a unit with its cheapest order, and one sent at the player's HQ.
fn purse_lines(views: &HzViews) -> Vec<String> {
    let money = views.battle.sides.as_ref().map_or(0, |s| s[1].money);
    let name = |u: &'_ ShopItem| unit_short(u.r#type).unwrap_or("?");
    let all: Vec<&str> = views.shop.iter().map(name).collect();
    let least: Vec<&str> = views.shop.iter().filter(|u| u.least() <= money).map(name).collect();
    let attack = |u: &ShopItem| u.orders.iter().find(|o| o.order == ATTACK_HQ).map(|o| u.price + o.fee);
    let raiders: Vec<(&str, i32)> = views.shop.iter().filter_map(|u| Some((name(u), attack(u)?))).collect();
    let names = |most: i32| raiders.iter().filter(|r| r.1 <= most).map(|r| r.0).collect::<Vec<_>>();
    let mut lines = vec![format!("It can buy: {}.", listed(&all, &least)), format!("Sent at your HQ: {}.", listed(&names(i32::MAX), &names(money)))];
    lines.extend(views.computer.then(|| "When short, the computer gives itself money.".into()));
    lines
}

fn building(s: &SideView) -> String {
    match (&s.building, s.production) {
        (None, _) => "Nothing".into(),
        (Some(b), "ready") => format!("{} ready", b.r#type),
        (Some(b), "short") => format!("{}: short of money", b.r#type),
        (Some(b), _) if s.seconds > 0 => format!("{}, {}s", b.r#type, s.seconds),
        (Some(b), _) => b.r#type.clone(),
    }
}

/// What a line of the table shows for one side.
enum Figure {
    Says(String),
    /// A bar's fill and its maximum: under a quarter it is low.
    Of(i32, i32),
}

const ROWS: [(&str, fn(&SideView) -> Figure); 9] = [
    ("Mech", |s| Figure::Says(if s.destroyed { "Destroyed" } else if s.form == "robot" { "Robot" } else { "Jet" }.into())),
    ("Armour", |s| Figure::Of(s.armour, MAX_ARMOUR)),
    ("Energy", |s| Figure::Of(s.fuel, MAX_FUEL)),
    ("Ammo", |s| Figure::Of(s.ammo, MAX_AMMO)),
    ("Money", |s| Figure::Says(format!("{}G", s.money))),
    ("HQ", |s| Figure::Of(s.hq, MAX_HQ)),
    ("Bases", |s| Figure::Says(s.bases.to_string())),
    ("Units", |s| Figure::Says(s.units.to_string())),
    ("Building", |s| Figure::Says(building(s))),
];

pub fn status(p: &mut P, views: &HzViews) {
    p.el("div", &["hz-status"], |p| {
        let Some(sides) = &views.battle.sides else { return p.say("div", &["note"], "Shown during a battle.") };
        p.el("div", &["table"], |p| {
            p.el("div", &["label"], |p| p.button(&[when(views.purse, "lit")], Act::Do(Ask::Purse), |p| p.text("They can buy")));
            p.say("div", &["head you"], "You");
            p.say("div", &["head cpu"], "Other side");
            for (label, figure) in ROWS {
                p.say("div", &["label"], label);
                for s in sides {
                    match figure(s) {
                        Figure::Says(words) => p.say("div", &["figure"], &words),
                        Figure::Of(n, most) => p.say("div", &["figure", when(n * 4 < most, "low")], &format!("{n} / {most}")),
                    }
                }
            }
        });
        if views.battle.demo {
            p.say("div", &["note"], "The attract demo: Start ends it.");
        }
        match &views.battle.carried {
            Some(unit) => p.say("div", &["note"], &format!("Carrying: {} ({})", unit.r#type, unit.order)),
            None if views.purse => {}
            None => p.say("div", &["note"], "Carrying nothing."),
        }
        if views.purse {
            p.el("div", &["note"], |p| purse_lines(views).iter().for_each(|line| p.say("div", &[], line)));
        }
    });
}
