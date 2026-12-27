// SPDX-License-Identifier: GPL-3.0-only
//! The frame, the styles and the bars that the pages of the Phantasy Star games share.
//!
//! Buttons are 12 units high.

use mdpages::ui::{when, Own, Page};

pub const STYLE: &str = "
.p4 { --gold: #eecc22; --green: #22cc22; --red: #ff5588; --cyan: #44cccc; --grey: #aaaaaa; --dark: #666666;
  height: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: calc(var(--u) * 1.2); overflow: hidden;
  font-size: calc(var(--u) * 4.4); line-height: 1.12; }
.p4 .t3 { font-size: calc(var(--u) * 3.5); }
.p4 .t5 { font-size: calc(var(--u) * 5.4); }
.p4 .t6 { font-size: calc(var(--u) * 6.6); line-height: 1; }
.p4 .gold { color: var(--gold); }
.p4 .red { color: var(--red); }
.p4 .green { color: var(--green); }
.p4 .cyan { color: var(--cyan); }
.p4 .dim { color: var(--grey); }
.p4 .cut { overflow: hidden; white-space: nowrap; min-width: 0; }
.p4 .push { margin-left: auto; }
.p4 .nowrap { white-space: nowrap; }
.p4 .star { display: inline-block; width: 1em; height: 1em; flex: none; color: var(--gold); }
.p4 .line { display: flex; gap: calc(var(--u) * 1.2); align-items: center; min-width: 0; }
.p4 .line.apart { justify-content: space-between; }
.p4 .bar { display: block; position: relative; height: 1.1em; background: #000; border: 1px solid var(--dark); overflow: hidden; }
.p4 .bar i, .p4 .bar .loss { position: absolute; top: 0; bottom: 0; left: 0; background: #117722; }
.p4 .bar.half i { background: #886600; }
.p4 .bar.low i { background: #bb1144; }
.p4 .bar.tp i { background: #1a6680; }
.p4 .bar .loss { background: #661133; overflow: hidden; }
.p4 .bar .loss canvas { width: 100%; height: 100%; }
.p4 .bar b { position: relative; display: block; font-weight: normal; line-height: 1.1em; padding: 0 0.14em; text-align: right; white-space: nowrap; color: #fff; }
.p4 .box { border: 2px solid var(--dark); background: rgba(0, 0, 0, 0.22); min-width: 0; min-height: 0; box-sizing: border-box; }
.p4 .box.on { border-color: var(--gold); }
.p4 button { text-align: left; padding: 0; }
.p4 .pad { padding: calc(var(--u) * 0.8) calc(var(--u) * 1.4); }
.p4 .tabs { display: flex; gap: calc(var(--u) * 1); flex: none; }
.p4 .tabs .tab { flex: 1 1 0; min-height: calc(var(--u) * 12); text-align: center; }
.p4 .tabs .tab.on { background: #443300; }
.p4 p { margin: calc(var(--u) * 1) 0 0; }
.p4 .scroll { flex: 1; min-height: 0; overflow: hidden auto; }
.p4.narrow .line.apart { flex-wrap: wrap; }
.p4.narrow .cut.t5 { white-space: normal; }
";

/// The frame of a page. `name` is its style.
pub fn page<'a, A>(p: &mut Page<'a, A>, name: &str, narrow: bool, inside: impl FnOnce(&mut Page<'a, A>)) {
    p.el("div", &["p4", name, when(narrow, "narrow")], inside);
}

/// Which bar: a quarter or less is low, a half or less is half.
pub fn health(hp: i32, most: i32) -> &'static str {
    match most {
        ..=0 => "",
        most if hp * 4 <= most => "low",
        most if hp * 2 <= most => "half",
        _ => "",
    }
}

fn share(value: i32, most: i32) -> f32 {
    if most > 0 { (value as f32 / most as f32 * 100.0).round().clamp(0.0, 100.0) } else { 0.0 }
}

/// A bar with its figure written on it. `loss` marks the part that would be taken away.
pub fn bar<A>(p: &mut Page<A>, now: i32, most: i32, name: &str, text: &str, loss: i32) {
    let (left, all) = (share(now - loss, most), share(now, most));
    p.el("span", &["bar", name], |p| {
        p.sized("i", &[], Own::percent(left), |_| {});
        if all > left {
            p.sized("span", &["loss"], Own { left_percent: Some(left), ..Own::percent(all - left) }, |p| {
                p.ornament(&[], |pen| {
                    let step = (pen.height / 6.0).round().max(2.0);
                    for i in 0..(pen.width / step / 2.0).ceil() as i32 {
                        pen.fill(i as f32 * step * 2.0, 0.0, step, pen.height, [0xee, 0x22, 0x66, 255]);
                    }
                });
            });
        }
        p.say("b", &[], text);
    });
}
