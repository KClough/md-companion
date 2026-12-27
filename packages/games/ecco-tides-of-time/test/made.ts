// A made-up cartridge and made-up work RAM for this game's tests without a game file: the words the
// readings check, a table of sorts, a level with three glyphs, and messages of our own. Also a feed
// like the app's, which names the playthrough, and a store in memory that can be made to fail.
// For tests only.

import type { Genesis } from "../../../machine/src/genesis.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PageObserver, PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { glyphWatch } from "../glyphs.ts";
import type { TidesViews } from "../companion/guide.ts";
import { pagePanels } from "../companion/pagepanels.ts";

export const put16 = (b: Uint8Array, at: number, v: number) => b.set([(v >> 8) & 255, v & 255], at);
export const put32 = (b: Uint8Array, at: number, v: number) => b.set([(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255], at);
export const bytes = (s: string) => new TextEncoder().encode(s);

/** Messages of our own, by number: 6 and 7 are plain; 20 has three parts for later hearings; 21 has a blank mark inside. */
export const MESSAGES: Record<number, string> = {
  6: "ONE LINE OF OUR OWN",
  7: "ANOTHER OF OURS",
  20: "*FIRST TIME\nOF ASKING\rA SECOND PAGE\x0b*SECOND TIME\x0bTHIRD TIME\rAND ITS END",
  21: "*A PAGE\r*WITH A MARK * INSIDE",
};

/** A made-up cartridge with the words the readings check, a table of sorts ($13, $14 and $2B) and MESSAGES. */
export function madeRom(): Uint8Array {
  const rom = new Uint8Array(0x100000);
  const words: [number, number][] = [
    [0x9f19c, 0x08ea],
    [0x9f19e, 0x0005],
    [0x8543a, 0x08aa],
    [0x8543c, 0x0005],
    [0x9ea56, 0x1568],
    [0x9eab6, 0x116a],
    [0x96380, 0x48e7],
    [0x923f2, 0x7201],
    [0xbbe16, 0x41f9],
    [0xbbe18, 0x0000],
    [0xbbe1a, 0x6534],
    [0xbbe2e, 0x0038],
    [0xbbe30, 0x0070],
    [0xbb6d8, 0x48e7],
    [0xbb6da, 0x1c30],
    [0xbb6dc, 0x162f],
    [0xbb6de, 0x001f],
    [0xbb70c, 0x0c12],
    [0xbb70e, 0x000b],
    [0xbb7aa, 0x0c10],
    [0xbb7ac, 0x002a],
    [0xbc070, 0x45f8],
    [0xbc072, 0xd448],
    [0xbc21a, 0x48e7],
    [0xbc222, 0x1638],
    [0xbc224, 0xa9df],
    [0xbc26c, 0x0038],
    [0xbc26e, 0x0070],
  ];
  for (const [at, v] of words) put16(rom, at, v);
  const sorts = 0x4000;
  put32(rom, 0x5cba, sorts);
  for (let s = 0; s < 0x100; s++) rom[sorts + s * 0x20 + 0xc] = 4;
  for (const s of [0x13, 0x14]) {
    put32(rom, sorts + s * 0x20 + 4, 0xa6c4a);
    rom[sorts + s * 0x20 + 0xc] = 5;
    rom[sorts + s * 0x20 + 0xd] = 6;
  }
  rom[sorts + 0x2b * 0x20 + 0xc] = 6;
  let at = 0x7100;
  for (const [n, text] of Object.entries(MESSAGES)) {
    put32(rom, 0x6534 + Number(n) * 4, at);
    rom.set(
      [...text].map((c) => c.charCodeAt(0)),
      at,
    );
    at += 0x100;
  }
  return rom;
}

/** Made-up work RAM: level 9, 4 by 2 blocks, a barrier (7) in block 1, a barrier (8) in block 2, a plant and a key (9) in block 6. */
export function madeRam(level = 9): Uint8Array {
  const ram = new Uint8Array(0x10000);
  const table = 0x1000;
  const data = 0x1100;
  put32(ram, 0xdcbc, 0xffff0000 | table);
  put32(ram, 0xdcc0, 0xffff0000 | data);
  put16(ram, 0xdcc4, 8);
  put16(ram, 0xae52, 4);
  for (let i = 0; i < 8; i++) put16(ram, table + i * 2, 0xffff);
  put16(ram, table + 1 * 2, 0);
  ram.set([1, 0x14, 7, 0x04, 0x8e, 0x00], data);
  put16(ram, table + 2 * 2, 0x10);
  ram.set([1, 0x14, 8, 0x04, 0x11, 0x00], data + 0x10);
  put16(ram, table + 6 * 2, 0x20);
  ram.set([2, 0x2b, 3, 0x02, 0x2c, 0x22, 0x99, 0x13, 9, 0x00, 0x4b, 0x00], data + 0x20);
  put16(ram, 0xdcc6 + 0x1a, 4);
  put16(ram, 0xdcc6 + 0x1c, 2);
  ram[0xa7d0] = level;
  put16(ram, 0xaa1a, 300);
  put16(ram, 0xaa1e, 40);
  put16(ram, 0xaa16, 56);
  put16(ram, 0xaa18, 0x380);
  return ram;
}

/** Puts a record in the first list: its routine, sort, number and place. Returns its address. */
export function record(ram: Uint8Array, n: number, routine: number, sort: number, id: number, x: number, y: number): number {
  const at = 0xb134 + n * 0x80;
  ram.fill(0, at, at + 0x80);
  put32(ram, at, (ram[0xcfb4] << 24) | (ram[0xcfb5] << 16) | (ram[0xcfb6] << 8) | ram[0xcfb7]);
  put32(ram, 0xcfb4, 0xffff0000 | at);
  put32(ram, at + 0xc, routine);
  put16(ram, at + 0x10, 0xc001);
  ram[at + 0x12] = id;
  ram[at + 0x13] = sort;
  put16(ram, at + 0x24, x);
  put16(ram, at + 0x28, y);
  return at;
}
export const clearRecords = (ram: Uint8Array) => put32(ram, 0xcfb4, 0);

export interface Fed {
  events: HookEvent[];
  watch: ReturnType<typeof glyphWatch>;
  /** The playthrough tag in force, as the app's feed holds it; a loaded position sets it. */
  tag: string;
  adopted: string[];
  /** The routines the watcher asked to be told of, by address: call one as the machine would. */
  hooks: Map<number, (m: Genesis) => void>;
  machine: Genesis;
  frame(): HookEvent[];
}

/** The watcher on a made-up machine, with a feed that names the playthrough as the app's does. */
export function fed(rom: Uint8Array, ram: Uint8Array, tag = ""): Fed {
  const events: HookEvent[] = [];
  let n = 0;
  let made = 0;
  const hooks = new Map<number, (m: Genesis) => void>();
  const r = new Int32Array(16);
  const machine = { rom, ram, cpu: { r }, onExec: (pc: number, fn: (m: Genesis) => void) => void hooks.set(pc, fn) } as unknown as Genesis;
  const f: Fed = {
    events,
    tag,
    adopted: [],
    hooks,
    machine,
    watch: undefined as never,
    frame() {
      n++;
      const before = events.length;
      f.watch.afterFrame();
      return events.slice(before);
    },
  };
  f.watch = glyphWatch(
    machine,
    {
      push: (kind, fields, data) => events.push({ frame: n, kind, fields, data: Uint8Array.from(data ?? []) }),
      get tag() {
        return f.tag;
      },
      adopt(own: string) {
        f.tag = own;
        f.adopted.push(own);
      },
    },
    () => `tides-test${++made}`,
  );
  return f;
}

/** A store in memory that counts its writes and notices, and can be made to fail. */
export function testStore(first: Record<string, Uint8Array> = {}) {
  const data = new Map<string, Uint8Array>(Object.entries(first));
  const s = {
    data,
    sets: [] as string[],
    told: 0,
    failGets: 0,
    failSets: 0,
    unreadable() {
      s.told++;
    },
    get: async (k: string) => {
      if (s.failGets > 0) {
        s.failGets--;
        throw new Error("the storage did not answer");
      }
      return data.get(k) ?? null;
    },
    set: async (k: string, b: Uint8Array) => {
      if (s.failSets > 0) {
        s.failSets--;
        throw new Error("the storage is full");
      }
      s.sets.push(k);
      data.set(k, b);
    },
    keys: async (p: string) => [...data.keys()].filter((k) => k.startsWith(p)).sort(),
  };
  return s;
}
export type Store = ReturnType<typeof testStore>;
export type Page = PageObserver<TidesViews> & { settled(): Promise<void> };
export const open = async (store: Store, rom = madeRom()) =>
  (await pagePanels.observe!({ rom, store: store as PanelStore, now: () => 0 })) as unknown as Page;
