// SPDX-License-Identifier: GPL-3.0-only
//! Shops: what the item at the counter would change, and everything each shop sells.

use super::deck::{button, deck, nav, pages, pair, photo, wallet};
use super::{step, Ask, Rows, Sight, P};
use crate::offer::{yen, Offer, Row, Tone};
use mdpages::ui::when;

fn row(p: &mut P, r: &Row, narrow: bool) {
    let same = r.word == "same";
    let tone = if same { "same" } else { r.tone.word() };
    let word = |p: &mut P| {
        p.el("div", &["word", tone], |p| {
            p.text(r.word);
            if r.tone != Tone::Plain {
                let down = r.tone == Tone::Bad;
                p.ornament(&["way"], move |pen| {
                    let (w, h, colour) = (pen.width, pen.height, pen.colour);
                    let (tip, foot) = if down { (h, 0.0) } else { (0.0, h) };
                    pen.polygon(&[[w / 2.0, tip], [w, foot], [0.0, foot]], colour);
                });
            }
        });
    };
    p.el("div", &["offer"], |p| {
        p.say("div", &["label"], &r.label);
        if narrow {
            word(p);
        }
        p.say("div", &[when(same, "same")], &r.now);
        p.say("div", &[tone], &r.after);
        if !narrow {
            word(p);
        }
    });
}

fn comparison(p: &mut P, s: Sight, offer: &Offer) {
    let narrow = s.narrow();
    p.el("div", &["person"], |p| {
        let counter = s.pages.counter.map(|c| [c.shop, c.section, c.row]);
        let drawn = s.pages.display.as_ref().filter(|d| d.item.is_some() && d.item == counter);
        photo(p, s, drawn.and_then(|d| d.image.as_ref()), 27.0);
        p.el("div", &["details"], |p| {
            p.say("div", &["title"], &offer.name);
            p.el("div", &["line"], |p| {
                p.el("div", &["asked"], |p| {
                    if let Some(price) = offer.price {
                        p.say("div", &["price"], &yen(price));
                    }
                    if !offer.buyer.is_empty() {
                        p.say("div", &[], &format!("for {}", offer.buyer));
                    }
                });
                match offer.price {
                    Some(price) => wallet(p, offer.held, price, "left"),
                    None => p.say("div", &["note"], &format!("{} held", yen(offer.held))),
                }
            });
        });
    });
    let answer = |p: &mut P| {
        p.el("div", &["glass answer", offer.tone.word()], |p| {
            p.say("div", &["title"], &offer.answer);
            p.say("div", &[], &offer.why);
        });
    };
    if narrow {
        answer(p);
    }
    if !offer.rows.is_empty() {
        p.el("div", &["table"], |p| {
            p.el("div", &["offer heads"], |p| {
                if !narrow {
                    p.say("div", &[], "");
                }
                offer.heads.iter().for_each(|head| p.say("div", &[], head));
                if !narrow {
                    p.say("div", &[], "");
                }
            });
            offer.rows.iter().for_each(|r| row(p, r, narrow));
        });
    }
    if !narrow {
        answer(p);
    }
}

pub fn shops<'a>(p: &mut P<'a>, s: Sight<'a>) {
    let reader = &s.pages.watched.view;
    let (shops, choice) = (&reader.shops, &s.pages.choice);
    let chosen = choice.shop.and_then(|n| shops.iter().position(|shop| shop.n == n));
    let at = chosen.or_else(|| shops.iter().position(|shop| shop.district == s.v.shops.here)).unwrap_or(0);
    let Some(shop) = shops.get(at) else { return };
    let offer = s.pages.offer.as_ref();
    let item = offer.filter(|_| !choice.all && s.pages.counter.is_some());
    deck(p, s, |p| {
        // A long table takes the room of the shop's name: the button below leads to every shop.
        if item.is_none_or(|item| item.rows.len() < 4 && !s.narrow()) {
            let other = |by| Ask::Shop(shops[step(at, by, shops.len())].n);
            nav(p, other(-1), other(1), |p| {
                p.say("div", &["title"], &shop.name);
                let district = reader.districts.get(shop.district as usize).map_or("", |d| d);
                p.say("div", &["tag"], &format!("{district}  {}/{}", at + 1, shops.len()));
            });
        }
        if let Some(item) = item {
            comparison(p, s, item);
            return button(p, &["wide"], Ask::Stock(true), "All stock and prices");
        }
        let n = if choice.section < shop.sections.len() { choice.section } else { 0 };
        if shop.sections.len() > 1 {
            p.el("div", &["selector"], |p| {
                for (i, section) in shop.sections.iter().enumerate() {
                    let title = section.title.split(" (").next().unwrap_or("").replace("Cyberdecks", "Decks");
                    button(p, &[when(i == n, "on")], Ask::Section(i), &title);
                }
            });
        }
        let Some(section) = shop.sections.get(n) else { return };
        let off = (s.v.shops.off * 100.0).round();
        let prices = if off > 0.0 { format!("Negotiation  −{off}%") } else { "List prices".into() };
        pair(p, ["price", &format!("{} held", yen(s.v.party[0].nuyen))], ["", &prices]);
        let programs = section.title.starts_with("Programs");
        if programs {
            p.say("div", &["tag"], "Program prices depend on level.");
        }
        let items = &section.items;
        let here = s.pages.counter.is_some_and(|c| c.shop == shop.n);
        let picked = offer.filter(|_| here).and_then(|offer| items.iter().position(|item| item.name == offer.item));
        // Units taken by the shop, its tabs, the money, the buttons below, and by one row on average.
        let notes = items.iter().filter(|item| !item.note.is_empty()).count() as f32 / items.len().max(1) as f32;
        let tabs = [0.0, 0.0, 14.0, 14.0].get(shop.sections.len()).unwrap_or(&27.0);
        let taken = 36.0 + tabs + if offer.is_some() { 14.0 } else { 0.0 } + if programs { 6.0 } else { 0.0 };
        let row = 8.0 + 6.0 * notes;
        let room = ((s.room.height / s.room.unit - taken) / row).floor() as usize;
        let most = if s.narrow() { 3 } else if s.low() { 5 } else { 7 };
        let count = [items.len(), room.clamp(2, most), picked.unwrap_or(0)];
        pages(p, s, Rows::Stock, count, "Stock", |p, n| {
            let item = &items[n];
            p.el("div", &["stock", when(picked == Some(n), "picked")], |p| {
                pair(p, ["", &item.name], ["price", &if item.price > 0 { yen(item.price) } else { String::new() }]);
                if !item.note.is_empty() {
                    p.say("div", &["tag"], &item.note);
                }
            });
        });
        if let Some(offer) = offer {
            button(p, &["wide"], Ask::Stock(false), &format!("Back to {}", offer.name));
        }
    });
}
