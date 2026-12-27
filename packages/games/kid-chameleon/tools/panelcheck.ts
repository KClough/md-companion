// Check the two real panel renderers with saved positions, in an isolated
// headless browser. Run from the repo root with a Chromium executable as
// argument. Only panel data crosses loopback, never the ROM or a save.
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, mkdtempSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { once } from "node:events";
import { Genesis } from "../../../machine/src/genesis.ts";
import { handleDevRequest } from "../../../standalone/cli/serve.ts";
import { ROOT, localPath } from "../../shared/localdata.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { styleWatch } from "../gamestyle.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { pagePanels } from "../companion/pagepanels.ts";

const exe = process.argv[2];
if (!exe) throw Error("Pass the path of a Chromium browser");
const rom = new Uint8Array(readFileSync(findGames().find((g) => g.known.game.id === game.id)!.path));
const obs = await pagePanels.observe!({
  rom,
  now: () => 0,
  store: {
    async get() {
      return null;
    },
    async keys() {
      return [];
    },
    async set() {},
  },
});
const intro = new Genesis(rom);
const style = styleWatch(intro, {
  push(kind, fields) {
    obs.take(intro.frame, null, [{ kind, fields, data: new Uint8Array(0), frame: intro.frame }]);
  },
});
for (let frame = 0; frame < 700; frame++) {
  intro.runFrame();
  style.afterFrame();
}
const positions = [];
for (const name of ["slope", "stealth", "wall", "surface", "berzerker"]) {
  const m = new Genesis(rom);
  m.restore(decodeState(readFileSync(localPath("states/kid-chameleon/" + name + ".state"))) as ReturnType<Genesis["snapshot"]>);
  const watcher = game.watch!(m, {
    push(kind, fields, data) {
      obs.take(m.frame, m.ram, [{ kind, fields, data: Uint8Array.from(data ?? []), frame: m.frame }]);
    },
  });
  obs.take(m.frame, m.ram, [{ kind: "jump", fields: {}, data: new Uint8Array(0), frame: m.frame }]);
  for (let i = 0; i < 108; i++) {
    m.runFrame();
    watcher.afterFrame();
  }
  obs.take(m.frame, m.ram, []);
  // The picture itself stays here: the map shows its waiting line, and the other pages are measured whole.
  const view = { ...obs.views(), art: "", asked: { signs: true, ways: true, whole: true } };
  if (!view.gameStyle || !view.player?.goal)
    throw Error(`Missing panel data at ${name}: style=${!!view.gameStyle}, goal=${view.player?.goal}`);
  positions.push(view);
}
const m = new Genesis(rom);
m.restore(decodeState(readFileSync(localPath("states/kid-chameleon/wall.state"))) as ReturnType<Genesis["snapshot"]>);
obs.take(m.frame, m.ram, [{ kind: "jump", fields: {}, data: new Uint8Array(0), frame: m.frame }]);
const reloaded = obs.views();
if (reloaded.player?.goal !== positions[2].player?.goal || reloaded.hintRevision === positions[2].hintRevision)
  throw Error("A load must close the same clue");
const page = `<!doctype html><meta charset=utf-8><style>body{margin:0;background:#0b0d12}*{box-sizing:border-box} .pp-body{--mm:8.13px;padding:0;background:#0b0d12;color:#fff;height:840px;overflow:hidden;font:40px sans-serif}</style>
<div class="pp-surface"><div class="pp-body"></div></div>
<script>addEventListener("error",e=>document.body.textContent="PANEL ERROR "+e.message)</script>
<script type="module">
import {pagePanels} from "/packages/games/kid-chameleon/companion/pagepanels.ts"
const style=document.createElement("style")
style.textContent=pagePanels.style
document.head.append(style)
const root=document.querySelector(".pp-body"),host=root.parentNode,positions=${JSON.stringify(positions)},reloaded=${JSON.stringify(reloaded)}
const result=[],preview=location.hash.slice(1)
const panelPreview=preview==="hint"?"status":preview
const ensure=(ok,label)=>{if(!ok)throw Error(label)}
for(const mode of ["standard","game"])for(const width of [1280,600])for(const panel of pagePanels.panels){
 if(preview&&(mode!=="game"||width!==1280||panel.id!==panelPreview))continue
 localStorage.setItem("sfp.kid-chameleon.panelStyle",mode)
 root.replaceChildren()
 root.style.width=width+"px"
 const draw=(view=positions[2])=>panel.draw(root,view,{width,height:840,mm:8.13})
 draw()
 await new Promise(resolve=>setTimeout(resolve,100))
 draw()
 if(panel.id==="status"){
  const hint=root.querySelector("button"),clue=root.querySelector(".kidClue")
  ensure(hint.getAttribute("aria-expanded")==="false"&&clue.hidden,"Hint starts closed")
  hint.click()
  ensure(!clue.hidden&&clue.textContent.includes("ceiling"),"Hint opens")
  if(preview!=="hint"){
   hint.click()
   ensure(clue.hidden,"Hint hides")
   hint.click()
   draw({...positions[2],player:{...positions[2].player,time:"1:23"}})
   ensure(root.querySelector("button")===hint&&!clue.hidden,"Tick preserves the active hint and button")
   draw(reloaded)
   ensure(clue.hidden,"Load closes the same hint")
   hint.click()
   draw(positions[3])
   ensure(clue.hidden,"New clue stays closed")
   hint.click()
   draw(positions[4])
   ensure(clue.hidden,"New level stays closed")
   draw(preview==="status"?positions[1]:positions[2])
  }
 }
 const children=[root,...root.querySelectorAll("*")]
 const overflow=children.filter(e=>e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+1).map(e=>[e.tagName,e.className,e.scrollWidth-e.clientWidth,e.scrollHeight-e.clientHeight].join("/"))
 const text=panel.id==="status"?root.querySelector("strong"):root.querySelector("strong,.kidChart")
 const css=getComputedStyle(text)
 result.push({mode,width,id:panel.id,overflow,font:css.fontSize,themed:css.fontFamily.includes("kid-chameleon"),scale:host.dataset.gsScale})
}
if(!preview)document.body.textContent="MEASURED"+JSON.stringify(result)+"END"
</script>`;
const dir = localPath("panelcheck", { root: ROOT, main: ROOT });
mkdirSync(dir, { recursive: true });
const profile = mkdtempSync(join(dir, "kid-panels-"));
console.log("Disposable profile", profile);
const server = createServer((req, res) => {
  if (req.url === "/measure" && req.headers.host === "127.0.0.1:8817") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(page);
  } else
    handleDevRequest(req, res, {
      source: true,
      root: process.cwd(),
      dir: "",
      index: join(process.cwd(), "packages/standalone/index.html"),
    });
});
server.listen(8817, "127.0.0.1");
await once(server, "listening");
try {
  const { stdout } = await promisify(execFile)(
    exe,
    [
      "--headless",
      "--no-first-run",
      "--user-data-dir=" + profile,
      "--virtual-time-budget=5000",
      "--dump-dom",
      "http://127.0.0.1:8817/measure",
    ],
    { windowsHide: true, timeout: 90000 },
  );
  const results = stdout.match(/MEASURED(\[.*?\])END/)?.[1];
  if (!results) throw Error(stdout.match(/PANEL ERROR [^<]+/)?.[0] ?? "Browser did not finish the panel checks");
  console.log(results);
  for (const row of JSON.parse(results))
    if (row.overflow.length || row.themed !== (row.mode === "game") || (row.themed && row.scale !== "4,5"))
      throw Error("Panel layout or theme failed");
  const shotDir = process.argv[3];
  if (shotDir) mkdirSync(shotDir, { recursive: true });
  for (const id of ["status", "hint", "levels"]) {
    const shot = join(shotDir ?? dir, id + (shotDir ? "" : "-" + profile.slice(-6)) + ".png");
    await promisify(execFile)(
      exe,
      [
        "--headless",
        "--no-first-run",
        "--user-data-dir=" + profile,
        "--virtual-time-budget=5000",
        "--window-size=1280,960",
        "--screenshot=" + shot,
        "http://127.0.0.1:8817/measure#" + id,
      ],
      { windowsHide: true, timeout: 90000 },
    );
    console.log(shot);
  }
} finally {
  server.close();
  server.closeAllConnections();
}
