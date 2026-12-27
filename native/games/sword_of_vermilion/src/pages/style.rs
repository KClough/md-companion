// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look: white letters on black, the game's blue behind the hint, gold for headings. Nothing is small or grey.

use mdpages::ui::Colour;

/// The size of plain letters and of headings, in layout units.
pub const BODY: f32 = 5.2;
pub const HEAD: f32 = 6.4;

pub const GOLD: Colour = [0xff, 0xd7, 0x6a, 255];
pub const SKY: Colour = [0x8f, 0xd0, 0xff, 255];

pub const STYLE: &str = "
.sov { height: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); overflow: hidden; font-size: calc(var(--mm) * 4.9); line-height: 1.15; color: #dfe4ec; }
.sov > * { flex: none; }
.sov > .words { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: calc(var(--mm) * 0.9); }
.words > * { flex: none; }
.sov .title { font-size: calc(var(--mm) * 6); color: #f2f4f8; }
.gold { color: #ffd76a; }
.sky { color: #8fd0ff; }
.loss, .bad { color: #ffaaa5; }
.gain { color: #8be9a0; }
.how { padding-left: calc(var(--mm) * 3.4); }
.bar { display: flex; flex-wrap: wrap; align-items: center; gap: calc(var(--mm) * 1.5); }
.sov button { min-height: calc(var(--mm) * 12); min-width: calc(var(--mm) * 12); box-sizing: border-box; border: 2px solid #333a4a; background: #1b202b; color: #dfe4ec; padding: 0 calc(var(--mm) * 2); align-items: center; justify-content: center; }
.sov button.on { border-color: #f2d488; color: #ffd76a; }
.sov .track { flex-direction: row; gap: calc(var(--mm) * 1.4); }
.check { flex: none; display: flex; align-items: center; justify-content: center; width: calc(var(--mm) * 5); height: calc(var(--mm) * 5); box-sizing: border-box; border: 2px solid #dfe4ec; }
.check .sign { width: calc(var(--mm) * 3.6); height: calc(var(--mm) * 3.6); }
.sov > .stage { flex: 1; min-height: 0; display: flex; gap: calc(var(--mm) * 2.6); }
.land { flex: 1; min-width: 0; height: 100%; }
.signs { flex: none; height: 100%; }
.signs canvas, .inset canvas { display: block; width: 100%; height: 100%; }
.table { flex: 1; min-height: 0; width: 100%; }
.hint { background: #000066; color: #f2f4f8; padding: 0.2em 0.4em; }
.columns { display: grid; grid-template-columns: 13fr 7fr; gap: calc(var(--mm) * 3); align-items: start; }
.columns.narrow { grid-template-columns: 1fr; }
.rows { display: grid; grid-template-columns: auto 1fr; column-gap: calc(var(--mm) * 3); }
.rows b { min-width: 0; }
.inventory { min-width: 0; }
.halves { display: grid; grid-template-columns: 1fr 1fr; column-gap: calc(var(--mm) * 4); }
.foe { display: flex; align-items: center; gap: calc(var(--mm) * 2); }
.strength { flex: 1; height: calc(var(--mm) * 3.7); }
.spells { display: grid; grid-template-columns: 25fr 19fr 38fr 18fr; }
.foes { display: grid; grid-template-columns: 1fr auto auto auto auto auto; column-gap: calc(var(--mm) * 4); text-align: right; }
.foes .name { text-align: left; }
.journey .gauge { font-size: calc(var(--mm) * 4.9); }
.journey .track { width: 100%; height: calc(var(--mm) * 1.6); }
";

pub const LOOK: &str = "
.look .sov { color: var(--gs-text); font-size: var(--gs-body); }
.look .sov .title { font-size: var(--gs-head); color: var(--gs-text); }
.look .sov button { background: var(--gs-back); color: var(--gs-text); border-color: transparent; frame: var(--gs-button-fw); }
.look .sov button.on { color: #ffd76a; }
.look .hint { background: var(--gs-window); color: var(--gs-text); }
.look .check { border-color: var(--gs-text); }
";
