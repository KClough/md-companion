// SPDX-License-Identifier: GPL-3.0-only
//! What the pages are given: the squad, the market, the season, the next match, the match and the choice at hand.

use crate::compare::{foe_figures, gym_compare, market_compare, squad_figures, Compare};
use crate::facts::*;
use crate::rules::{gym_limit, prices, worth};
use crate::screen::{self, Screen};
use shared::{Bytes, View};

#[derive(Clone, Debug, PartialEq)]
pub struct SquadMan {
    pub name: String,
    pub figures: Vec<i32>,
    pub own: Option<Vec<i32>>,
    pub worth: i32,
    /// What each figure can still be trained to.
    pub limit: i32,
}
say::fields!(SquadMan { name, figures, own, worth, limit });

#[derive(Clone, Debug, PartialEq)]
pub struct MarketMan {
    pub name: String,
    pub figures: Vec<i32>,
    pub own: Option<Vec<i32>>,
    pub group: i32,
    pub here: bool,
    pub worth: i32,
    pub limit: i32,
}
say::fields!(MarketMan { name, figures, own, group, here, worth, limit });

/// The two sides of the next match, the player's first.
#[derive(Clone, Debug, PartialEq)]
pub struct Next {
    pub rival: Club,
    pub mine: Vec<i32>,
    pub theirs: Vec<i32>,
}
say::fields!(Next { rival, mine, theirs });

#[derive(Clone, Default)]
pub struct Seen {
    pub known: bool,
    pub screen: &'static str,
    pub squad: Option<Vec<SquadMan>>,
    /// The line of three the manager's page points at.
    pub row: i32,
    pub market: Vec<MarketMan>,
    pub money: Option<Money>,
    /// The player's own division, first to last; None outside the league.
    pub division: Option<Vec<Club>>,
    pub next: Option<Next>,
    pub r#match: Option<Match>,
    pub compare: Option<Compare>,
}
say::fields!(Seen { known, screen, squad, row, market, money, division, next, r#match, compare });

/// The page that suits the screen, or None to leave the one on show.
pub fn page_for(seen: &Seen) -> Option<&'static str> {
    match seen.screen {
        "match" => Some("match"),
        "manager" => Some("squad"),
        "fixture" => Some("next"),
        "table" if seen.division.is_some() => Some("season"),
        _ => None,
    }
}

#[derive(Default)]
pub struct Reader {
    known: Option<bool>,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let known = *self.known.get_or_insert_with(|| known_cartridge(rom));
        let at = screen::standing();
        let mut seen = Seen { known, screen: at.name(), ..Seen::default() };
        let squad = if known { read_squad(ram, rom, SQUAD_ROM) } else { None };
        let Some(squad) = squad else { return seen };
        let price = prices(rom);
        let limit = gym_limit(&squad, ram);
        seen.division = read_division(ram);
        // While the week's other matches are worked out the fixture in memory is another pair's.
        let rival = if at == Screen::Table { None } else { read_rival(ram) };
        seen.next = rival.map(|rival| {
            let theirs = foe_figures(&rival.groups);
            Next { rival, mine: squad_figures(&squad), theirs }
        });
        seen.market = read_market(ram, rom)
            .into_iter()
            .filter(|s| s.here)
            .map(|s| {
                let worth = worth(&s.man, &price, ram);
                let Man { name, figures, own } = s.man;
                MarketMan { name, figures, own, group: s.group, here: s.here, worth, limit }
            })
            .collect();
        seen.squad = Some(
            squad
                .into_iter()
                .map(|m| {
                    let worth = worth(&m, &price, ram);
                    SquadMan { name: m.name, figures: m.figures, own: m.own, worth, limit }
                })
                .collect(),
        );
        seen.row = ram.u16(ROW);
        seen.money = Some(read_money(ram));
        seen.r#match = (at == Screen::Match).then(|| read_match(ram));
        seen.compare = match at {
            Screen::Gym => gym_compare(ram, rom),
            Screen::Market => market_compare(ram, rom),
            _ => None,
        };
        seen
    }
}
