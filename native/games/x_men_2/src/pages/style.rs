// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look: plain, and in the yellow capitals of the game's text screens on black, without a frame. The bars stay
//! red and blue, as the game's own are.

pub const STYLE: &str = "
.xm { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); height: 100%; overflow: hidden; line-height: calc(var(--mm) * 6.4); font-size: calc(var(--mm) * 5); }
.xm h3 { margin: 0; font-size: calc(var(--mm) * 5.5); line-height: calc(var(--mm) * 7); font-weight: bold; }
.xm .who { color: #f0c040; font-weight: bold; }
.bar { display: flex; gap: calc(var(--mm) * 0.6); height: calc(var(--mm) * 4); }
.bar i { flex: 1; border-radius: calc(var(--mm) * 0.5); background: #3a2a2a; }
.bar i.on { background: #e04848; }
.bar.meter i.on { background: #4aa8f0; }
.xm .rows { display: grid; grid-template-columns: auto 1fr; column-gap: calc(var(--mm) * 3); align-content: start; }
.xm .rows span { color: #b8c0d0; white-space: nowrap; }
.xm .rows b { font-weight: bold; white-space: nowrap; }
.xm .rows b.bad { color: #e08a8a; }
.xm-foe { display: flex; flex-direction: column; gap: calc(var(--mm) * 0.8); padding-top: calc(var(--mm) * 1); }
.xm .xm-foe { font-size: calc(var(--mm) * 6); }
.xm-foe .line { display: flex; flex-wrap: wrap; justify-content: space-between; column-gap: calc(var(--mm) * 2); }
.xm-foe .left { display: flex; height: calc(var(--mm) * 4); background: #3a2a2a; }
.xm-foe .left i { background: #e04848; }
.xm-map { display: flex; flex-direction: column; height: 100%; }
.xm-map .caption, .xm-map .stats { flex: none; height: calc(var(--mm) * 7); font-size: calc(var(--mm) * 5); white-space: nowrap; }
.xm-map .caption { font-weight: bold; overflow: hidden; }
.xm-map .stats { display: flex; align-items: center; gap: calc(var(--mm) * 2); }
.xm-map .stats .bar { flex: 1; }
.xm-map .room { flex: 1; min-height: 0; font-family: plain; font-weight: bold; }
.xm-map .words { flex: none; font-size: calc(var(--mm) * 5); line-height: 1.15; }
.xm-map .taps { display: flex; gap: calc(var(--mm) * 2); padding-top: calc(var(--mm) * 1.2); }
.xm-tap { flex: 1; min-height: calc(var(--mm) * 12); box-sizing: border-box; font-size: calc(var(--mm) * 5.2); color: #f0c040; background: #1c1a10; border: 2px solid #f0c040; border-radius: 4px; white-space: nowrap; }
.xm-tap.on { color: #5dff8a; border-color: #5dff8a; }
.xm-key { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 0.4) calc(var(--mm) * 3); padding-top: calc(var(--mm) * 1); }
.xm-key .item { display: flex; white-space: nowrap; }
.xm-key b { min-width: 1.35em; margin-right: .35em; text-align: center; border-radius: 1em; color: #000000; background: #ffe25b; font-weight: bold; font-family: plain; }
.xm-key b.way { background: #5dff8a; }
.xm-key b.door, .xm-key b.lift, .xm-key b.arrival { background: #8adcff; }
.xm-key b.health { background: #ffffff; }
.xm-map .goal { padding-top: calc(var(--mm) * 0.8); }
.xm-table { height: 100%; }
.xm-moves { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); height: 100%; overflow: auto; font-size: calc(var(--mm) * 5); line-height: 1.12; }
.xm-moves .head { display: flex; justify-content: space-between; font-size: calc(var(--mm) * 5.5); font-weight: bold; }
.xm-moves .line { display: flex; justify-content: space-between; gap: calc(var(--mm) * 2); }
.xm-moves .press { color: #8adcff; }
.xm-empty { font-size: calc(var(--mm) * 5); line-height: 1.34; }
";

pub const LOOK: &str = "
.look .xm { line-height: 1.3; }
.look .xm h3, .look .xm-moves .head { font-size: var(--gs-head); }
.look .xm .who, .look .xm-moves .press { color: var(--gs-gold); }
.look .xm .rows span { color: var(--gs-text); }
.look .xm .rows b { font-size: var(--gs-large); }
.look .xm .rows b.bad { color: #ff6b5e; }
.look .bar i { border-radius: 0; }
.look .xm .xm-foe { font-size: var(--gs-large); }
.look .xm-tap { color: var(--gs-text); background: var(--gs-back); border: 2px solid var(--gs-gold); border-radius: 0; }
.look .xm-tap.on { color: #5dff8a; border-color: #5dff8a; }
.look .xm-key b { font-weight: bold; }
.themed .pp-nav .pp-name, .themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-body); border: 2px solid var(--gs-gold); frame: none; }
";
