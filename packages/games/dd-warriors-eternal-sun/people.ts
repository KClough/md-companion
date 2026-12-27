// Who stands beside the console's picture. The game keeps everybody's place (townspeople from a list in the cartridge,
// passers-by, foes and the party in work RAM), but the routines that put them in the list of things to draw leave out
// whoever is outside the console's picture. The same routines are asked again on a second processor, from the same work
// RAM, with a copy of the cartridge that leaves nobody out. The game itself is not touched.
import { Genesis } from "../../machine/src/genesis.ts";
import { u16, u32 } from "../shared/bytes.ts";

const TOWN = 0xe282;
const FOES = 0x4556;
const PARTY = 0x65aa;
const FIRES = 0xf8bc;
/** 0 in a menu or a shop, where the party and the townspeople are not drawn. */
const WALKING = 0x8f45;
/** The routines that leave people out, and in each the branches taken for somebody outside the picture. */
const ROUTINES: readonly (readonly [at: number, code: number, branches: readonly number[]])[] = [
  // The castle's townspeople ($E2FC, 28 bytes each) and the four who walk about ($8EFC, 16 bytes each).
  [TOWN, 0x4a388f3d, [0xe2c8, 0xe2cc, 0xe2d2, 0xe2d6, 0xe97e, 0xe984, 0xe98c, 0xe992]],
  // The foes ($8F76 and $9384).
  [FOES, 0x4a78a324, [0x45b4, 0x45ba, 0x45c6, 0x45cc]],
  // The four of the party.
  [
    PARTY,
    0x4a389153,
    [0x65c0, 0x65c6, 0x65ce, 0x65d4, 0x660a, 0x6610, 0x6618, 0x661e, 0x6654, 0x665a, 0x6662, 0x6668, 0x669e, 0x66a4, 0x66ac, 0x66b2],
  ],
  // The fires.
  [FIRES, 0x48e73e30, [0xf8ee, 0xf8f2, 0xf8f8, 0xf8fc]],
];
/** Puts one thing in the list: d0 its place, d1 its order and attribute, a0 its pieces, a1 the camera if it has its own. */
const ADD = 0xac16;
/** Asks for a transfer to video memory: d0 the kind (2 for tiles), d1 where and how many words, a0 from where. */
const SEND = 0xab9e;
/** Given with a thing fixed to the picture (a hand, a cursor), whose place is not in the world. */
const FIXED = 0x659e;
/** Empty the list of things to draw. */
const EMPTIES = [0x6308, 0x6324];
/** The list becomes the chip's sprites; a0 is the camera. */
const BUILD = 0xb126;
const CAMERA = 0x8648;
const COUNT = 0x8826;
const ORDER = 0x882a;
/** A passer-by who meets the party speaks, and waits for a button: not in the copy. */
const GREET = 0xeac8;
/**
 * Which of five idlers are about, a bit each from the lowest: chosen from the camera's place when the first of them comes
 * near, 0 until then. Nobody can know it sooner, so until then the copy is told that none of them is.
 */
const IDLERS = 0x8ee0;
const NOP = 0x4e71;
const RTS = 0x4e75;
const TILES = 2048;
const MAX = 256;
const STEPS = 40000;

const s16 = (v: number): number => (v << 16) >> 16;

interface Thing {
  x: number;
  y: number;
  /** The game draws from the least up: the lower somebody stands, the further in front. */
  order: number;
  attr: number;
  pieces: number;
  /** Its pieces, copied from where `pieces` points. */
  data: Uint8Array;
}
interface Sent {
  to: number;
  bytes: Uint8Array;
}

/** A list of pieces: their count less one, the whole's width and height, and four words for each. */
function piecesAt(rom: Uint8Array, ram: Uint8Array, address: number): Uint8Array {
  const from = address >= 0xff0000 ? ram : rom;
  const at = address >= 0xff0000 ? address & 0xffff : address;
  const count = Math.min(79, s16(u16(from, at)) + 1);
  return from.slice(at, at + 6 + 8 * Math.max(0, count));
}

/** One finished list. */
class Shot {
  /** The game's own sprites as the chip should have them: y, size, attribute, x. */
  readonly own = new Uint16Array(80 * 4);
  ownCount = 0;
  /** 1 for a sprite of somebody in the world, not of a hand or a cursor fixed to the picture. */
  readonly world = new Uint8Array(80);
  /** Everybody, those the game drew too, so that who stands before whom is right: as MapSource.extraEntry. */
  readonly entries = new Int16Array(MAX * 4);
  count = 0;
  /** Tiles the game sends only for somebody in its picture. */
  readonly bank = new Uint8Array(TILES * 32);
}

export class People {
  private shown = new Shot();
  private sent = new Shot();
  private next = new Shot();
  private readonly found = new Map<number, Thing[]>();
  private uploads: Sent[] = [];
  private finished = false;
  /** `sent` holds a list that has not been seen on the chip yet. */
  private arrived = false;
  private onScreen = false;
  private watching = false;
  private frame = -2;
  private twin: Genesis | null = null;
  private catching: Thing[] = [];
  private readonly known: boolean;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    const { rom } = machine;
    // Only where the cartridge holds the code this was read from.
    this.known =
      ROUTINES.every(([at, code]) => u32(rom, at) === code) &&
      u32(rom, ADD) === 0x48e73030 &&
      u32(rom, SEND) === 0x48e73c00 &&
      u32(rom, GREET) === 0x2f084a38;
    if (!this.known) return;
    for (const [at] of ROUTINES) machine.onExec(at, () => this.watching && this.ask(at));
    for (const at of EMPTIES)
      machine.onExec(at, () => {
        this.found.clear();
        this.uploads = [];
      });
    machine.onExec(BUILD, (m) => this.watching && (m.cpu.r[8] & 0xffff) === CAMERA && this.build());
  }

  get entries(): Int16Array {
    return this.shown.entries;
  }
  get count(): number {
    return this.onScreen ? this.shown.count : 0;
  }
  get bank(): Uint8Array {
    return this.shown.bank;
  }
  /** Is sprite `i` of the chip's list somebody the entries hold too? */
  covers(i: number): boolean {
    return this.onScreen && i < this.shown.ownCount && this.shown.world[i] === 1;
  }

  /** Before each frame: a list finished by now goes to the chip in the blank the frame begins with. */
  step(watching: boolean): void {
    const { frame } = this.machine;
    this.watching = watching && this.known;
    // After a jump (a load, a rewind) the lists belong to another moment: they are made again from the memory as it is.
    if (this.watching && frame !== this.frame + 1) {
      this.found.clear();
      this.uploads = [];
      this.shown.ownCount = 0;
      if (this.machine.ram[WALKING]) for (const at of [TOWN, PARTY]) this.ask(at);
      this.ask(FOES);
      this.build();
    }
    if (this.finished) {
      [this.sent, this.next] = [this.next, this.sent];
      this.finished = false;
      this.arrived = true;
    }
    this.frame = this.watching ? frame : -2;
  }

  /** As the first line is drawn: the list whose sprites the chip has now, or none. */
  settle(table: number): void {
    this.onScreen = false;
    if (!this.watching) return;
    if (this.arrived && this.matches(this.sent, table)) {
      [this.shown, this.sent] = [this.sent, this.shown];
      this.arrived = false;
      this.onScreen = true;
    } else this.onScreen = this.matches(this.shown, table);
  }

  private matches(shot: Shot, table: number): boolean {
    const { vram } = this.machine.vdp;
    const { own, ownCount } = shot;
    if (ownCount === 0) return false;
    for (let i = 0, at = table; i < ownCount; i++, at += 8) {
      if (u16(vram, at) !== own[i * 4] || vram[at + 2] !== own[i * 4 + 1]) return false;
      if (u16(vram, at + 4) !== own[i * 4 + 2] || u16(vram, at + 6) !== own[i * 4 + 3]) return false;
      if ((vram[at + 3] === 0) !== (i === ownCount - 1)) return false;
    }
    return true;
  }

  /** Runs one of the routines on the second processor and keeps everybody it names. */
  private ask(at: number): void {
    const live = this.machine;
    this.twin ??= this.makeTwin();
    const { ram, cpu } = this.twin;
    ram.set(live.ram);
    if (u32(ram, IDLERS) === 0) ram[IDLERS] = 0x80;
    this.catching = [];
    cpu.r.set(live.cpu.r);
    // A return address of 0 on the stack, below the game's own.
    const sp = ((live.cpu.r[15] & 0xffff) - 0x104) & 0xfffe;
    ram.fill(0, sp, sp + 4);
    cpu.r[15] = 0xffff0000 | sp;
    cpu.setSR(0x2700);
    cpu.pc = at;
    for (let steps = 0; cpu.pc !== 0 && steps < STEPS && !cpu.halted; steps++) {
      if (cpu.pc === ADD) this.catchThing(this.twin);
      else if (cpu.pc === SEND) this.catchUpload(this.twin);
      cpu.step();
    }
    if (cpu.pc === 0) this.found.set(at, this.catching);
  }

  private makeTwin(): Genesis {
    const rom = this.machine.rom.slice();
    const put = (at: number, word: number) => {
      rom[at] = word >> 8;
      rom[at + 1] = word & 255;
    };
    for (const [, , branches] of ROUTINES)
      for (const at of branches) {
        // A short branch carries its distance in the word; a long one in the next.
        if (rom[at + 1] === 0) put(at + 2, NOP);
        put(at, NOP);
      }
    put(ADD, RTS);
    put(SEND, RTS);
    put(GREET, RTS);
    return new Genesis(rom);
  }

  private catchThing({ rom, ram, cpu: { r } }: Genesis): void {
    const pieces = r[8] & 0xffffff;
    const data = piecesAt(rom, ram, pieces);
    this.catching.push({ x: s16(r[0] >> 16), y: s16(r[0]), order: s16(r[1] >> 16), attr: r[1] & 0xffff, pieces, data });
  }

  private catchUpload({ rom, ram, cpu: { r } }: Genesis): void {
    if ((r[0] & 0xffff) !== 2) return;
    const from = r[8] & 0xffffff;
    const source = from >= 0xff0000 ? ram : rom;
    const first = from >= 0xff0000 ? from & 0xffff : from;
    this.uploads.push({ to: (r[1] >>> 16) & 0xffff, bytes: source.slice(first, first + (r[1] & 0xffff) * 2) });
  }

  /** The game's list is finished: the same list with those it left out, each at the place it would have had. */
  private build(): void {
    const { ram } = this.machine;
    const shot = this.next;
    shot.ownCount = shot.count = 0;
    const fresh = new Uint8Array(TILES);
    for (const { to, bytes } of this.uploads) {
      if (to + bytes.length > shot.bank.length) continue;
      shot.bank.set(bytes, to);
      fresh.fill(1, to >> 5, (to + bytes.length + 31) >> 5);
    }
    const everybody: Thing[] = [];
    // Everybody has pieces of their own, so where those are says who it is.
    const drawn = new Set<number>();
    for (let i = 0, n = Math.min(40, u16(ram, COUNT)); i < n; i++) {
      const at = u16(ram, ORDER + i * 2);
      const own = u32(ram, at + 12);
      if (own !== 0 && own !== FIXED) return;
      const pieces = u32(ram, at + 8) & 0xffffff;
      const thing = {
        x: s16(u16(ram, at)),
        y: s16(u16(ram, at + 2)),
        order: s16(u16(ram, at + 6)),
        attr: u16(ram, at + 4),
        pieces,
        data: piecesAt(this.machine.rom, ram, pieces),
      };
      const fixed = own === FIXED;
      this.pieces(thing, fixed ? 128 : u16(ram, CAMERA), fixed ? 128 : u16(ram, CAMERA + 2), (y, size, attr, x) => {
        if (shot.ownCount >= 79) return;
        shot.world[shot.ownCount] = fixed ? 0 : 1;
        shot.own.set([y, size, attr, x], shot.ownCount++ * 4);
      });
      if (fixed) continue;
      everybody.push(thing);
      drawn.add(thing.pieces);
    }
    for (const things of this.found.values()) for (const t of things) if (!drawn.has(t.pieces)) everybody.push(t);
    // A stable sort: the game puts a newcomer after those of the same order.
    everybody.sort((a, b) => a.order - b.order);
    for (const thing of everybody)
      this.pieces(thing, u16(ram, CAMERA), u16(ram, CAMERA + 2), (y, size, attr, x) => {
        if (shot.count >= MAX) return;
        shot.entries.set([s16(x) - 128, s16(y) - 128, fresh[attr & 2047] ? size | 0x100 : size, attr], shot.count++ * 4);
      });
    this.finished = true;
  }

  /** The pieces of one thing, as the game's own builder ($B05E) makes them. */
  private pieces(thing: Thing, cameraX: number, cameraY: number, put: (y: number, size: number, attr: number, x: number) => void): void {
    const from = thing.data;
    const width = u16(from, 2);
    const height = u16(from, 4);
    const added = thing.attr & 0xf800;
    for (let at = 6; at + 8 <= from.length; at += 8) {
      const size = from[at + 2];
      let dy = u16(from, at);
      if (added & 0x1000) dy = height - dy - ((size & 3) + 1) * 8;
      const word = u16(from, at + 4);
      let attr = (word & 0x9fff) ^ added;
      if (word & 0x6000) attr = (attr & 0x9fff) | (word & 0x6000);
      let dx = u16(from, at + 6);
      if (added & 0x800) dx = width - dx - (((size >> 2) & 3) + 1) * 8;
      const x = (thing.x - cameraX + 128 + dx) & 0xffff;
      put((thing.y - cameraY + 128 + dy) & 0xffff, size, attr, x || 1);
    }
  }
}
