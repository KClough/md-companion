// SPDX-License-Identifier: GPL-3.0-only
// Makes fuzzing ROMs for compare.ts from random numbers, without any game data. They also reach what few games use. The
// same seed makes the same ROM.
//
//   node native/tools/trialrom.ts processor <file> [seed]        every 68000 instruction, sensible or not
//   node native/tools/trialrom.ts video <file> [seed] [region]   the VDP's modes, DMA and counters; region U or E

import { writeFileSync } from "node:fs";

const [kind, file, seedText = "1", region = "U"] = process.argv.slice(2);
if (!file || (kind !== "processor" && kind !== "video")) {
  console.error("trialrom.ts processor|video <file> [seed] [region]");
  process.exit(2);
}

let state = Number(seedText) * 2654435761 || 1;
/** A whole number below `n` (xorshift). */
function random(n: number): number {
  state ^= state << 13;
  state ^= state >>> 17;
  state ^= state << 5;
  return (state >>> 0) % n;
}
const one = <T>(of: readonly T[]): T => of[random(of.length)];
const word = () => random(0x10000);

const rom = new DataView(new ArrayBuffer(1 << 21));
let at = 0;
const put = (...words: number[]) => {
  for (const w of words) {
    rom.setUint16(at, w & 0xffff);
    at += 2;
  }
};
const long = (v: number) => [(v >>> 16) & 0xffff, v & 0xffff];

/** The header and a vector table that sends every exception to `handler`. */
function begin(start: number, handler: number) {
  put(...long(0xffe000), ...long(start));
  while (at < 0x100) put(...long(handler));
  for (const [place, text] of [
    [0x100, "SEGA MEGA DRIVE "],
    [0x150, "TRIAL"],
    [0x1f0, region],
  ] as const)
    for (const [i, c] of [...text.padEnd(place === 0x1f0 ? 3 : 16)].entries()) rom.setUint8(place + i, c.charCodeAt(0));
}

// One block of 64 bytes for each instruction: it stores its number, sets every register, runs the instruction, and jumps
// to code that saves the registers and flags. Any exception, the vertical interrupt included, continues with the next
// block, so that no instruction can stop the program for long.

const BLOCKS = 0x10000;
const COUNT = 8192;
const REGISTERS = BLOCKS + COUNT * 64;
const NUMBER = 0xfff000;
const STACK = 0xfff004;

/**
 * Not used: STOP, which would only wait; jumps and returns, which would go to random addresses and are tested by every
 * game; what could leave an odd stack pointer, with which the next exception halts the processor (double bus fault);
 * and illegal forms that the TypeScript console does not trap at once: a MOVE to a destination that is not alterable, a
 * byte access to an address register, and the three undefined addressing modes.
 */
function leftOut(op: number): boolean {
  const group = op >> 12;
  const [register, mode] = [(op >> 9) & 7, (op >> 6) & 7];
  if (
    [0x4e72, 0x4e73, 0x4e75, 0x4e77].includes(op) ||
    (op & 0xff80) === 0x4e80 ||
    ((op & 0x3f) > 0x3c && ![6, 7, 10, 14, 15].includes(group))
  )
    return true;
  if (group >= 1 && group <= 3) return (mode === 7 && register > 1) || (mode === 1 && (register === 7 || group === 1));
  if (group === 4) return (mode === 7 && register === 7) || (op & 0xfff0) === 0x4e50 || (op & 0xff80) === 0x4c80;
  if (group === 5) return (op & 0x3f) === 0x0f;
  if (group === 9 || group === 13) return (mode & 3) === 3 && register === 7;
  return (op & 0xf130) === 0xc100 && (register === 7 || (op & 7) === 7); // EXG
}

function any(make = word): number {
  const op = make();
  return leftOut(op) ? any(make) : op;
}

function processor() {
  const KEEP = 0x240;
  const NEXT = 0x280;
  begin(0x200, NEXT);
  at = 0x200;
  // VDP registers: mode 5, vertical interrupt. Then random numbers into $FF2000-$FF7FFF.
  put(0x33fc, 0x8004, 0x00c0, 0x0004, 0x33fc, 0x8174, 0x00c0, 0x0004);
  put(0x41f9, ...long(REGISTERS), 0x43f9, ...long(0xff2000), 0x303c, 0x17ff);
  put(0x22d8, 0x51c8, 0xfffc, 0x42b9, ...long(NUMBER), 0x4ef9, ...long(BLOCKS));
  at = KEEP;
  // move.w sr,-(a7); movem.l d0-d7/a0-a6,-(a7); then 64 bytes from there to $FF8000 + 64 * (number & 255)
  put(0x40e7, 0x48e7, 0xfffe, 0x2039, ...long(NUMBER), 0xed88, 0x0280, ...long(0x3fc0), 0x41f9, ...long(0xff8000));
  put(0xd1c0, 0x720f, 0x20df, 0x51c9, 0xfffc);
  while (at < NEXT) put(0x4e71);
  put(
    0x4ff9,
    ...long(0xffe000),
    0x2039,
    ...long(NUMBER),
    0x5280,
    0x0280,
    ...long(COUNT - 1),
    0xed88,
    0x0680,
    ...long(BLOCKS),
    0x2040,
    0x4ed0,
  );
  for (let i = 0; i < COUNT; i++) {
    at = BLOCKS + i * 64;
    put(0x23fc, ...long(i), ...long(NUMBER), 0x4ff9, ...long(0xffe000), 0x4cf9, 0x7fff, ...long(REGISTERS + i * 64));
    put(0x46fc, 0x2300 | random(32));
    // Four more words, as operands or as further instructions: often an address in work RAM or a short displacement.
    const inRam = () => any(() => 0x2000 + random(0x2f00) * 2);
    put(any(), one([0x00ff, any()]), one([inRam(), any()]), one([0x00ff, any()]), inRam());
    put(0x4e71, 0x23cf, ...long(STACK), 0x4ff9, ...long(0xffdf00), 0x4ef9, ...long(KEEP));
    at = REGISTERS + i * 64;
    for (let r = 0; r < 8; r++) put(...long(one([random(2 ** 32), random(64), -random(0x9000), random(0x10000) << 16])));
    for (let r = 0; r < 7; r++) put(...long((random(256) << 24) | ((0xff2000 + random(0x5f00)) & (random(8) ? ~1 : ~0))));
  }
}

// A list of words for the VDP's two ports, which is repeated for ever. After some of them the program waits, and then
// stores the HV counter and the status.

const LIST = 0x1000;
const DATA = 0;
const CONTROL = 4;

function video() {
  begin(0x200, 0x280);
  at = 0x200;
  put(0x43f9, ...long(0xc00000), 0x45f9, ...long(0xff1000));
  const again = at;
  put(0x41f9, ...long(LIST), 0x46fc, 0x2300);
  const loop = at;
  // move.w (a0)+,d0; bmi wait; move.w (a0)+,0(a1,d0.w); bra loop
  put(0x3018, 0x6b06, 0x3398, 0x0000, 0x60f6);
  // move.w (a0)+,d2; dbra d2,itself; the counters and the status to (a2)+, which stays in 8 KB
  put(0x3418, 0x51ca, 0xfffe, 0x34e9, 0x0008, 0x34e9, 0x0004, 0x320a, 0x0241, 0x1ffe, 0x45f9, ...long(0xff1000), 0xd4c1);
  put(0x0c40, 0xffff, 0x6700, again - at - 6, 0x6000, loop - at - 10);
  at = 0x280;
  // Interrupts: store the HV counter from $FF4000 on, and return.
  put(0x5279, ...long(0xff0000), 0x3e39, ...long(0xff0000), 0x0247, 0x0ffe, 0x47f9, ...long(0xff4000), 0xd6c7, 0x36a9, 0x0008, 0x4e73);

  const set = (r: number, v: number) => put(CONTROL, 0x8000 | (r << 8) | v);
  const go = (code: number, address: number) =>
    put(CONTROL, ((code & 3) << 14) | (address & 0x3fff), CONTROL, ((code & 0x3c) << 2) | (address >> 14));
  const wait = (rounds: number) => put(0x8000, rounds);
  const [VRAM, CRAM, VSRAM, COPY] = [1, 3, 5, 0x20];
  // 320 or 256 pixels, the same for the whole cartridge: in a frame that has both, the TypeScript machine draws the
  // sprites of every line by the limits of the first line's width.
  const width = one([0x81, 0x00]);
  /** Random values for the registers that affect the picture. */
  const shapes: [number, () => number][] = [
    [0, () => 0x04 | (random(2) << 4) | (random(4) ? 0 : 0x20)],
    [1, () => 0x74 | (random(3) ? 0 : 0x08)],
    [2, () => random(8) << 3],
    [3, () => random(32) << 1],
    [4, () => random(8)],
    [5, () => random(128)],
    [7, () => random(64)],
    [10, () => one([0, 1, 7, 40, 255])],
    [11, () => random(8)],
    [12, () => width | one([0x00, 0x00, 0x08, 0x06, 0x0e, 0x02])],
    [13, () => random(64)],
    [16, () => one([0x00, 0x01, 0x10, 0x11, 0x03, 0x30])],
    [17, () => random(32) | (random(2) << 7)],
    [18, () => random(32) | (random(2) << 7)],
  ];
  at = LIST;
  for (const [r, v] of [
    [0, 4],
    [1, 0x34],
    [5, 0x60],
    [10, 255],
    [15, 2],
  ])
    set(r, v);
  go(VRAM, 0);
  for (let i = 0; i < 0x8000; i++) put(DATA, random(3) ? word() : 0);
  while (at < rom.byteLength - 0x800) {
    for (let i = random(4); i >= 0; i--) {
      const [r, v] = one(shapes);
      set(r, v());
    }
    const what = random(8);
    if (what < 3) {
      // Some sprites on the screen, linked in turn, at one of the possible addresses of the sprite table.
      go(VRAM, 0xc000 + (random(4) << 9));
      set(5, 0x60 | random(4));
      const first = random(4);
      for (let i = 0; i < 40; i++) {
        put(DATA, 100 + random(300), DATA, (random(16) << 8) | (i + 1 + first), DATA, word(), DATA, random(12) ? 100 + random(400) : 0);
      }
    } else if (what === 3) {
      go(CRAM, random(64) * 2);
      for (let i = random(64); i >= 0; i--) put(DATA, word());
    } else if (what === 4) {
      go(VSRAM, random(40) * 2);
      for (let i = random(40); i >= 0; i--) put(DATA, word());
    } else if (what === 5) {
      const length = 1 + random(0x400);
      set(19, length & 255);
      set(20, length >> 8);
      set(21, random(256));
      set(22, random(256));
      const from = random(4);
      set(23, one([from, from, 0x7f, 0x80, 0xc0]));
      set(15, one([2, 2, 1, 4]));
      go(COPY | one([VRAM, VRAM, CRAM, VSRAM]), word());
      put(DATA, word());
      set(15, 2);
    } else {
      go(VRAM, word());
      for (let i = random(64); i >= 0; i--) put(DATA, word());
    }
    wait(random(3) ? random(400) : random(20000));
  }
  put(0xffff, 0);
}

if (kind === "processor") processor();
else video();
writeFileSync(file, new Uint8Array(rom.buffer));
