// Run with a Chromium executable. Check real game observations on the
// standalone panel surface, at second-screen and desktop sizes.
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, mkdtempSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { once } from "node:events";
import { handleDevRequest } from "../../../standalone/cli/serve.ts";
import { localPath } from "../../shared/localdata.ts";
const exe = process.argv[2];
if (!exe || !process.argv[3]) throw Error("Pass a Chromium executable and the samples.json from bot/sweep.ts");
const samples = JSON.parse(readFileSync(process.argv[3], "utf8"));
const page = `<!doctype html><meta charset=utf-8><div id="host"></div>
<script type="module">
import {pagePanels,scores} from "/packages/games/sonic-2/companion/pagepanels.ts";
import {PanelFeed} from "/packages/standalone/panelfeed.ts";
import {surfaceSize} from "/packages/standalone/panelpage.ts";
const host=document.querySelector("#host");
const samples=${JSON.stringify(samples)};
const result=[];
for(const size of ["1280x960","800x600"]){
 const feed=new PanelFeed(host,()=>pagePanels,surfaceSize(new URLSearchParams({size}),{},1),{},()=>{});
 for(const [frame,views] of samples.entries()){
 feed.receive({kind:"views",game:"sonic-2",title:"Sonic",frame,views:{act:views,map:null,hunt:null,stage:null,guardian:null,art:"",stored:false,shown:{secrets:false,how:false},gameStyle:null}});
 const body=host.querySelector(".pp-body");
 const fits=el=>el.scrollHeight<=el.clientHeight+1 && el.scrollWidth<=el.clientWidth+1;
 feed.surface.choose("status");
 const status=fits(body)&&fits(body.firstElementChild)&&body.textContent.includes(views.title)
 &&scores(views).every(([label,value])=>body.textContent.includes(label+value));
 result.push({size,frame,name:views.title,status});
 }
}
document.body.textContent="MEASURED"+JSON.stringify(result)+"END";
</script>`;
const dir = localPath("sonic-2-panels");
mkdirSync(dir, { recursive: true });
const profile = mkdtempSync(join(dir, "profile-"));
console.log("Disposable profile", profile);
const server = createServer((req, res) => {
  if (req.url === "/measure" && req.headers.host === "127.0.0.1:8815") {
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
server.listen(8815, "127.0.0.1");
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
      "http://127.0.0.1:8815/measure",
    ],
    { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 90000 },
  );
  const results = stdout.match(/MEASURED(\[.*?\])END/)?.[1];
  if (!results) throw Error("Browser did not finish the panel checks");
  const rows = JSON.parse(results);
  const failed = rows.filter((row: { status: boolean }) => !row.status);
  console.log(rows.length, "Status pages,", failed.length, "failed", failed.slice(0, 4));
  if (!samples.length || rows.length !== samples.length * 2 || failed.length) throw Error("Second screen check failed");
} finally {
  server.close();
}
