// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look: a blue terminal, and in the game's own look the green letters, metal frames and colours of its
//! character screen. Headings and figures are white, money and what is chosen amber, labels steel, what is wrong red.

/// The size of plain letters and of headings, in layout units.
pub const BODY: f32 = 5.0;
pub const HEAD: f32 = 6.2;

pub const STYLE: &str = "
.deck { height: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.6); overflow: auto; font-size: calc(var(--mm) * 4.6); line-height: 1.16; color: #c8dfed; }
.deck > * { flex: none; }
.deck button, .goals button, .map button { min-height: calc(var(--mm) * 12); min-width: calc(var(--mm) * 12); box-sizing: border-box; background: #101e2c; color: #c8dfed; border: 1px solid #6391ad; border-radius: 0; padding: calc(var(--mm) * 0.8) calc(var(--mm) * 1.6); line-height: 1.1; align-items: center; justify-content: center; }
.deck button.on, .goals button.on { color: #ffd46c; border-color: #ffd46c; }
.title { font-size: calc(var(--mm) * 5.4); line-height: 1.13; color: #eff6ff; }
.tag, .deck .same { color: #80abc7; }
.price, .nuyen { color: #ffd46c; }
.note { color: #eff6ff; line-height: 1.26; }
.num { color: #eff6ff; }
.danger { color: #ff8680; }
.paid { color: #7fd18c; }
.karma { color: #c39af2; }
.body { color: #6adb8b; }
.mind { color: #89bbff; }
.line { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: calc(var(--mm) * 1.2); }
.line .words { flex: 1; min-width: 0; }
.banner { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: calc(var(--mm) * 1.4); border-bottom: 2px solid #80abc7; padding-bottom: calc(var(--mm) * 1.2); }
.glass { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.05); background: #102332; padding: calc(var(--mm) * 1.8); border-left: calc(var(--mm) * 0.65) solid #ffd46c; }
.nav { display: flex; align-items: center; gap: calc(var(--mm) * 1.4); }
.nav .middle { flex: 1; min-width: 0; text-align: center; }
.nav button { flex: none; }
.point { width: calc(var(--mm) * 2.6); height: calc(var(--mm) * 4.4); }
.selector { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 1.5); }
.selector button { flex: auto; }
.person { display: flex; align-items: center; gap: calc(var(--mm) * 2.6); padding: calc(var(--mm) * 1.6) 0; border-top: 1px solid #80abc7; }
.person .details { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.05); }
.photo { flex: none; border: 1px solid #80abc7; }
.vital { display: flex; align-items: center; gap: calc(var(--mm) * 1.4); }
.vital .name { width: calc(var(--mm) * 24); }
.vital .meter { flex: 1; height: calc(var(--mm) * 3.7); }
.vital .num { width: calc(var(--mm) * 16); text-align: right; }
.stats { display: grid; grid-template-columns: 1fr 1fr; column-gap: calc(var(--mm) * 4); row-gap: calc(var(--mm) * 0.5); }
.stats .line { border-bottom: 1px solid #2b414e; padding: calc(var(--mm) * 0.35) 0; }
.rows { display: flex; flex-direction: column; gap: calc(var(--mm) * 0.9); }
.place { padding-left: calc(var(--mm) * 2); }
.entry { border-top: 1px solid #324655; padding: calc(var(--mm) * 0.8) 0; }
.chart { width: 100%; height: calc(var(--mm) * 24); background: #0b0d12; }
.deck .wide { width: 100%; }
.stock { border-bottom: 1px solid #324655; padding: calc(var(--mm) * 0.5) 0; }
.stock.picked { border-left: calc(var(--mm) * 0.65) solid #ffd46c; padding-left: calc(var(--mm) * 1); }
.asked { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 0.4) calc(var(--mm) * 3); }
.table { display: flex; flex-direction: column; }
.offer { display: grid; grid-template-columns: 1.25fr 1.25fr 1.25fr 0.75fr; align-items: center; column-gap: calc(var(--mm) * 1); border-bottom: 1px solid #324655; padding: calc(var(--mm) * 0.5) calc(var(--mm) * 1.2); }
.offer.heads { color: #80abc7; align-items: end; }
.offer .good { color: #eff6ff; }
.offer .bad, .answer.bad .title { color: #ff8680; }
.offer .word { display: flex; align-items: center; justify-content: flex-end; gap: calc(var(--mm) * 0.8); }
.offer .way { flex: none; width: calc(var(--mm) * 2.4); height: calc(var(--mm) * 2); }
.answer.bad { border-left: calc(var(--mm) * 0.65) solid #ff8680; }
.skinny .stats { grid-template-columns: 1fr; row-gap: 0; }
.pairs .stats { grid-template-columns: 1fr 1fr; column-gap: calc(var(--mm) * 1.2); }
.skinny .vital { flex-wrap: wrap; gap: calc(var(--mm) * 0.4); }
.skinny .vital .name { flex: 1; }
.skinny .vital .meter { flex: 1 1 100%; }
.skinny .offer { grid-template-columns: 1fr 1fr; }
.skinny .person { align-items: flex-start; gap: calc(var(--mm) * 1.5); }

.map, .goals { height: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: calc(var(--mm) * 1); font-size: calc(var(--mm) * 4.6); line-height: 1.2; color: #c8dfed; }
.map > *, .goals > * { flex: none; }
.head { display: flex; flex-wrap: wrap; align-items: center; gap: calc(var(--mm) * 1.5); min-height: calc(var(--mm) * 12); }
.head .where { flex: 1; min-width: 0; }
.head button { flex: none; }
.map .track { flex-direction: row; gap: calc(var(--mm) * 1.4); }
.check, .tick { flex: none; display: flex; align-items: center; justify-content: center; width: calc(var(--mm) * 5); height: calc(var(--mm) * 5); box-sizing: border-box; border: 2px solid #80abc7; }
.check .sign, .tick .sign { width: calc(var(--mm) * 3.6); height: calc(var(--mm) * 3.6); }
.warning { display: flex; flex-wrap: wrap; align-items: center; gap: calc(var(--mm) * 1) calc(var(--mm) * 2.5); padding: calc(var(--mm) * 0.8) calc(var(--mm) * 1.5); border: 2px solid #c0392b; background: #2a1214; color: #f3d6d6; }
.warning .who { display: flex; align-items: center; gap: calc(var(--mm) * 1); }
.warning .meters { display: flex; flex-direction: column; gap: calc(var(--mm) * 0.4); }
.warning .meter { width: calc(var(--mm) * 14); height: calc(var(--mm) * 1.8); }
.warning .count { flex: 1; text-align: right; color: #f2d16b; }
.next { color: #ffc95b; background: #142431; border-left: calc(var(--mm) * 0.8) solid #ffc95b; padding: calc(var(--mm) * 1.6); }
.map .goalbar { flex-direction: row; justify-content: start; width: 100%; gap: calc(var(--mm) * 1.2); background: #102332; text-align: left; }
.goalbar b { flex: none; color: #ffd46c; }
.goalbar span { flex: 1; min-width: 0; }
.goalbar.fresh b, .goalbar.fresh span { color: #b7f0c0; }
.map > .stage { flex: 1; min-height: 0; display: flex; gap: calc(var(--mm) * 1.7); }
.land { flex: 1; min-width: 0; height: 100%; background: #0b0d12; }
.side { flex: none; width: calc(var(--mm) * 53); box-sizing: border-box; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); border-left: 1px solid #80abc7; padding-left: calc(var(--mm) * 2); overflow: hidden; }
.side .person { gap: calc(var(--mm) * 1.6); }
.side .way { display: flex; align-items: center; gap: calc(var(--mm) * 1.4); }
.compass { flex: none; width: calc(var(--mm) * 7); height: calc(var(--mm) * 7); color: #64dcff; }

.goals .list { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); }
.goals .list > * { flex: none; }
.group { color: #80abc7; }
.goal { display: flex; flex-direction: column; gap: calc(var(--mm) * 0.8); border: 1px solid #2b414e; background: #102332; padding: calc(var(--mm) * 0.9) calc(var(--mm) * 1.2); }
.goal.current { border-color: #ffd46c; }
.goal.done { opacity: 0.7; }
.goals .row { min-height: calc(var(--mm) * 12); width: 100%; box-sizing: border-box; display: flex; flex-direction: row; align-items: center; justify-content: start; gap: calc(var(--mm) * 1.4); border: none; background: transparent; padding: 0; text-align: left; }
.goal .name { flex: 1; min-width: 0; color: #eff6ff; }
.goal .row .tag { flex: none; }
.goal.current .row .tag { color: #ffd46c; }
.goal .body { color: #c8dfed; }
.fold { flex: none; width: calc(var(--mm) * 2.6); height: calc(var(--mm) * 4.4); }
.hint { border-left: 3px solid #ffd46c; padding: calc(var(--mm) * 0.9) calc(var(--mm) * 1.4); color: #eff6ff; }
.acts { display: flex; flex-wrap: wrap; align-items: center; gap: calc(var(--mm) * 1.2); }
";

pub const LOOK: &str = "
.look .deck, .look .map, .look .goals { color: var(--gs-text); padding: 0 calc(var(--mm) * 0.8); }
.look .deck button, .look .goals button, .look .map button { background: var(--gs-back); color: var(--gs-text); border-color: transparent; frame: calc(var(--gs-step) * 1.6); }
.look .deck button { frame: var(--gs-step); }
.look .deck button.on, .look .goals button.on { color: var(--gs-amber); }
.look .title { font-size: var(--gs-head); color: var(--gs-white); }
.look .tag, .look .deck .same, .look .group, .look .offer.heads div { color: var(--gs-steel); }
.look .price, .look .nuyen, .look .answer .title, .look .goalbar b, .look .goal.current .row .tag, .look .next { color: var(--gs-amber); }
.look .note, .look .num, .look .offer .good, .look .goal .name, .look .hint { color: var(--gs-white); }
.look .answer.good .title, .look .answer.plain .title { color: var(--gs-white); }
.look .danger, .look .answer.bad .title, .look .offer .bad { color: #ff8680; }
.look .glass, .look .goal, .look .next { background: var(--gs-screen); }
.look .glass, .look .next, .look .stock.picked { border-left: calc(var(--mm) * 0.65) solid var(--gs-amber); }
.look .hint { border-left: 3px solid var(--gs-amber); }
.look .answer.bad { border-left: calc(var(--mm) * 0.65) solid #ff8680; }
.look .banner { border-bottom: 2px solid var(--gs-steel); }
.look .person { border-top: 1px solid var(--gs-steel); }
.look .photo, .look .check, .look .tick, .look .goal { border-color: var(--gs-steel); }
.look .goal.current { border-color: var(--gs-amber); }
.look .goal .body { color: var(--gs-text); }
.look .map .goalbar { background: var(--gs-screen); border-color: var(--gs-steel); frame: none; }
.look .goalbar.fresh span { color: var(--gs-white); }
.look .goals .row, .look .deck .row { background: transparent; frame: none; }
.look .side { border-left: 1px solid var(--gs-steel); }
.look .compass { color: var(--gs-text); }
.look .land { background: var(--gs-back); }
";
