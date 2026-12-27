// What stands past the edges of the console's picture. The game moves everything up to 96 pixels outside it and leaves
// out only the pieces its own picture has no room for: those are taken down as the game goes through them. What is
// further off still waits in the room's list. Each of these is woken early on a second processor, with a copy of work
// RAM, by the game's own routines, to see how it stands; it stands still until the game wakes it. The console's memory is only read.
//
// The game sends the tiles of a stretch of level when the player crosses a line at its start. What stands beyond such a
// line gets its tiles from the cartridge, into a bank of our own.
import type { Genesis } from "../../machine/src/genesis.ts";
import { s8, u16, u32 } from "../shared/bytes.ts";
import { scratchCpu } from "../shared/scratchcpu.ts";
import { CAMERA_X, CAMERA_Y, LEVEL, PLAYER_X, PLAYER_Y, ROOM, sameCode, TAKEN, things, type Thing } from "./level.ts";

/** The list of sprites is begun; the pieces of one thing (D7) are gone through, A1 at its picture; the picture is sent. */
const BEGINS = 0x1b4ba;
const ONE = 0x1b5a0;
const SENT = 0x4926;
/** That thing's number, and its place counted from the picture's. */
const NUMBER = 0x8044;
const FROM_X = 0x803e;
const FROM_Y = 0x8040;
/** 64 things: in use, their pictures, and their places in 16 and 16 bits. The first 16 are the player's and their helpers'. */
const USED = 0x8862;
const COUNT = 64;
const OWN = 16;
const PICTURE = 0x8322;
const X = 0x8ca2;
const Y = 0x8da2;
/** Lines between a piece's place and the chip's. */
const RISE = 11;
/** The room goes by its height, not its length ($1A7FA); the edges things are woken at ($73BC). */
const TALL = 0x8080;
const AHEAD = 0x160;
const ASIDE = 0x60;
const BELOW = 0x140;
const ABOVE = 0x40;
/** Takes the entry at A0 out of the list, with its number beside; gives the thing D7 its turn. */
const TAKE = 0x1a898;
const ENTRY_NUMBER = 0x80e2;
const TURN = 0x13334;
const TURN_NUMBER = 0x8065;
const TURNS = 4;
const STEPS = 6000;
/** Waking takes a while: this many in one frame. */
const AT_ONCE = 3;
/** Kinds in the lists that are no things: a mark, and the line at which tiles are sent. */
const MARK = 1;
const LINE = 8;
/** The tiles under way ($1BBE8), and what each number sends: a place in video memory, one in the cartridge and a length. */
const TILES = 0x8ef2;
const SENDS = 0x1bc3e;

const MAX = 400;
/** An entry's tiles come from the view's own bank. */
const OWN_TILES = 0x100;
const SQUARE = 5;

/** A piece: place, and the chip's word for it. */
type Pieces = number[];

export class FarSprites {
  /** Four numbers a sprite, as MapSource.extraEntry. */
  readonly entries = new Int16Array(MAX * 4);
  count = 0;
  /** Their tiles, laid out as in video memory. */
  readonly tiles = new Uint8Array(0x10000);
  /** Pixels round the console's picture. */
  left = 0;
  right = 0;
  top = 0;
  bottom = 0;
  /** The picture's place as it was last sent. */
  readonly sent = { x: 0, y: 0 };
  private making: Pieces = [];
  private known: Pieces = [];
  private readonly machine: Genesis;
  private readonly held = new Map<number, number>();
  private used = 1;
  private where = -1;
  private list: Thing[] = [];
  private lines: Thing[] = [];
  private readonly poses = new Map<number, Pieces | null>();
  private second: ReturnType<typeof scratchCpu> | null = null;

  constructor(machine: Genesis) {
    this.machine = machine;
    if (!sameCode(machine.rom)) return;
    machine.onExec(BEGINS, () => {
      this.making = [];
    });
    machine.onExec(ONE, () => this.take());
    machine.onExec(SENT, () => {
      this.known = this.making;
      this.sent.x = u16(machine.ram, CAMERA_X);
      this.sent.y = u16(machine.ram, CAMERA_Y);
    });
  }

  /** The picture before this one belongs to another moment. */
  forget(): void {
    this.making = [];
    this.known = [];
    this.sent.x = u16(this.machine.ram, CAMERA_X);
    this.sent.y = u16(this.machine.ram, CAMERA_Y);
  }

  /** The game's own sum for each piece of a thing, for those it leaves out ($1B5A8). */
  private take(): void {
    const { ram, rom, cpu } = this.machine;
    const picture = cpu.r[9] & 0xffffff;
    if (picture >= rom.length - 512) return;
    const [fromX, fromY] = [(u16(ram, FROM_X) << 16) >> 16, (u16(ram, FROM_Y) << 16) >> 16];
    const number = ram[NUMBER];
    const [placeX, placeY] = [u16(ram, X + number * 4), u16(ram, Y + number * 4)];
    for (let n = rom[picture], at = picture + 1; n > 0; n--, at += 4) {
      const [y, x] = [fromY + s8(rom, at), fromX + s8(rom, at + 1)];
      if (y >= -16 && y <= 0xef && x >= -16 && x <= 0x10f) continue;
      this.making.push(x, y - RISE, word(rom, at), placeX, placeY);
    }
  }

  /** Lays out what the picture being drawn leaves out. */
  step(): void {
    this.count = 0;
    if (this.left + this.right + this.top + this.bottom === 0) return;
    this.enter();
    const { known } = this;
    for (let i = 0; i < known.length; i += 5) this.add(known[i], known[i + 1], known[i + 2], known[i + 3], known[i + 4]);
    this.waiting();
  }

  /** A new room: its list, and the tiles kept for the last one go. */
  private enter(): void {
    const { ram, rom } = this.machine;
    const where = u16(ram, LEVEL) * 256 + ram[TALL];
    if (where === this.where) return;
    this.where = where;
    const all = things(rom, ram[LEVEL], ram[ROOM]);
    this.list = all.filter((t) => t.kind !== MARK && t.kind !== LINE);
    // Most lines stand upright; in a tall room most lie flat.
    this.lines = all.filter((t) => t.kind === LINE && (t.value === 1) === (ram[TALL] !== 0));
    this.poses.clear();
    this.held.clear();
    this.used = 1;
  }

  private add(x: number, y: number, entry: number, placeX: number, placeY: number): void {
    if (this.count >= MAX || x >= 256 + this.right || x + 16 <= -this.left || y >= 224 + this.bottom || y + 16 <= -this.top) return;
    const own = this.tile(entry & 0x7ff, this.sending(placeX, placeY));
    this.entries.set([x, y, SQUARE | (own < 0 ? 0 : OWN_TILES), own < 0 ? entry : (entry & 0xf800) | own], this.count++ * 4);
  }

  /** The tiles the game will have sent by the time the player gets to this place, or -1 for those it has now. */
  private sending(x: number, y: number): number {
    const { ram } = this.machine;
    const tall = ram[TALL] !== 0;
    const [to, from] = tall ? [y, u16(ram, PLAYER_Y)] : [x, u16(ram, PLAYER_X)];
    let last = -1;
    let far = 0;
    for (const line of this.lines) {
      const at = tall ? line.y : line.x;
      // The last line on the way there.
      if (to >= from ? at <= from || at > to : at >= from || at < to) continue;
      if (last < 0 || Math.abs(at - from) > far) [last, far] = [line.flags, Math.abs(at - from)];
    }
    return last === ram[TILES] ? -1 : last;
  }

  /** The place in our bank of the four tiles a piece has among those a number sends, or -1 to take them from video memory. */
  private tile(tile: number, sends: number): number {
    if (sends < 0) return -1;
    const { rom } = this.machine;
    const key = sends * 0x800 + tile;
    const held = this.held.get(key);
    if (held !== undefined) return held;
    let source = -1;
    for (let at = u32(rom, SENDS + sends * 4); at < rom.length - 8 && u16(rom, at) !== 0xffff; at += 8) {
      const from = tile * 32 - u16(rom, at);
      if (from >= 0 && from < u16(rom, at + 6)) source = u32(rom, at + 2) + from;
    }
    let first = -1;
    if (source >= 0 && source + 128 <= rom.length && this.used + 4 <= 0x800) {
      first = this.used;
      this.used += 4;
      this.tiles.set(rom.subarray(source, source + 128), first * 32);
    }
    this.held.set(key, first);
    return first;
  }

  /** What the game has not taken out of the list yet, as it will stand once it has. */
  private waiting(): void {
    const { ram } = this.machine;
    const { x: cameraX, y: cameraY } = this.sent;
    const tall = ram[TALL] !== 0;
    let woken = 0;
    for (const t of this.list) {
      if (ram[TAKEN + t.index] !== 0) continue;
      const [x, y] = [t.x - cameraX, t.y - cameraY];
      if (x > 256 + this.right + 64 || x < -this.left - 64 || y > 224 + this.bottom + 64 || y < -this.top - 64) continue;
      // Nearer than the game's own edge it is gone for now: it walked away.
      if (tall ? y >= -ABOVE && y < BELOW : x >= -ASIDE && x < AHEAD) continue;
      let pose = this.poses.get(t.index);
      if (pose === undefined) {
        if (woken++ >= AT_ONCE) return;
        pose = this.wake(t);
        this.poses.set(t.index, pose);
      }
      if (pose) for (let i = 0; i < pose.length; i += 3) this.add(x + pose[i], y + pose[i + 1], pose[i + 2], t.x, t.y);
    }
  }

  private wake(t: Thing): Pieces | null {
    const { ram, rom } = this.machine;
    this.second ??= scratchCpu(rom);
    const { bytes, cpu, ok } = this.second;
    bytes.set(ram);
    bytes.fill(0, USED + OWN, USED + COUNT);
    bytes.fill(0, PICTURE + OWN * 4, PICTURE + COUNT * 4);
    bytes[TAKEN + t.index] = 0;
    bytes[ENTRY_NUMBER] = t.index;
    cpu.r[8] = t.entry;
    if (!this.call(TAKE)) return this.failed();
    for (let turn = 0; turn < TURNS; turn++) {
      bytes[TURN_NUMBER] = OWN;
      cpu.r[7] = OWN;
      if (!this.call(TURN) || !ok()) return this.failed();
      // Marks and things for another day take themselves off at once.
      if (bytes[USED + OWN] === 0) return null;
      const picture = u32(bytes, PICTURE + OWN * 4) & 0xffffff;
      if (picture === 0 || picture >= rom.length - 512) continue;
      const pose: Pieces = [];
      const [dx, dy] = [u16(bytes, X + OWN * 4) - t.x, u16(bytes, Y + OWN * 4) - t.y];
      for (let n = rom[picture], at = picture + 1; n > 0; n--, at += 4)
        pose.push(dx + s8(rom, at + 1), dy + s8(rom, at) - RISE, word(rom, at));
      return pose;
    }
    return null;
  }

  private failed(): null {
    this.second = null;
    return null;
  }

  private call(pc: number): boolean {
    const { cpu, bytes } = this.second!;
    const stack = 0xfff0;
    bytes.fill(0, stack, stack + 4);
    cpu.r[15] = 0xff0000 | stack;
    cpu.pc = pc;
    for (let steps = 0; cpu.pc !== 0 && steps < STEPS && !cpu.halted; steps++) cpu.step();
    return cpu.pc === 0;
  }
}

/** The chip's word for a piece: the picture's tiles lie in rows of eight pairs ($1B622). */
function word(rom: Uint8Array, at: number): number {
  const both = (rom[at + 3] << 8) | rom[at + 2];
  return (both & 0xffe0) | ((both & 15) * 2);
}
