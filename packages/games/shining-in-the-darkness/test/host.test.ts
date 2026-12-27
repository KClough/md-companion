// The PC host's kept settings (host.ts): a file that cannot be read is left as it is that session.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { FREE_FRAMES } from "../compare.ts";
import { createCompanionHost } from "../host.ts";
import { SETTINGS_FILE } from "../companion.ts";

test("a settings file the host cannot read is not written over by a change", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sitd-host-"));
  try {
    const bad = '{"unexplored": "hid';
    writeFileSync(join(dir, SETTINGS_FILE), bad);
    const warn = console.warn;
    console.warn = () => {};
    let host: ReturnType<typeof createCompanionHost>;
    try {
      host = createCompanionHost({ rom: new Uint8Array(0x100), dataDir: dir });
    } finally {
      console.warn = warn;
    }
    const req = Object.assign(Readable.from([JSON.stringify({ unexplored: "hidden" })]), { method: "POST" }) as unknown as IncomingMessage;
    const res = { writeHead() {}, end() {} } as unknown as ServerResponse;
    assert.equal(await host.routes(req, res, new URL("http://x/companion/settings")), true);
    assert.equal(readFileSync(join(dir, SETTINGS_FILE), "utf8"), bad);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the PC host: a loaded position with a higher level is no level gained, and a gain goes in time", async (t) => {
  const found = findGames().find((g) => g.known.game.id === "shining-in-the-darkness");
  const path = localPath("states/shining-in-the-darkness/level-2-next.state");
  if (!found || !existsSync(found.path) || !existsSync(path)) return t.skip("no cartridge or saved position");
  const rom = cartridgeImage(new Uint8Array(readFileSync(found.path)));
  const ram = (decodeState(new Uint8Array(readFileSync(path))) as MachineState).ram.slice();
  // Made up: the same place one level on, the party free to walk.
  const later = ram.slice();
  later[0x16d9]!++;
  for (const a of [0x1701, 0x16c1]) later[a]! += 4;
  [0, 0, 0x2e, 0xfc].forEach((b, i) => {
    later[0xffe4 + i] = b;
  });
  const dir = mkdtempSync(join(tmpdir(), "sitd-host-"));
  try {
    const host = createCompanionHost({ rom, dataDir: dir });
    const compare = async () => {
      let sent = "";
      const res = { writeHead() {}, end: (body: string) => (sent = body) } as unknown as ServerResponse;
      await host.routes({ method: "GET" } as IncomingMessage, res, new URL("http://x/companion/panels"));
      return (JSON.parse(sent) as { compare?: { kind: string } }).compare?.kind;
    };
    host.sink.deliver({ frame: 100, ram, events: [] });
    host.sink.deliver({ frame: 110, ram: later, events: [] });
    assert.equal(await compare(), "level", "a level gained shows");
    host.sink.deliver({ frame: 110 + FREE_FRAMES + 10, ram: later, events: [] });
    assert.equal(await compare(), undefined, "and goes in time");
    host.sink.deliver({ frame: 2000, ram, events: [] });
    host.sink.deliver({ frame: 2010, ram: later, events: [{ frame: 2010, kind: "jump", fields: {}, data: new Uint8Array(0) }] });
    assert.equal(await compare(), undefined, "a load is not a gain");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
