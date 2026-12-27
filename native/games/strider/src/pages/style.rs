// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look: plain, and in the orange capitals of the status bar on its dark grey. The bar draws no boxes, so
//! buttons are outlined in the letters' orange, and the chosen one is filled with the dark red of their shadow.

pub const STYLE: &str = "
.page { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5.2); line-height: 1.15; color: #ffbc70; }
.info { align-items: center; gap: calc(var(--mm) * 2); overflow-y: auto; }
.info h3 { color: #ffae56; margin: 0; font-size: calc(var(--mm) * 6); font-weight: bold; }
.info .values { display: grid; grid-template-columns: auto auto; gap: calc(var(--mm) * 2); }
.info .values.narrow { display: block; width: 100%; }
.info .values .line { display: flex; flex-wrap: wrap; justify-content: space-between; column-gap: .4em; }
.info .values span { color: #e6e9ef; white-space: nowrap; }
.page b { font-weight: bold; }
.info .values b { text-align: right; white-space: nowrap; }
.bars { display: flex; gap: calc(var(--mm) * 0.5); width: 100%; }
.info .life { width: 85%; }
.bars i { display: block; background: #333b51; flex: 1; height: calc(var(--mm) * 4); }
.bars i.full { background: #54ed97; }
.bars i.last, .bars i.foe { background: #ff766b; }
.foe { display: flex; flex-direction: column; gap: calc(var(--mm) * 1); width: 100%; }
.foe .line { display: flex; justify-content: space-between; gap: calc(var(--mm) * 2); }
.foe .team { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 0.6) calc(var(--mm) * 2); white-space: nowrap; }
.tap { min-height: calc(var(--mm) * 12); padding: 0 calc(var(--mm) * 3); box-sizing: border-box; white-space: nowrap; color: #ffbc70; background: #2b1a14; border: 2px solid #ffae56; border-radius: 4px; }
.tap.on { color: #5dff8a; border-color: #5dff8a; }
.map { flex: 1; min-height: 0; font-family: plain; font-weight: bold; }
.words { flex: none; padding-top: calc(var(--mm) * 1.2); }
.taps { display: flex; gap: calc(var(--mm) * 2); }
.taps .tap { flex: 1; }
.key { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 0.4) calc(var(--mm) * 2); padding-top: calc(var(--mm) * 1); }
.key .line { display: flex; white-space: nowrap; }
.key b { flex: none; width: 1.35em; margin-right: 0.35em; text-align: center; border-radius: 1em; color: #000; font-family: plain; }
.key .way { background: #5dff8a; }
.key .thing { background: #ffe25b; }
.key .hidden { background: #8adcff; }
.powers { gap: calc(var(--mm) * 1); line-height: 1.08; }
.now { display: grid; grid-template-columns: 1fr auto; column-gap: calc(var(--mm) * 3); }
.now .right { text-align: right; }
.shelf { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 1.4) calc(var(--mm) * 2); }
.shelf .thing { display: flex; align-items: center; gap: calc(var(--mm) * 1.2); white-space: nowrap; }
.shelf .art { flex: none; display: flex; justify-content: center; width: calc(var(--mm) * 11); }
.shelf .gain { color: #5dff8a; }
.shelf .plain { color: #e8e8e8; }
";

pub const LOOK: &str = "
.themed .pp-nav .pp-name, .themed .pp-nav .pp-chev, .themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-body); border: 2px solid var(--gs-text); border-radius: 0; frame: none; }
.themed .pp-list button.on { background: var(--gs-shadow); }
.look { frame: none; }
.look .page { color: var(--gs-text); font-size: var(--gs-body); }
.look .info h3 { font-size: var(--gs-head); font-weight: normal; color: var(--gs-text); }
.look .info .values { row-gap: calc(var(--mm) * 1.2); align-items: baseline; }
.look .info .values span { color: var(--gs-text); }
.look .page b { font-weight: normal; }
.look .info .values b { font-size: var(--gs-large); }
.look .key b { font-weight: bold; }
.look .tap { color: var(--gs-text); background: var(--gs-back); border: 2px solid var(--gs-text); border-radius: 0; }
.look .tap.on { background: var(--gs-shadow); }
";
