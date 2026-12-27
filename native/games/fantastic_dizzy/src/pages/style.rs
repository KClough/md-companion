// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look: plain, and in the letters of the game's story card on its parchment, with the orange-brown of the
//! inventory's boxes round what can be pressed.

pub const STYLE: &str = "
.dizzy { --space: calc(var(--mm) * 1.5); display: flex; flex-direction: column; gap: var(--space); height: 100%; width: 100%; overflow: auto; font-size: calc(var(--mm) * 4.5); line-height: 1.25; color: #eef1fa; }
.dizzy.narrow, .dizzy.short { --space: var(--mm); }
.dizzy .row, .dizzy .actions { flex: none; display: flex; gap: var(--space); align-items: center; justify-content: space-between; }
.dizzy .actions { margin-top: auto; flex-wrap: wrap; }
.dizzy.short .actions { margin-top: 0; }
.dizzy .actions button { flex: 1 1 auto; }
.dizzy .actions .next { flex: 0 0 48%; margin-left: auto; }
.dizzy .actions.deliberate .next { margin-left: 0; margin-right: auto; }
.dizzy .big, .dizzy .slot, .dizzy .name { color: #f5df9c; font-size: calc(var(--mm) * 5); }
.dizzy .note { color: #bdcce1; }
.dizzy button, .dizzy .pocket { min-height: calc(var(--mm) * 12); min-width: calc(var(--mm) * 12); box-sizing: border-box; border: 2px solid #67728b; border-radius: calc(var(--mm) * 1.3); background: #242d40; color: #f7fafc; padding: 0 var(--space); align-items: center; justify-content: center; text-align: center; }
.dizzy button.on { color: #171e29; background: #f5df9c; }
.dizzy .stats { flex: none; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--mm); }
.dizzy.short .stats { flex-wrap: nowrap; gap: calc(var(--mm) * 3); }
.dizzy .lives, .dizzy .stars { display: flex; align-items: center; gap: calc(var(--mm) * 0.8); font-size: calc(var(--mm) * 5); white-space: nowrap; }
.dizzy .sign { width: calc(var(--mm) * 4); height: calc(var(--mm) * 4); }
.dizzy .meter { flex: 1 0 100%; display: flex; align-items: center; gap: var(--space); white-space: nowrap; }
.dizzy.short .meter { flex: 1 1 0; }
.dizzy .bar { flex: 1; height: calc(var(--mm) * 3.6); box-sizing: border-box; border: 2px solid #eef1fa; }
.dizzy .fill { height: 100%; background: #e0b040; }
.dizzy .danger .fill { background: #e06541; }
.dizzy .danger .what { background: #a03324; color: #ffffff; padding: 0 var(--mm); }
.dizzy .pack { flex: none; display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space); }
.dizzy .pocket { position: relative; display: flex; flex-direction: column; justify-content: flex-start; line-height: 1.25; gap: var(--space); padding: calc(var(--mm) * 2) var(--mm); border: calc(var(--mm) * 0.45) solid #67728b; }
.dizzy .pocket.active { border-color: #f5df9c; }
.dizzy .badge { display: flex; align-items: center; justify-content: center; position: absolute; left: var(--mm); top: var(--mm); min-width: calc(var(--mm) * 6); height: calc(var(--mm) * 6); border-radius: calc(var(--mm) * 3); }
.dizzy .active .badge { color: #171e29; background: #f5df9c; }
.dizzy .illustration { display: flex; align-items: center; justify-content: center; flex: none; width: calc(var(--mm) * 16); height: calc(var(--mm) * 16); }
.dizzy .item-name { margin: auto 0; }
.dizzy.narrow .pack { grid-template-columns: 1fr; }
.dizzy.narrow .pocket { flex-direction: row; text-align: left; gap: var(--mm); padding: 0 var(--mm); }
.dizzy.narrow .badge { position: static; flex: none; }
.dizzy.narrow .illustration, .dizzy.short .illustration { width: calc(var(--mm) * 10); height: calc(var(--mm) * 10); }
.dizzy .details { display: flex; flex-direction: column; gap: var(--mm); flex: 1 1 auto; min-height: calc(var(--mm) * 9); overflow: auto; }
.dizzy.short .details { flex: none; min-height: 0; }
.dizzy .library, .dizzy.short .library { flex: 1 1 0; min-height: calc(var(--mm) * 12); }
.dizzy .library button { flex: none; }
.dizzy .entry { flex: none; border-top: 2px solid #ad8540; padding: var(--space) 0; }
.dizzy .answer { flex: none; border-top: 2px solid #ad8540; border-bottom: 2px solid #ad8540; padding: calc(var(--mm) * 3) var(--mm); }
.dizzy .location { color: #f5df9c; border-top: 2px solid #ad8540; padding-top: var(--mm); }
.dizzy .subject { flex: none; display: flex; gap: calc(var(--mm) * 2); align-items: center; }
.dizzy .subject .illustration { width: calc(var(--mm) * 21); height: calc(var(--mm) * 21); }
.dizzy.short .subject .illustration { width: calc(var(--mm) * 10); height: calc(var(--mm) * 10); }
.dizzy.map { overflow: hidden; }
.dizzy.map .row { gap: var(--mm); }
.dizzy.map .row button { flex: 1 1 auto; padding: 0 var(--mm); white-space: nowrap; }
.dizzy.map .name { flex: none; }
.dizzy .strip { flex: none; }
.dizzy .strip .fill { width: 100%; height: 100%; background: transparent; }
.dizzy .picture { flex: 1; min-height: 0; }
.dizzy .notes { flex: none; max-height: 30%; overflow: auto; }
.dizzy .arealist { flex: none; display: grid; grid-template-columns: repeat(2, 1fr); gap: var(--mm); max-height: 50%; overflow: auto; }
.dizzy.narrow .arealist { grid-template-columns: 1fr; }
.dizzy .arealist button { line-height: 1.1; }
";

pub const LOOK: &str = "
.look .dizzy { color: var(--gs-text); }
.look .dizzy .big, .look .dizzy .lives, .look .dizzy .stars { font-size: var(--gs-large); }
.look .dizzy.narrow .lives, .look .dizzy.narrow .stars, .look .dizzy.short .lives, .look .dizzy.short .stars { font-size: var(--gs-body); }
.look .dizzy .slot, .look .dizzy .name { color: var(--gs-text); font-size: var(--gs-head); }
.look .dizzy .note, .look .dizzy .location { color: var(--gs-text); }
.look .dizzy button, .look .dizzy .pocket { border-color: var(--gs-box); background: transparent; color: var(--gs-text); }
.look .dizzy .pocket.active { border-color: var(--gs-text); }
.look .dizzy .active .badge, .look .dizzy button.on { background: var(--gs-text); color: var(--gs-back); }
.look .dizzy .entry, .look .dizzy .answer, .look .dizzy .location { border-color: var(--gs-box); }
.look .dizzy .bar { border-color: var(--gs-text); }
.look .dizzy .bar .fill { background: var(--gs-box); }
.look .dizzy .danger .bar .fill, .look .dizzy .danger .what { background: #832910; color: var(--gs-back); }
.themed .pp-nav .pp-name, .themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-body); border: 2px solid var(--gs-box); frame: none; }
";
