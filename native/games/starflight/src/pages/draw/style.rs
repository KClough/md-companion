// SPDX-License-Identifier: GPL-3.0-only
//! What the pages share: their styles, and the parts most of them have.
//!
//! Three sizes of letters: text (--t), headings (--th) and figures (--tf). In the game's look they are whole sizes of its own
//! letters. The row "Panel text size" adds to all of them; with the larger ones the least useful things give way.

use crate::pages::sight::{Sight, Size};
use crate::pages::Ask;
use mdpages::ui::{when, Colour, Own, Page};
use mdpages::{Act, Style};

const SHEET: &str = "
.sfx { --u: var(--mm); --up: 1; --wide: 1; --t: calc(var(--u) * 3.9 * var(--up)); --th: calc(var(--u) * 5 * var(--up)); --tf: calc(var(--u) * 6.4 * var(--up));
  --ink: #dfe4ec; --dimink: #9aa6bd; --place: #7fdcff; --lead: #ffc857; --ok: #6fe08a; --bad: #ff8b82; --edge: #2c3550; --card: #141b30; --blue: #2449c8; --rule: #232d55;
  position: relative; width: 100%; height: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: calc(var(--u) * 2); overflow: hidden; background: #000000; color: var(--ink);
  font-size: var(--t); line-height: 1.15; }
.sfx.medium { --up: 1.25; --wide: 1.3; }
.sfx.large { --up: 1.5; --wide: 1.6; }
.sfx * { box-sizing: border-box; }
.sfx .h { font-size: var(--th); }
.sfx .f { font-size: var(--tf); line-height: 1; }
.sfx b { font-weight: 600; }
.sfx .dim, .sfx .label { color: var(--dimink); }
.sfx .place { color: var(--place); }
.sfx .lead { color: var(--lead); }
.sfx .ok { color: var(--ok); }
.sfx .bad { color: var(--bad); }
.sfx .orbited { color: #d9c2ff; }
.sfx .faint { opacity: 0.42; }
.sfx .grow { flex: 1 1 auto; min-width: 0; }
.sfx .cut { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.sfx .row { display: flex; align-items: center; gap: calc(var(--u) * 2); min-width: 0; }
.sfx .row > * { display: block; }
.sfx .row > .row, .sfx .row > .stack { display: flex; }
.sfx .row.wrap { flex-wrap: wrap; }
.sfx .label { flex: none; }
.sfx .label.row { padding: 0 calc(var(--u) * 3); }
.sfx .none { display: none; }

.sfx .head { flex: none; display: flex; align-items: center; gap: calc(var(--u) * 1.5); min-height: calc(var(--u) * 10); padding: calc(var(--u) * 1) calc(var(--u) * 1.5); white-space: nowrap;
  background: #6d6d6d; border-bottom: calc(var(--u) * 0.6) solid #444444; }
.sfx .head > * { display: block; }
.sfx .lcd { min-width: 0; padding: calc(var(--u) * 0.9) calc(var(--u) * 2); background: var(--blue); color: #ffffff; border: calc(var(--u) * 0.35) solid #3a3a3a; }
.sfx .lcd.say { background: #000000; color: var(--lead); white-space: normal; }
.sfx .lcd.warn { background: #a01414; }
.sfx .plate { color: #000000; padding: 0 calc(var(--u) * 0.5); }
.sfx .lamp { flex: none; width: calc(var(--u) * 3); height: calc(var(--u) * 3); margin-left: calc(var(--u) * 1.5); }
.sfx .head .b { display: flex; min-height: calc(var(--u) * 10); }

.sfx .b { display: flex; flex-direction: row; align-items: center; justify-content: center; gap: calc(var(--u) * 1.5); min-height: calc(var(--u) * 12); min-width: calc(var(--u) * 12);
  padding: 0 calc(var(--u) * 3); border: 2px solid var(--edge); border-radius: calc(var(--u) * 1.2); background: var(--card); color: var(--ink); white-space: nowrap; }
.sfx .b.go, .sfx .tabs .b, .sfx .b.big { font-size: var(--th); }
.sfx .b.go { background: var(--blue); border-color: #6d8cff; color: #ffffff; }
.sfx .b.on { border-color: var(--place); color: var(--place); }
.sfx .b.off { opacity: 0.45; }
.sfx .acts { flex: none; gap: calc(var(--u) * 2); }
.sfx .acts > .b { display: flex; flex: 1 1 0; min-width: 0; padding: 0 calc(var(--u) * 1.5); }
.sfx .acts > .b.grow { flex: 1 1 0; }
.sfx .acts.fit > .b { flex: 1 1 auto; }
.sfx .side > .b, .sfx .scroll > .b { flex: none; width: 100%; }
.sfx .card { display: flex; flex-direction: column; gap: calc(var(--u) * 1); width: 100%; min-width: 0; padding: calc(var(--u) * 2) calc(var(--u) * 3);
  border: none; border-radius: calc(var(--u) * 0.6); background: var(--card); color: var(--ink); text-align: left; justify-content: start; }
.sfx .card > span, .sfx .card > b, .sfx .side > b { display: block; }
.sfx button.card { min-height: calc(var(--u) * 12); }
.sfx .card.row { flex-direction: row; align-items: center; }
.sfx .card > .row, .sfx .card > span.row { display: flex; }
.sfx .card > .stack, .sfx .card > span.stack { display: flex; }
.sfx .num { flex: none; width: calc(var(--u) * 13 * var(--wide)); text-align: right; }

.sfx .tiles { flex: 1 1 0; min-height: 0; overflow-y: auto; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: calc(var(--u) * 1.4); align-content: start; }
.sfx .tile.port { grid-column: 1 / 3; }
.sfx .tile { flex-direction: row; align-items: center; gap: calc(var(--u) * 2.5); padding: calc(var(--u) * 1.2) calc(var(--u) * 2); }

.sfx .ores { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: calc(var(--u) * 2); }
.sfx .ore { position: relative; justify-content: center; gap: calc(var(--u) * 0.3); padding: calc(var(--u) * 0.8) calc(var(--u) * 1.5) calc(var(--u) * 0.8) calc(var(--u) * 3.2); }
.sfx .strip { position: absolute; left: 0; top: 0; bottom: 0; width: calc(var(--u) * 1.2); }

.sfx .card.mid { align-items: center; justify-content: center; text-align: center; padding: calc(var(--u) * 2) calc(var(--u) * 1); }
.sfx .chip { flex: none; width: calc(var(--u) * 3.4); height: calc(var(--u) * 3.4); }
.sfx .pic { flex: none; }
.sfx .bar { display: block; width: 100%; height: calc(var(--u) * 1.6); background: rgba(160, 176, 255, 0.16); overflow: hidden; }
.sfx .bar > i { display: block; height: 100%; background: var(--ok); }
.sfx .bar.fair > i, .sfx .bar.minerals > i { background: var(--lead); }
.sfx .bar.bad > i, .sfx .bar.foe > i { background: var(--bad); }
.sfx .bar.plain > i { background: var(--place); }
.sfx .crates { display: flex; width: 100%; }
.sfx .date { white-space: nowrap; }
.sfx .dot { flex: none; width: calc(var(--u) * 2.4); height: calc(var(--u) * 2.4); }
.sfx .fuelbar { width: 100%; height: calc(var(--u) * 3.6); }
.sfx .needle { flex: none; width: calc(var(--u) * 6.5); height: calc(var(--u) * 6.5); }

.sfx .scroll { flex: 1 1 0; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; }
.sfx .scroll > b, .sfx .scroll > span { display: block; }
.sfx .scroll.gap { gap: calc(var(--u) * 2); }
.sfx .scroll.gap.tight { gap: calc(var(--u) * 1.5); }
.sfx .scroll > * { flex: none; }

.sfx .split { flex: 1 1 0; min-height: 0; display: flex; gap: calc(var(--u) * 2.5); }
.sfx .split > .frame { flex: 1.3 1 0; }
.sfx .split.even > .frame, .sfx .split.even > .side { flex: 1 1 0; }
.sfx .split > .side { flex: 1 1 0; }
.sfx.tall .split { flex-direction: column; }
.sfx.tall .split > .frame { flex: 1.5 1 0; }
.sfx .frame { position: relative; display: flex; min-width: 0; min-height: 0; padding: calc(var(--u) * 0.35); border-radius: calc(var(--u) * 2.2); background: #3434d8; }
.sfx .stage { position: relative; flex: 1 1 0; min-width: 0; min-height: 0; display: flex; overflow: hidden; border: calc(var(--u) * 0.8) solid #7a7a7a; border-radius: calc(var(--u) * 2); background: #000000; }
.sfx .own { flex: 1 1 0; }
.sfx .side { display: flex; flex-direction: column; gap: calc(var(--u) * 2); min-width: 0; min-height: 0; }
.sfx .spot { position: absolute; left: calc(var(--u) * 1.5); top: calc(var(--u) * 1.5); padding: calc(var(--u) * 0.8) calc(var(--u) * 1.6); background: rgba(0, 0, 0, 0.72); }
.sfx .spot.facts { right: calc(var(--u) * 1.5); align-items: start; }
.sfx .hangar .spot { background: none; }
.sfx .spot.low { top: auto; bottom: calc(var(--u) * 1.5); }

.sfx .two-up, .sfx .three { display: grid; gap: calc(var(--u) * 2); }
.sfx .card.two-up, .sfx .card.three { align-items: end; }
.sfx .fig { display: flex; flex-direction: column; align-items: center; gap: calc(var(--u) * 1.2); min-width: 0; }
.sfx .fig > * { display: block; }
.sfx .gauge { display: flex; flex-direction: column; gap: calc(var(--u) * 1); }
.sfx .stack { display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); min-width: 0; }
.sfx .stack > * { display: block; }
.sfx .stack > .row { display: flex; }
.sfx .two-up { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
.sfx .three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.sfx .facts { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: calc(var(--u) * 1) calc(var(--u) * 3); align-items: baseline; }
.sfx .facts > * { display: block; }
.sfx .two { line-clamp: 2; overflow: hidden; }

.sfx .window { flex: 1 1 0; display: flex; min-height: calc(var(--u) * 12); }
.sfx.tall .window { flex: none; height: calc(var(--u) * 34); }
.sfx .stations { flex: none; display: flex; flex-direction: column; gap: calc(var(--u) * 0.7); max-height: 86%; overflow-y: auto; }
.sfx .station { flex: none; display: flex; align-items: center; gap: calc(var(--u) * 2.5); min-width: 0; padding: calc(var(--u) * 0.4) calc(var(--u) * 0.6) calc(var(--u) * 0.4) calc(var(--u) * 2); background: var(--card); }
.sfx .station .who { flex: 0 0 31%; }
.sfx .station .orders { flex: 1 1 0; }
.sfx.tall .station { flex-direction: column; align-items: stretch; gap: calc(var(--u) * 1); padding: calc(var(--u) * 1.2) calc(var(--u) * 1.5); }
.sfx.tall .station .who, .sfx.tall .station .orders { flex: none; }
.sfx .who { display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); min-width: 0; }
.sfx .who > b { display: block; }
.sfx .orders { display: flex; flex-wrap: wrap; gap: calc(var(--u) * 1); }
.sfx .orders .b { flex: 1 1 auto; padding: 0 calc(var(--u) * 1); }
.sfx .foot { flex: none; }
.sfx .doors { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; gap: calc(var(--u) * 2); }
.sfx .doorrow { flex: 1 1 0; min-height: 0; display: flex; gap: calc(var(--u) * 2); }
.sfx button.door { flex: 1 1 0; align-items: center; justify-content: space-around; text-align: center; gap: calc(var(--u) * 1.5); padding: calc(var(--u) * 1.5) calc(var(--u) * 1); }
.sfx button.door.dock { flex: 2 1 0; }
.sfx .sign { display: flex; flex-direction: column; gap: calc(var(--u) * 1); }
.sfx .card > .sign { display: flex; }
.sfx .sign > * { display: block; }

.sfx .goal p, .sfx .msg p { line-height: 1.35; }
.sfx .b.inline { display: inline; min-height: 0; min-width: 0; padding: 0; border: none; background: none; color: var(--place); text-decoration: underline dotted; }
.sfx .card .acts { margin-top: calc(var(--u) * 1); }
.sfx .globes { gap: calc(var(--u) * 0.4); }
.sfx .globes.roomy { gap: calc(var(--u) * 3); align-items: end; }
.sfx .globes.roomy > .fig { display: flex; }
.sfx .elements { display: grid; gap: calc(var(--u) * 0.8) calc(var(--u) * 5); }
.sfx .elements.c1 { grid-template-columns: minmax(0, 1fr); }
.sfx .elements.c2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.sfx .elements.c3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }

.sfx .hangar, .sfx .radar { flex: 1 1 0; min-height: 40%; }
.sfx .column { flex: 1 1 0; display: flex; flex-direction: column; gap: calc(var(--u) * 2); min-width: 0; min-height: 0; }
.sfx .split > .column { flex: 1.3 1 0; }
.sfx .systems { flex: none; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: calc(var(--u) * 1.5) calc(var(--u) * 3); }
.sfx .systems.one { grid-template-columns: minmax(0, 1fr); }
.sfx .systems > div { display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); }
.sfx .spec { gap: calc(var(--u) * 0.7) calc(var(--u) * 3); }
.sfx .spec > .row { line-height: 1.1; flex-wrap: wrap; row-gap: 0; }
.sfx .spec > .row > .grow { min-width: auto; white-space: nowrap; }
.sfx .spec > .row > b { margin-left: auto; }
.sfx .goods { display: grid; grid-template-columns: minmax(0, 1fr) calc(var(--u) * 12 * var(--wide)) calc(var(--u) * 18 * var(--wide)); align-items: center; gap: calc(var(--u) * 2); }
.sfx .goods > * { display: block; }
.sfx .goods > .row { display: flex; }
.sfx .goods > .r { text-align: right; }
.sfx .goods.label { padding: 0 calc(var(--u) * 3); }
.sfx .ruled > .row { padding: calc(var(--u) * 1.4) calc(var(--u) * 1); border-bottom: 1px solid var(--rule); }
.sfx .ruled .num { width: calc(var(--u) * 14 * var(--wide)); }
.sfx .man { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 0.7fr) minmax(0, 2.6fr); align-items: center; gap: calc(var(--u) * 4); padding: calc(var(--u) * 1) calc(var(--u) * 3); }
.sfx .man > * { display: block; }
.sfx .man > .stack { display: flex; }
.sfx .man > .skills { display: grid; }
.sfx .man.label { flex: none; padding-top: 0; padding-bottom: 0; }
.sfx .crew > .card { flex: 1 1 0; min-height: calc(var(--u) * 11.5); max-height: calc(var(--u) * 17); padding-top: 0; padding-bottom: 0; }
.sfx.tall .man { grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); row-gap: calc(var(--u) * 1); }
.sfx.tall .man .skills { grid-column: 1 / 3; }
.sfx .skills { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: calc(var(--u) * 1); text-align: center; }
.sfx .skills > * { display: block; }

.sfx .cmp { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr) calc(var(--u) * 4.5) minmax(0, 1.05fr) calc(var(--u) * 5); align-items: center; gap: calc(var(--u) * 1.5);
  padding: calc(var(--u) * 0.5) calc(var(--u) * 2); border-bottom: 1px solid var(--rule); }
.sfx .cmp > * { display: block; min-width: 0; }
.sfx .cmp > b { white-space: nowrap; }
.sfx .cmp.label { align-items: end; }
.sfx .more { padding: calc(var(--u) * 1.6) calc(var(--u) * 2) 0; color: var(--dimink); }
.sfx .more.towards { color: var(--lead); }
.sfx .cmp.on { background: var(--card); }
.sfx .cmp .to { height: calc(var(--u) * 3); }
.sfx .cmp .mark { width: calc(var(--u) * 4.4); height: calc(var(--u) * 3.4); margin-left: auto; }
.sfx .offer { flex: none; }
.sfx .verdict, .sfx .gun { position: relative; }
.sfx .verdict { flex: none; min-height: 0; }
.sfx .rim { position: absolute; left: 0; top: 0; bottom: 0; width: calc(var(--u) * 0.8); }
.sfx .choose { flex-wrap: wrap; }
.sfx .choose > .b { flex: 1 1 auto; min-width: auto; }
.sfx .step { width: calc(var(--u) * 3.6); height: calc(var(--u) * 4.4); }
.sfx .flag { width: calc(var(--u) * 3.6); height: calc(var(--u) * 4); }
.sfx .count { flex: none; align-self: center; white-space: nowrap; }

.sfx.big .card.three, .sfx.big .card .three { grid-template-columns: minmax(0, 1fr); gap: calc(var(--u) * 0.8); }
.sfx.big .three .fig { flex-direction: row-reverse; justify-content: space-between; }
.sfx.big .acts { flex-wrap: wrap; gap: calc(var(--u) * 1); }
.sfx.big .acts > .b { flex: 1 1 auto; min-width: auto; }
.sfx.big .card.gauges { grid-template-columns: minmax(0, 1fr); gap: calc(var(--u) * 1); }
.sfx.big .sign > .dim { display: none; }
.sfx.big .ores { grid-template-columns: minmax(0, 1fr); }
.sfx.big .ore { flex-direction: row; justify-content: space-between; align-items: center; min-height: calc(var(--u) * 10); }
.sfx.big .crew > .card { flex: none; max-height: none; padding: calc(var(--u) * 1.5) calc(var(--u) * 3); }
.sfx.big .man { grid-template-columns: minmax(0, 1fr) minmax(0, 0.47fr); row-gap: calc(var(--u) * 1); }
.sfx.big .man .skills { grid-column: 1 / 3; }
.sfx.big .split > .frame, .sfx.big .split > .column { flex: 1 1 0; }
.sfx.big .split > .side { flex: 1.15 1 0; }
.sfx.big .hangar .spot .dim { display: none; }
.sfx.big .seg { flex-wrap: nowrap; }
.sfx.big .seg > .b.on { display: none; }
.sfx.big .goods.label { display: none; }
.sfx.big .card.goods { grid-template-columns: minmax(0, 1fr) auto; row-gap: calc(var(--u) * 0.6); }
.sfx.big .card.goods > .row { grid-column: 1 / 3; }
.sfx.big .card.goods > .held { text-align: left; }
.sfx.big .stations { flex: 1 1 0; max-height: none; gap: calc(var(--u) * 1.2); }
.sfx.big .station { flex: 1 0 auto; }
.sfx.big .station .who { flex: 0 0 36%; }
.sfx.large .station { flex-direction: column; align-items: stretch; }
.sfx.large .station .who, .sfx.large .station .orders { flex: none; }
.sfx.big .cmp { padding-top: calc(var(--u) * 0.3); padding-bottom: calc(var(--u) * 0.3); }
.sfx.large .cmp { grid-template-columns: minmax(0, 1.55fr) minmax(0, 0.9fr) calc(var(--u) * 4.5) minmax(0, 0.95fr) calc(var(--u) * 5); }
.sfx.big .offer, .sfx.big .verdict { padding-top: calc(var(--u) * 1.2); padding-bottom: calc(var(--u) * 1.2); }
.sfx.large .gun > .dim { display: none; }
.sfx.short .offer, .sfx.short .verdict { --th: var(--t); padding: calc(var(--u) * 1) calc(var(--u) * 2); }
.sfx.short .choose > .b { padding: 0 calc(var(--u) * 1); min-width: calc(var(--u) * 7); }

.sfx.narrow { --th: var(--t); --tf: var(--t); }
.sfx.narrow .split { flex-direction: column; }
.sfx.narrow .split > .frame, .sfx.narrow .split > .column, .sfx.narrow .split > .side { flex: 1 1 0; }
.sfx.narrow .acts { flex-wrap: wrap; }
.sfx.narrow .acts > .b { flex: 1 1 auto; min-width: auto; }
.sfx.narrow .head .lcd.grow { white-space: normal; }
";

/// The game's own letters and frames. The one main button of a page is the blue of the game's boxes.
const LOOK: &str = "
.look .sfx { --sf-up: 0; --sf-up-h: 0; --t: calc(var(--gs-step) * (var(--gs-kb) + var(--sf-up))); --th: calc(var(--gs-step) * (var(--gs-kh) + var(--sf-up-h)));
  --tf: calc(var(--gs-step) * (var(--gs-kh) + 1 + var(--sf-up-h))); --ink: var(--gs-text); --edge: var(--gs-light); --card: rgba(52, 64, 214, 0.26); --blue: var(--gs-box, #2449c8);
  font-size: var(--t); line-height: 1.25; }
.look .sfx.medium { --sf-up: 1; --sf-up-h: 0; }
.look .sfx.large { --sf-up: 2; --sf-up-h: 1; }
.look .sfx * { font-size: var(--t); }
.look .sfx .h, .look .sfx .h *, .look .sfx .b.go, .look .sfx .b.go *, .look .sfx .tabs .b, .look .sfx .tabs .b *, .look .sfx .b.big, .look .sfx .b.big * { font-size: var(--th); }
.look .sfx .f { font-size: var(--tf); }
.look .sfx .b { background: none; border: none; border-radius: 0; frame: var(--gs-button-fw); }
.look .sfx .b.go { frame: none; background: var(--blue); border: 2px solid var(--gs-light); color: #ffffff; }
.look .sfx .b.on { color: var(--place); }
.look .sfx .b.inline { frame: none; }
";

pub const STYLE: Style = Style { sheets: &[SHEET], letters: [3.9, 5.0], look: &[LOOK] };

/// A page being laid out.
pub type P<'a> = Page<'a, Act<Ask>>;

/// Pixels to one of the smaller screen of a Retroid Pocket Duo, which the drawings are measured in.
pub fn dot(s: &Sight) -> f32 {
    s.room.unit / 8.13
}

/// The whole number of pixels to a dot of a picture `high` dots tall that keeps it within so many layout units.
pub fn whole(s: &Sight, units: f32, high: f32) -> f32 {
    (units * s.room.unit / high).floor().max(1.0)
}

/// A button. While `off` says why it cannot be used, a tap only says that.
pub fn button(p: &mut P, names: &[&str], off: &'static str, ask: Ask, inside: impl FnOnce(&mut P)) {
    let names: Vec<&str> = ["b"].into_iter().chain(names.iter().copied()).chain([when(!off.is_empty(), "off")]).collect();
    p.button(&names, Act::Do(if off.is_empty() { ask } else { Ask::Why(off) }), inside);
}

pub fn press(p: &mut P, names: &[&str], ask: Ask, words: &str) {
    button(p, names, "", ask, |p| p.text(words));
}

/// A row of tabs with the one on show marked.
pub fn tabs<const N: usize>(p: &mut P, all: [(String, bool, Ask); N]) {
    p.el("div", &["row acts tabs"], |p| {
        for (words, on, ask) in all {
            press(p, &["grow", when(on, "on")], ask, &words);
        }
    });
}

pub fn chip(p: &mut P, colour: Colour) {
    p.ornament(&["chip"], move |pen| pen.circle(pen.width / 2.0, pen.height / 2.0, pen.width / 2.0, 0.0, colour));
}

/// A box of one colour, of a size its style gives.
pub fn patch(p: &mut P, name: &str, colour: Colour) {
    p.ornament(&[name], move |pen| pen.fill(0.0, 0.0, pen.width, pen.height, colour));
}

/// A bar of so many per cent: red under `low`, amber under `fair`.
pub fn bar(p: &mut P, share: f64, low: f64, fair: f64) {
    level(p, share, if share < low { "bad" } else { when(share < fair, "fair") });
}

pub fn level(p: &mut P, share: f64, name: &str) {
    p.el("span", &["bar", name], |p| p.sized("i", &[], Own::percent(share.clamp(0.0, 100.0) as f32), |_| {}));
}

/// A picture made for the pages, `k` pixels to each of its dots, or its place while there is none.
pub fn pic(p: &mut P, s: &Sight, name: &str, [w, h]: [f32; 2], k: f32, names: &[&str]) {
    // The console's pixels are wider than high, and its globes are round with them.
    let wide = if name.starts_with("globe") { super::pictures::PIXEL } else { 1.0 };
    let names: Vec<&str> = ["pic"].into_iter().chain(names.iter().copied()).collect();
    match s.room.picture(name) {
        Some(picture) => p.picture(&names, picture, w * k * wide, h * k),
        None => p.sized("div", &names, Own { width: Some(w * k * wide), height: Some(h * k), ..Own::default() }, |_| {}),
    }
}

/// The classes of the whole page.
pub fn names(s: &Sight) -> [&'static str; 6] {
    let (w, h) = (s.room.width, s.room.height);
    let size = match s.options.size {
        Size::Compact => "",
        Size::Medium => "medium",
        Size::Large => "large",
    };
    [
        "sfx",
        size,
        when(s.options.size > Size::Compact, "big"),
        when(h > w * 1.1, "tall"),
        when(h < 90.0 * s.room.unit, "short"),
        when(s.room.units() < 120.0, "narrow"),
    ]
}

pub fn is_big(s: &Sight) -> bool {
    s.options.size > Size::Compact
}
