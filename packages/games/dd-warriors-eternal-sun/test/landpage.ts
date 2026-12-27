// Another page, with a memory of its own: run as a process by landpage.test.ts. It is given the
// views as they cross to a panel page (JSON) and the folder that stands for the game's companion
// storage, and says what the Map panel's picture source finds there.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { decodeArtMap } from "../../shared/artmap.ts";
import { LandPictures } from "../companion/landstore.ts";
import type { LandArt, Side } from "../companion/landstore.ts";
import { decodeSeen } from "../landart.ts";

const [folder, viewsFile] = process.argv.slice(2);
const views = JSON.parse(readFileSync(viewsFile, "utf8")) as {
  land: { art: LandArt };
  book: { sheet: { land?: { seen: string } } | null };
};
const store: PanelStore = {
  get: async (key) => (existsSync(join(folder, key)) ? new Uint8Array(readFileSync(join(folder, key))) : null),
  set: async () => {},
  keys: async () => [],
};
const pictures = new LandPictures();
let arrivals = 0;
const look = (side: Side) => {
  const found = pictures.find(side, views.land.art, store, () => arrivals++);
  const pic = found && decodeArtMap(found.bytes);
  return pic ? { key: pic.key, width: pic.width, tiles: pic.tileCount } : null;
};
const first = { castle: look("castle"), valley: look("valley") };
// The storage answers a moment later, as IndexedDB does.
await new Promise((done) => setTimeout(done, 200));
const seen = decodeSeen(views.book.sheet?.land?.seen ?? "");
let count = 0;
for (const s of seen) count += s;
console.log(JSON.stringify({ first, after: { castle: look("castle"), valley: look("valley") }, arrivals, seen: count }));
