// SPDX-License-Identifier: GPL-3.0-only
// Compares the Rust console with the TypeScript one: both get the same presses from power-on, and after every
// frame a CRC-32 of each part is compared. Prints the first frame at which each part differs.
//
//   node native/tools/compare.ts <compare program> <rom> <script.json> <frames> <folder> [name=value...]
//
// The script is a list of button presses as packages/machine/src/script.ts has it; `buttons2` in an event
// is the second pad. The region, the pads and the save RAM are those the game's module asks for, unless they are given
// here with the names of the compare program (engine/src/bin/compare.rs). The folder receives the results (game data:
// keep it out of the repository). The TypeScript run is cached there. With look=<frame> the registers after every
// instruction of that frame are compared too, and the bytes of each part after it.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { crc32 } from "node:zlib";
import { gameFor } from "../../packages/games/index.ts";
import { cartridgeImage } from "../../packages/games/romfile.ts";
import { readCartridge } from "../../packages/machine/src/cartridge.ts";
import { resolveConsole, versionRegister } from "../../packages/machine/src/game.ts";
import { buttonMask, Genesis } from "../../packages/machine/src/genesis.ts";
import type { M68k } from "../../packages/machine/src/m68k.ts";

interface Press {
  at: number;
  hold: number;
  buttons: string;
  buttons2?: string;
}

const PARTS = ["cpu", "ram", "vram", "cram", "vsram", "zram", "saves", "sound", "picture"];
const [program, romPath, scriptPath, count, folder, ...given] = process.argv.slice(2);
if (!folder) {
  console.error("compare.ts <compare program> <rom> <script.json> <frames> <folder> [name=value...]");
  process.exit(2);
}
mkdirSync(folder, { recursive: true });
const frames = Number(count);
const presses = (JSON.parse(readFileSync(scriptPath, "utf8")) as { events: Press[] }).events.filter((e) => e.at < frames);
const rom = cartridgeImage(new Uint8Array(readFileSync(romPath)));
const { known, identity } = gameFor(rom);
const { game } = known;
const cartridge = readCartridge(rom, game.cartridge);
const forced = { europe: "50", japan: "japan" }[given.find((g) => g.startsWith("region="))?.slice(7) ?? ""];
const region = resolveConsole(game.region?.(rom), cartridge.regions, forced);
const options = Object.fromEntries(given.map((g) => g.split("=")));
if (region && region !== "overseas") options.region = region;
if (game.sixButton) options.pads ??= "6";
const { save, eeprom } = cartridge;
const lane = { both: 0, odd: 1, even: 2 };
options.saves = save ? `${save.start.toString(16)}:${save.end.toString(16)}:${lane[save.lane]}` : (eeprom?.lines ?? "none");
const close = Number(options.look ?? -1);
const image = `${folder}/rom.bin`;
writeFileSync(image, rom);
console.log(`${game.title}, ${identity.version}: ${JSON.stringify(options)}`);

const bytes = (a: ArrayBufferView) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
const registers = (cpu: M68k) => Uint32Array.of(cpu.pc, cpu.getSR(), cpu.cycles, ...cpu.r, cpu.otherSp);

const mask = (e: Press, pad: number) => buttonMask((pad ? e.buttons2 : e.buttons) ?? "");
const held = (f: number, pad: number) => presses.reduce((all, e) => (f >= e.at && f < e.at + e.hold ? all | mask(e, pad) : all), 0);

function runOurs(): string {
  const machine = new Genesis(rom, {
    render: true,
    sound: true,
    cartridge,
    sixButton: options.pads === "6",
    version: versionRegister(region),
  });
  machine.cpuSpeed = Number(options.speed ?? 1);
  machine.renderer!.spriteLimit = options.sprites !== "all";
  const left = new Float32Array(4096);
  const right = new Float32Array(4096);
  const lines: string[] = [];
  let spent = 0;
  for (let f = 0; f < frames; f++) {
    for (const pad of [0, 1]) machine.setButtons(pad, held(f, pad));
    const trace: string[] = [];
    const begun = performance.now();
    if (f === close) machine.runFrame((cpu) => trace.push(Array.from(registers(cpu), (r) => r.toString(16).padStart(8, "0")).join(" ")));
    else machine.runFrame();
    const n = machine.sound!.drain(left, right);
    spent += performance.now() - begun;
    const vdp = machine.vdp;
    // As 16-bit samples, as the app plays them, so that rounding in the last bit of a float does not count.
    const sound = Int16Array.from({ length: 2 * n }, (_, i) => Math.fround((i < n ? left[i] : right[i - n]) * 32767));
    const saves = machine.battery ?? new Uint8Array(0);
    const parts = [
      registers(machine.cpu),
      machine.ram,
      vdp.vram,
      vdp.cram,
      vdp.vsram,
      machine.zram,
      saves,
      sound,
      machine.renderer!.pixels,
    ];
    lines.push(parts.map((p) => crc32(bytes(p)).toString(16).padStart(8, "0")).join(" "));
    if (f === close) {
      writeFileSync(`${folder}/ours-trace.txt`, trace.join("\n"));
      for (const [i, name] of PARTS.entries()) writeFileSync(`${folder}/ours-${name}.bin`, bytes(parts[i]));
    }
  }
  return `${spent / frames}\n${lines.join("\n")}\n`;
}

const events = presses.flatMap((e) => [0, 1].map((pad) => `${e.at}:${e.hold}:${mask(e, pad)}:${pad}`));
const wanted = Object.entries(options).map(([name, value]) => `${name}=${value}`);
const run = spawnSync(program, [image, count, events.join(","), folder, ...wanted], { stdio: "inherit" });
if (run.status !== 0) process.exit(run.status ?? 1);

// Only the Rust console saves and loads a state on the way, so `state` does not affect the cached run.
const same = JSON.stringify([frames, presses, { ...options, state: undefined }]);
const kept = `${folder}/ours-${crc32(same, crc32(rom)).toString(16)}.txt`;
if (close >= 0 || !existsSync(kept)) writeFileSync(kept, runOurs());
const read = (path: string) =>
  readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((l) => l.trim());
const [ourMs, ...ours] = read(kept);
const [coreMs, ...core] = read(`${folder}/core.txt`);
console.log(`mean ms a frame: TypeScript ${Number(ourMs).toFixed(3)}, compiled core ${Number(coreMs).toFixed(3)}`);

const first = PARTS.map(() => -1);
let equal = 0;
for (let f = 0; f < frames; f++) {
  const a = ours[f].split(" ");
  const b = core[f].split(" ");
  if (ours[f] === core[f]) equal++;
  PARTS.forEach((_, i) => {
    if (a[i] !== b[i] && first[i] < 0) first[i] = f;
  });
}
console.log(`${equal} of ${frames} frames equal`);
for (const [i, name] of PARTS.entries()) console.log(`${name.padEnd(8)}${first[i] < 0 ? "equal" : `differs from frame ${first[i]}`}`);

if (close >= 0) {
  const a = read(`${folder}/ours-trace.txt`);
  const b = read(`${folder}/core-trace.txt`);
  const at = a.findIndex((line, i) => line !== b[i]);
  console.log(`frame ${close}: ${a.length} and ${b.length} instructions; pc sr cycles d0-d7 a0-a7 othersp`);
  if (at >= 0) {
    for (let i = Math.max(0, at - 3); i <= at; i++) console.log(`ours ${i} ${a[i]}\ncore ${i} ${b[i]}`);
  }
  for (const name of PARTS) {
    const x = readFileSync(`${folder}/ours-${name}.bin`);
    const y = readFileSync(`${folder}/core-${name}.bin`);
    const where = [...x.keys()].filter((i) => x[i] !== y[i]);
    if (where.length === 0 && x.length === y.length) continue;
    const list = where.slice(0, 8).map((i) => `${i.toString(16)}: ${x[i].toString(16)}/${y[i]?.toString(16)}`);
    console.log(`${name}: ${where.length} bytes differ, lengths ${x.length} ${y.length}; ours/core at ${list.join(", ")}`);
  }
}
if (equal < frames) process.exitCode = 1;
