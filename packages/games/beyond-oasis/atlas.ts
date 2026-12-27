// The rooms of the island and its dungeons: how they join, and what is in each.
//
// A room's ground and what is put in it (chests, doors with their locks, switches, the places a spirit
// comes from) are read from the player's own ROM while the app runs; nothing of it is stored here. Every
// room has a record (its packed ground at +4) and a list of byte orders that fills it. Both are found by
// the code that looks them up, which is the same in all six builds.
// Where the rooms lie beside each other and which door leads where is in the two lists below, worked out
// from the tests each room's own routine makes on Ali's place.
import { s16, u16, u32 } from "../shared/bytes.ts";

/** Something put in a room; `flag` tells whether it is done with (opened, unlocked). */
export interface Thing {
  type: number;
  x: number;
  y: number;
  flag: Flag | null;
  /** A chest's item and its uses. */
  item: number;
  uses: number;
  /** It comes only once the foes are beaten or something in the room is done. */
  later: "foes" | "deed" | null;
}
/** A bit in one of the game's three banks: 1 kept for good, 2 until the place is left, 3 until the room is left. */
export interface Flag {
  bank: 1 | 2 | 3;
  bit: number;
}
export interface Ground {
  width: number;
  height: number;
  /** One cell to 8 by 8 pixels, as the game has them. */
  cells: Uint8Array;
}
export interface Rooms {
  ground(room: number): Ground | null;
  things(room: number): Thing[];
}

const BANKS = [0, 0x0dbc, 0x0e1c, 0x0e2c];
export const flagSet = (ram: Uint8Array, f: Flag | null): boolean => !!f && (ram[BANKS[f.bank] + (f.bit >> 3)] & (1 << (f.bit & 7))) !== 0;

function find(rom: Uint8Array, bytes: number[], from: number, to: number): number {
  for (let at = from; at < to; at += 2) if (bytes.every((b, i) => rom[at + i] === b)) return at;
  return -1;
}

/** The game's first packing: runs, repeats and copies in blocks that say their own length. */
function unpackBlocks(rom: Uint8Array, at: number, limit: number): number[] {
  const out: number[] = [];
  const copy = (from: number, count: number) => {
    for (let i = 0; i < count; i++) out.push(out[from + i] ?? 0);
    return from + count;
  };
  for (;;) {
    const end = at + (rom[at] | (rom[at + 1] << 8));
    at += 2;
    while (at < end && out.length < limit) {
      const c = rom[at++];
      if (c & 0x80) {
        let from = copy(out.length - (((c & 0x1f) << 8) | rom[at++]), ((c >> 5) & 3) + 4);
        while (at < end && (rom[at] & 0xe0) === 0x60) from = copy(from, rom[at++] & 0x1f || 256);
      } else if (c & 0x40) {
        const n = (c & 0x10 ? ((c & 0x2f) << 8) | rom[at++] : c & 0x2f) + 4;
        const b = rom[at++];
        for (let i = 0; i < n; i++) out.push(b);
      } else {
        const n = c & 0x20 ? ((c & 0x1f) << 8) | rom[at++] : c & 0x1f;
        for (let i = 0; i < n; i++) out.push(rom[at++]);
      }
    }
    if (out.length >= limit || rom[at++] === 0) return out;
  }
}

/** The other packing, a stream of single bits between its bytes. */
function unpackBits(rom: Uint8Array, at: number, limit: number): number[] {
  const out: number[] = [];
  at += 3;
  let bits = rom[at++];
  let left = 8;
  const bit = () => {
    if (!left) {
      bits = rom[at] | (rom[at + 1] << 8);
      at += 2;
      left = 16;
    }
    const b = bits & 1;
    bits >>= 1;
    left--;
    return b;
  };
  const take = (count: number) => {
    let v = 0;
    for (let i = 0; i < count; i++) v = (v << 1) | bit();
    return v;
  };
  while (out.length < limit && at < rom.length) {
    if (!bit()) {
      out.push(rom[at++]);
      continue;
    }
    const wide = bit();
    const far = wide ? (take(5) << 8) | rom[at++] : rom[at++];
    if (wide && far === 0) break;
    if (wide && far === 1) {
      const long = bit();
      const n = (long ? (take(4) << 8) | rom[at++] : take(4)) + 14;
      const b = rom[at++];
      for (let i = 0; i < n; i++) out.push(b);
      continue;
    }
    let n = 2;
    while (n < 6 && !bit()) n++;
    if (n === 6) n = bit() ? take(3) + 6 : rom[at++] + 14;
    for (let i = 0; i < n; i++) out.push(out[out.length - far] ?? 0);
  }
  return out;
}

/** Bytes of each order in a room's list, by its number; 0 where it has none of its own. */
const ORDER = [1, 18, 0, 0, 6, 4, 4, 4, 2, 8, 8, 2, 4, 4, 18, 4, 4, 4, 8, 4, 1, 18, 18, 14, 14, 16, 10, 6, 4, 14, 1];

/** The rooms of this ROM, or null when its tables are not where the game's code says. */
export function readRooms(rom: Uint8Array | null): Rooms | null {
  if (!rom) return null;
  const look = find(rom, [0xd0, 0x40, 0xd0, 0xc0, 0xd0, 0xd0, 0x4c, 0xdf, 0x00, 0x03, 0x4e, 0x75], 0xc000, 0xe000);
  const fill = find(rom, [0x34, 0x00, 0xe0, 0x4a, 0xd4, 0x42, 0xd4, 0x42, 0x20, 0x70, 0x20, 0x00], 0xc000, 0xe000);
  if (look < 0 || fill < 0 || u16(rom, fill - 6) !== 0x41f9) return null;
  const pages = look + 12;
  const lists = u32(rom, fill - 4);
  const entry = (table: number, room: number) => {
    const at = u32(rom, table + (room >> 8) * 4) + (room & 0xff) * 2;
    return at + s16(rom, at);
  };
  const grounds = new Map<number, Ground | null>();
  const filled = new Map<number, Thing[]>();
  function readGround(room: number): Ground | null {
    const record = entry(pages, room);
    const packed = u32(rom!, record + 4);
    if (packed + 4 > rom!.length) return null;
    const unpack = rom![packed + 2] ? unpackBlocks : unpackBits;
    const head = unpack(rom!, packed, 4);
    const [w, h, w2, h2] = head.map((b) => (b & 0x7f) * 32);
    // Two layers, each a picture (two bytes a cell) and, where the first byte's top bit says so, its ground.
    // Some rooms walk on the second.
    const own = (head[0] & 0x80) !== 0;
    const second = !own || (rom![record + 0x18] & 0x80) !== 0;
    if (second && !(head[2] & 0x80)) return null;
    const at = 4 + w * h * 2 + (second ? (own ? w * h : 0) + w2 * h2 * 2 : 0);
    const size = second ? w2 * h2 : w * h;
    if (!size || size > 0x8000) return null;
    const all = unpack(rom!, packed, at + size);
    if (all.length < at + size) return null;
    return { width: second ? w2 : w, height: second ? h2 : h, cells: Uint8Array.from(all.slice(at, at + size)) };
  }
  function readThings(room: number): Thing[] {
    const out: Thing[] = [];
    const seen = new Set<number>();
    const todo: [at: number, later: Thing["later"]][] = [[entry(lists, room), null]];
    const word = (at: number) => u16(rom!, at);
    while (todo.length) {
      let [at, later] = todo.pop()!;
      while (at > 0 && at < rom!.length && !seen.has(at)) {
        seen.add(at);
        const op = rom![at];
        if (op === 0 || op === 0x14 || op === 0x1e || op >= ORDER.length) break;
        if (op === 2 || op === 3) {
          // A list up to its end mark; the second kind is full after sixteen pairs and then has none.
          let n = 0;
          for (at += 2; word(at) !== 0xffff && !(op === 3 && n === 16); n++) at += op === 2 ? 2 : 4;
          if (!(op === 3 && n === 16)) at += 2;
          continue;
        }
        if (op === 4) later = rom![at + 2] === 0 ? "foes" : (later ?? "deed");
        if (op === 5) {
          at += s16(rom!, at + 2);
          continue;
        }
        if (op === 6) todo.push([at + s16(rom!, at + 2), later]);
        if (op === 0x12) todo.push([at + s16(rom!, at + 6), later]);
        if (op === 0x13) todo.push([(rom![at + 1] << 16) | word(at + 2), later]);
        if (op === 0x15 || op === 0x16) {
          const bank = rom![at + 1];
          const thing: Thing = {
            type: word(at + 2),
            x: word(at + 10),
            y: word(at + 12),
            flag: bank >= 1 && bank <= 3 ? { bank: bank as Flag["bank"], bit: word(at + 4) } : null,
            item: rom![at + 14],
            uses: rom![at + 15],
            later,
          };
          if (!out.some((o) => o.type === thing.type && o.x === thing.x && o.y === thing.y && o.item === thing.item)) out.push(thing);
        }
        at += ORDER[op];
      }
    }
    return out;
  }
  return {
    ground(room) {
      if (!grounds.has(room)) grounds.set(room, readGround(room));
      return grounds.get(room)!;
    },
    things(room) {
      if (!filled.has(room)) filled.set(room, readThings(room));
      return filled.get(room)!;
    },
  };
}
const AREAS: [name: string, rooms: string][] = [
  [
    "Island",
    `1:512,680,0,0,64,96 2:256,672,0,0,64,128 3:256,800,0,0,64,64 5:320,672,0,0,128,96 6:448,547,0,0,64,192
     7:576,680,0,0,128,96 8:704,680,0,0,128,96 9:512,483,0,0,64,96 a:800,584,0,0,128,96 b:480,320,0,0,256,32
     d:0,672,0,0,128,96 e:96,576,2,1,128,96 f:128,672,0,0,128,95 10:224,576,0,0,125,96 11:320,448,0,0,64,128
     12:224,320,0,0,128,128 13:448,160,0,0,64,128 14:512,96,0,0,128,96 15:416,0,0,0,128,96 16:288,64,0,0,128,64
     17:192,128,3,0,123,62 1a:468,745,0,0,40,32 1b:512,776,0,0,64,29 1c:516,585,0,0,40,32 1d:524,653,3,3,37,28
     1e:216,814,3,2,37,28 611:352,288,0,0,128,64`,
  ],
  ["Lost Coast", `c:0,0,0,0,64,62`],
  ["Crags", `18:63,27,0,0,256,32 19:-1,-5,1,5,64,64`],
  [
    "Water Shrine",
    `100:49,344,2,2,38,40 101:49,304,2,12,38,40 102:37,240,2,2,62,64 103:49,176,0,0,40,64 104:49,112,6,2,34,64
     105:37,72,0,2,62,40 106:49,0,0,0,40,40 107:49,40,10,12,30,32 108:-2,242,2,13,38,32 109:100,242,2,13,38,32`,
  ],
  [
    "Fire Shrine",
    `200:90,324,3,9,37,32 201:88,272,0,0,40,64 202:64,208,0,0,64,64 203:49,145,3,6,37,64 204:18,88,0,0,64,64
     205:0,49,0,0,64,40 206:12,-2,3,2,37,32 207:12,18,12,9,28,32 208:84,177,2,10,38,32`,
  ],
  [
    "Enemy Base",
    `300:43,145,0,0,64,64 301:29,114,2,6,38,32 302:10,89,2,5,38,32 303:50,89,2,8,38,32 304:-2,63,2,0,62,32
     305:49,32,2,4,64,32 306:113,0,0,0,64,64`,
  ],
  ["Ship", `400:-6,3,6,11,34,114 401:16,-33,15,33,49,160`],
  [
    "Cliff Cave",
    `500:268,201,0,0,40,32 501:259,163,0,0,40,32 502:204,194,0,0,64,64 503:156,163,0,0,64,32 504:108,132,0,0,64,32
     505:133,101,0,0,40,32 506:68,102,0,0,64,32 507:120,70,0,0,40,32 508:13,70,0,0,64,32 509:13,39,0,0,64,32
     50a:0,0,0,0,48,40 50b:140,196,0,0,64,32 50c:92,164,0,0,64,32 50d:68,132,0,0,40,32 50e:24,98,2,10,38,32`,
  ],
  [
    "Mountain Fortress",
    `600:95,88,2,6,38,32 601:100,63,6,10,34,32 602:68,63,2,8,38,32 603:42,119,2,0,62,32 604:99,113,10,12,30,32
     605:37,88,2,6,38,32 606:46,34,2,6,62,32 607:112,38,2,0,38,31 608:4,58,2,0,38,31 609:125,7,8,10,32,32
     60a:-8,27,8,8,32,32 60b:16,21,14,8,26,32 60c:8,93,14,0,26,32 60d:159,17,2,6,38,32 60e:159,-8,2,8,38,32
     60f:199,0,4,6,36,32 610:204,21,6,10,62,32`,
  ],
  [
    "Wall Fortress",
    `700:0,38,0,1,64,32 701:64,38,0,4,256,28 702:320,38,0,4,256,28 703:576,38,0,0,64,30 704:382,0,0,0,256,32
     705:638,0,4,14,64,31`,
  ],
  [
    "Volcano",
    `800:84,83,0,0,64,64 801:152,83,0,0,40,128 802:20,153,0,0,128,32 803:0,89,0,0,64,64 804:23,26,2,5,62,64
     805:35,0,0,0,40,32 806:112,46,0,0,40,32`,
  ],
  [
    "Castle Sewers",
    `900:45,95,0,0,64,32 901:45,127,0,0,64,32 902:113,81,0,0,64,64 903:128,144,0,0,40,32 904:43,163,0,0,64,32
     905:116,45,0,0,64,32 906:0,127,0,0,40,32 907:45,64,0,0,64,32 908:5,64,0,0,40,32 909:5,32,0,0,40,32 90a:45,32,0,0,64,32
     90b:45,0,0,0,64,32 90c:186,0,0,0,40,128`,
  ],
  [
    "Forest Shrine",
    `a00:112,252,0,0,64,32 a01:80,221,0,2,128,32 a02:48,160,0,0,64,64 a03:8,193,0,2,40,32 a04:10,128,0,0,64,32
     a05:0,97,0,0,40,32 a06:46,90,0,0,40,32 a07:172,192,0,0,64,32 a08:230,160,0,0,40,32 a09:180,62,0,0,64,64
     a0a:230,129,0,0,40,32 a0b:180,31,0,0,64,32 a0c:68,0,0,0,128,32 a0d:124,192,0,0,40,32 a0e:124,161,0,0,40,32
     a0f:112,98,0,0,64,64 a10:124,36,0,0,40,32 a11:124,67,0,0,40,32 a12:0,66,2,10,38,32`,
  ],
  [
    "Non-entity's Cave",
    `b00:61,458,0,0,40,64 b01:61,395,4,0,36,64 b02:61,299,1,7,36,96 b03:97,305,4,0,40,63 b04:74,273,0,9,60,32
     b05:10,273,1,0,64,23 b06:1,209,4,0,36,64 b07:0,145,0,0,40,64 b08:0,81,0,0,40,64 b09:38,80,0,5,64,64
     b0a:71,24,4,5,36,64 b0b:71,0,0,0,40,32 b0c:109,0,0,4,36,29 b0d:38,145,0,0,40,62 b0e:102,100,0,3,36,24
     b0f:15,5,13,12,51,32`,
  ],
  [
    "Mt. Allat",
    `c00:21,331,0,0,64,32 c01:85,331,0,3,64,32 c02:117,363,0,0,64,64 c03:80,363,0,0,40,32 c04:40,379,0,1,40,31
     c05:0,363,0,0,40,32 c06:33,267,0,0,40,64 c07:143,109,3,0,40,60 c08:103,108,0,0,40,32 c09:173,109,16,0,40,64
     c0a:277,45,0,4,33,121 c0b:213,141,0,0,64,25 c0c:169,41,0,0,40,64 c0d:21,204,4,1,60,64 c0e:85,192,4,12,36,32
     c0f:23,142,4,7,60,64 c10:54,120,4,7,36,32 c11:54,98,4,11,36,32 c12:213,72,0,17,64,64 c13:213,44,0,0,64,32
     c14:169,11,1,8,39,31 c15:157,-12,1,12,63,32 c16:181,341,4,0,40,64`,
  ],
  ["Castle", `e00:70,47,0,0,64,64 e01:138,32,0,14,62,84 e02:58,-21,2,21,62,64 e03:0,53,0,0,64,64 e04:172,15,0,0,40,32`],
  ["Secret Pit", `1000:0,0,0,0,40,32`],
  ["Secret Crags", `1100:63,-4,0,4,64,19 1101:0,-4,0,4,64,24`],
  ["Secret Islands", `1200:-8,-5,8,5,32,480`],
  ["Secret Waterfall", `1201:-4,0,4,0,63,224`],
  ["Racetrack", `1202:0,0,0,0,128,64`],
];

const DOORS = `1>1d:32,10,20,27 1>1d:32,14,20,21 1>7:64,20,3,20 1>6:0,19,61,152 1>1b:32,96,32,2 2>e00:32,38,32,60 2>e01:32,18,32,81
 2>5:64,64,3,64 2>f:0,64,125,64 2>3:32,128,32,2 3>1e:8,38,20,24 3>2:32,0,32,126 5>6:128,46,3,172 5>2:0,48,60,48 5>10:64,0,160,93
 6>9:64,15,2,79 6>1:64,152,3,19 6>5:0,172,124,46 6>1a:56,160,20,25d 6>1a:56,144,20,13d 7>8:128,90,2,90 7>8:128,8,2,8
 7>1:0,20,60,20 8>7:0,90,124,90 8>7:0,8,124,8 8>a:19,0,-77,93 8>100:42,0,20,37 9>200:24,12,21,28 9>6:0,48,61,-16
 9>1c:24,78,20,25d 9>1c:24,64,20,13d a>1202:98,22,64,59 a>300:64,0,32,61 a>8:64,96,160,2 b>1201:128,16,31,13f b>50a:240,8,9,16
 b>611:0,16,125,48 c>500:15,8,20,29 d>f:128,48,2,48 e>a00:83,74,32,29 e>1000:12,24,20,20f e>10:128,48,2,48 e>f:64,96,32,3
 f>2:128,48,2,48 f>d:0,48,125,48 f>e:48,0,80,93 f>10:112,0,16,93 10>e:0,48,126,48 10>f:24,96,120,2 10>5:88,96,-8,2
 10>11:64,0,-32,125 11>10:32,128,128,2 11>12:32,0,128,125 12>b00:18,10,20,61 12>611:128,64,2,96 12>11:64,128,-32,2
 13>14:64,64,2,128 13>611:32,128,128,2 14>13:0,48,61,-16 14>15:64,0,160,93 15>16:0,48,125,-16 15>14:64,96,-32,2 15>700:64,0,2,29
 16>15:128,32,2,96 16>17:64,64,160,2 17>800:44,14,55,10 17>16:64,0,-32,61 18>19:0,16,61,48 18>806:236,16,10,24d
 18>1100:140,32,59,9 19>18:64,32,3,0 1a>6:20,28,56,163 1a>6:20,10,56,141d 1b>1:32,0,32,93 1c>9:20,28,24,82 1c>9:20,10,24,61d
 1d>1:20,28,32,14 1e>3:20,28,7,42 1e>90c:8,10,20,125d 100>101:20,0,20,37 100>8:20,37,42,69 101>102:20,0,32,61 101>102:9,14,21,61d
 101>102:31,14,43,61d 101>100:20,37,20,15 102>103:32,0,20,61 102>108:21,30,20,29d 102>109:43,30,20,29d 102>101:21,64,9,18d
 102>101:43,64,31,18d 102>101:32,64,20,15 103>104:20,0,20,61 103>102:20,61,32,11 104>105:20,0,32,37 104>103:20,61,20,15
 105>107:32,0,20,29 105>104:32,37,20,15 106>107:20,37,20,15 107>106:20,0,20,37 107>105:20,29,32,15 108>102:20,32,21,34
 109>102:20,32,43,34 200>201:20,10,22,61 200>9:21,32,24,16 201>200:22,64,20,13 201>202:20,0,44,61 202>203:7,20,22,61
 202>201:32,64,8,3 202>208:40,6,20,29d 203>204:20,6,51,61 203>202:22,64,7,24 204>205:14,6,32,35 204>203:51,64,20,10
 205>204:32,40,14,9 205>207:32,6,20,29 206>207:20,32,20,13 207>206:20,10,20,29 207>205:20,32,32,9 208>202:20,32,40,9
 300>301:11,8,25,29 300>a:32,64,64,2 301>302:9,6,28,29 301>303:33,6,12,29 301>300:25,32,8,10 302>304:20,6,32,29 302>301:28,32,9,9
 303>301:12,32,33,9 304>305:56,8,5,29 304>302:32,32,20,9 305>306:64,16,3,48 305>304:5,32,56,11 306>305:0,32,61,0
 306>400:32,32,27,50 400>401:27,82,37,117 401>400:37,114,27,85 401>c:32,80,37,53 500>501:11,6,20,29 500>502:0,12,61,19
 500>c:20,32,15,11 501>500:20,32,11,10 502>503:10,10,58,29 502>500:64,19,3,12 502>50b:0,29,61,27 503>504:11,6,59,29
 503>502:58,32,10,13 504>503:64,29,2,19f 504>503:59,32,11,9 504>506:17,10,47,29 504>505:45,10,20,29 504>50d:0,16,37,16
 505>507:20,6,33,29 505>504:20,32,45,13 506>504:47,0,8,30f 506>504:47,32,17,13 506>508:2,0,57,29 506>507:59,0,7,29
 507>506:7,32,59,3 507>505:33,32,20,10 508>506:57,0,2,30f 508>506:57,32,17,3 508>509:52,6,52,29 508>50e:31,6,20,29
 509>508:52,29,31,27f 509>508:52,32,52,9 509>50a:11,4,24,36 50a>509:24,40,11,8 50a>b:9,12,240,12 50b>50c:9,10,57,29
 50b>502:64,27,4,29 50c>50b:57,32,9,13 50c>50d:7,0,31,29 50d>504:40,16,3,16 50d>50c:31,32,7,3 50e>508:20,32,31,9
 600>601:25,6,20,29 600>602:7,6,34,29 600>611:20,32,88,12 601>600:20,32,25,9 602>600:34,32,7,9 602>603:6,32,32,3
 603>604:49,6,20,29 603>605:15,6,20,29 603>611:44,32,74,12 603>611:20,32,50,12 603>602:32,0,6,29 604>603:20,32,49,9
 605>606:20,6,11,9 605>603:20,32,15,9 606>605:11,6,20,9 606>607:58,32,8,3 606>608:6,32,32,3 607>609:33,6,20,29 607>606:8,0,58,29
 608>60a:8,6,20,29 608>606:32,0,6,29 609>607:20,32,32,9 60a>60b:20,8,20,11 60a>608:20,32,8,9 60b>60a:20,8,20,11
 60b>60c:20,32,20,3 60c>60b:20,0,20,29 60c>611:20,32,34,12 60d>60e:20,6,20,29 60d>611:20,32,14,35 60e>60d:20,32,20,9
 60f>610:20,6,15,13 60f>611:20,32,64,21 610>60f:15,10,20,9 610>611:59,32,108,30 611>600:88,10,20,29 611>610:108,26,59,29
 611>603:74,10,44,29 611>603:50,10,20,29 611>60f:64,18,20,29 611>60c:34,10,20,29 611>60d:14,32,20,29 611>b:128,32,2,0
 611>12:0,32,125,0 611>13:64,0,-32,125 700>701:64,16,3,16 700>15:32,32,94,3 701>702:256,16,3,16 701>700:0,16,61,16
 702>703:256,16,3,16 702>701:0,16,253,16 703>704:32,16,226,22f 703>702:0,16,253,16 800>17:55,6,45,18 800>801:47,32,27,9
 801>800:27,6,47,36 801>802:33,64,89,18 801>806:0,45,37,18 802>801:89,14,33,68 802>803:6,0,26,61 802>803:32,0,52,61
 803>804:55,6,32,61 803>802:26,64,6,3 803>802:52,64,32,3 804>805:32,6,20,29 804>803:32,64,55,10 805>804:20,32,32,10
 806>801:40,18,3,45 806>18:10,20,236,20d 900>907:7,8,7,29 900>904:19,8,21,13 900>901:32,32,32,3 901>906:57,12,30,12
 901>900:32,0,32,29 901>902:19,16,7,61d 902>905:61,56,42,12 902>905:61,41,56,12 902>906:61,19,16,12 902>903:35,64,20,13
 902>901:7,64,19,19 902>904:19,3,6,13 903>902:20,10,35,61d 904>908:56,10,34,26 904>902:6,10,19,3d 904>900:21,10,19,12
 905>902:56,8,61,41d 905>902:42,8,61,56d 906>901:30,8,57,16 906>902:16,8,61,19d 907>908:0,16,37,16 907>900:32,32,32,12
 908>904:34,22,56,13 908>907:40,16,3,16 908>909:19,0,19,29 909>90a:40,16,3,16 909>908:19,32,19,3 90a>90b:32,0,32,29
 90a>909:0,16,37,16 90a>907:32,0,32,28 90b>90a:32,32,32,19 90c>1e:20,128,8,13 90c>e02:20,0,32,61 a00>a01:52,10,84,29
 a00>a01:32,10,64,29 a00>a01:12,10,44,29 a00>e:32,32,83,77 a01>a07:112,10,20,29 a01>a0d:64,10,20,29 a01>a02:16,10,48,61
 a01>a00:44,32,12,14 a01>a00:64,32,32,14 a01>a00:84,32,52,14 a02>a04:16,10,32,29 a02>a04:16,0,54,29 a02>a03:0,52,37,19
 a02>a01:48,64,16,14 a03>a02:40,19,3,52 a04>a06:36,10,20,29 a04>a02:32,32,16,14 a04>a02:54,32,40,3 a04>a05:10,10,20,29d
 a05>a04:20,32,10,14 a05>a12:20,8,20,29d a06>a0c:20,8,12,29 a06>a04:20,32,36,14 a07>a09:32,8,32,61 a07>a08:61,0,3,28
 a07>a01:20,32,112,14 a08>a0a:28,16,28,29 a08>a07:3,0,61,28 a09>a0b:52,10,52,29 a09>a0b:20,10,20,29 a09>a0a:64,45,3,13
 a09>a07:32,64,32,11 a0a>a09:0,13,61,45 a0a>a08:28,32,28,19 a0b>a0c:7,8,119,29 a0b>a09:20,32,20,14 a0b>a09:52,32,52,14
 a0c>a06:12,32,20,12 a0c>a0b:119,32,7,12 a0d>a0e:20,10,20,29 a0d>a01:20,32,64,14 a0e>a0f:20,10,32,61 a0e>a0d:20,32,20,14
 a0f>a11:32,10,20,29 a0f>a0e:32,61,20,14 a10>a11:20,32,20,14 a11>a10:20,10,20,29 a11>a0f:20,32,32,14 a12>a05:20,32,20,12
 b00>b01:20,6,20,61 b00>12:20,64,18,13 b01>b00:20,64,20,9 b01>b02:20,0,20,93 b02>b03:20,48,20,54f b02>b01:20,96,20,3
 b03>b04:20,0,43,29 b04>b05:0,19,61,19 b04>b03:43,32,20,3 b05>b04:64,19,3,19 b05>b06:11,0,20,61 b06>b05:20,64,11,3
 b06>b07:19,0,20,61 b07>b0d:40,46,3,45 b07>b06:20,64,19,3 b07>b08:32,0,32,61 b08>b09:40,11,3,12 b08>b07:32,64,32,3
 b09>b0a:53,6,20,61 b09>b0e:64,37,3,17 b09>b08:0,12,37,11 b09>b0d:18,64,18,3 b0a>b0b:19,6,19,29 b0a>b09:20,64,53,8
 b0b>b0c:40,17,3,17 b0b>b0a:19,32,19,8 b0b>b0f:28,32,32,27 b0c>b0b:0,17,37,17 b0d>b07:0,45,37,46 b0d>b09:18,0,18,61
 b0e>b09:0,17,61,37 c00>c01:64,16,3,16 c00>c05:32,32,53,3 c00>c06:32,0,20,61 c01>c00:0,16,61,16 c01>c03:16,32,16,3
 c01>c02:48,32,16,3 c02>c16:9,38,13,61 c02>c16:32,14,20,37 c02>c01:32,0,64,29 c03>c04:0,16,37,0 c03>c01:20,0,20,29
 c04>c03:40,16,3,32 c04>c05:0,16,37,32 c05>c04:40,16,3,0 c05>c00:19,0,-2,29 c06>c0d:20,10,32,61 c06>c00:20,64,32,3
 c07>c09:30,34,32,46 c08>c13:40,12,3,12 c08>c07:19,32,11,15 c09>c07:32,42,30,38 c09>c12:40,16,3,53 c09>c0b:40,48,3,16
 c0a>c13:0,11,61,12 c0a>c12:0,84,61,54 c0a>c0b:0,114,61,18 c0b>c12:47,10,46,61 c0b>c0a:64,18,3,114 c0b>c09:0,16,37,48
 c0b>c0c:16,0,20,61 c0b>c0d:55,16,51,14f c0c>c14:20,10,20,29 c0c>c0b:20,64,16,3 c0d>c0f:13,8,11,61 c0d>c12:51,8,57,42
 c0d>c0e:32,18,20,29 c0d>c06:32,64,20,14 c0e>c0d:20,32,32,21 c0f>c10:51,8,20,29 c0f>c12:13,8,9,21 c0f>c0d:11,64,13,11
 c10>c11:20,8,20,29 c10>c0f:20,32,51,11 c11>c10:20,32,20,11 c12>c0d:57,38,51,11 c12>c0f:9,18,13,11 c12>c13:19,18,21,29
 c12>c13:46,18,43,29 c12>c0a:64,54,3,84 c12>c09:0,32,37,-5 c12>c0b:46,64,47,14 c13>c0a:64,12,3,11 c13>c08:0,12,37,12
 c13>c12:43,32,46,21 c13>c12:21,32,19,21 c14>c15:20,8,32,29 c14>c0c:20,32,20,14 c16>c02:20,34,32,17 c16>c02:13,64,9,42
 e00>e02:20,23,32,31f e00>e02:20,20,6,25 e00>e03:44,20,58,14 e00>2:32,64,32,41 e01>e00:32,42,32,31f e01>e03:10,20,6,14
 e01>e04:54,20,20,29 e01>2:32,81,32,22 e02>90a:32,32,32,19f e02>e00:6,22,20,23 e02>90c:32,64,20,3 e03>e01:6,10,10,23
 e03>e00:58,10,44,23 e04>e01:20,32,54,23 1000>e:20,2,12,24 1100>1101:0,12,61,12 1101>1100:64,12,3,12`;

/** A room in its place: where its ground lies on the map of its area, and the part of it that is used, all in cells. */
export interface Place {
  room: number;
  area: string;
  x: number;
  y: number;
  /** The used part: left, top, right, bottom. */
  part: [number, number, number, number];
}
export interface Door {
  from: number;
  to: number;
  /** Where it is in its room, and where one comes out in the other. */
  x: number;
  y: number;
  tx: number;
  ty: number;
  /** One crouches to go through. */
  duck: boolean;
  /** A hole one falls through. */
  fall: boolean;
}

export const PLACES = new Map<number, Place>();
for (const [area, rooms] of AREAS)
  for (const line of rooms.split(/\s+/)) {
    const [id, rest] = line.split(":");
    const [x, y, ...part] = rest.split(",").map(Number);
    PLACES.set(parseInt(id, 16), { room: parseInt(id, 16), area, x, y, part: part as Place["part"] });
  }
export const DOOR_LIST: Door[] = DOORS.split(/\s+/).map((line) => {
  const [, from, to, x, y, tx, ty, more] = /^(\w+)>(\w+):(-?\d+),(-?\d+),(-?\d+),(-?\d+)(\w*)$/.exec(line)!;
  return {
    from: parseInt(from, 16),
    to: parseInt(to, 16),
    x: Number(x),
    y: Number(y),
    tx: Number(tx),
    ty: Number(ty),
    duck: more.includes("d"),
    fall: more.includes("f"),
  };
});
const doorsOf = new Map<number, Door[]>();
for (const d of DOOR_LIST) doorsOf.set(d.from, [...(doorsOf.get(d.from) ?? []), d]);

/** Rooms the game reaches under two numbers. */
const SAME: Record<number, number> = { 0x4: 0x611, 0xf00: 0x1d, 0xf01: 0x1e, 0x1300: 0x1201, 0x1400: 0x1202 };
export const roomId = (room: number): number => SAME[room] ?? room;
export const areaOf = (room: number): string | null => PLACES.get(room)?.area ?? null;

/** Doors that open with a key: the key's item number. */
export const LOCKS: Record<number, number> = { 0x5a: 0x0d, 0x5c: 0x0e, 0x5e: 0x0f, 0x60: 0x10 };
/** What the other things are: a sign on the map. Spirits are called at the last four. */
const SIGNS: Record<number, SignKind> = {
  0x40: "switch",
  0x42: "switch",
  0x62: "shut",
  0x64: "shut",
  0x66: "shut",
  0x4e: "water",
  0xb2: "water",
  0x44: "fire",
  0x4c: "fire",
  0x4a: "mirror",
  0x7a: "mirror",
  0x78: "plant",
};
export type SignKind = "chest" | "opened" | "key" | "gem" | "lock" | "shut" | "switch" | "water" | "fire" | "mirror" | "plant";
export interface Sign {
  kind: SignKind;
  x: number;
  y: number;
}
export const isGem = (item: number) => item >= 0x12 && item <= 0x15;
const isKey = (item: number) => item >= 0x0d && item <= 0x10;

function signOf(ram: Uint8Array, t: Thing): SignKind | null {
  const done = flagSet(ram, t.flag);
  if (t.type === 0x3c) return done ? "opened" : isKey(t.item) ? "key" : isGem(t.item) ? "gem" : "chest";
  if (t.type in LOCKS) return done ? null : "lock";
  const kind = SIGNS[t.type] ?? null;
  return kind === "shut" && done ? null : kind;
}

export interface AreaRoom {
  room: number;
  x: number;
  y: number;
  w: number;
  h: number;
  here: boolean;
  /** The ground from its left edge, row by row, each a letter for the kind and one for how far it runs; null while not seen. */
  rows: string[] | null;
}
export interface AreaView {
  name: string;
  seen: number;
  total: number;
  rooms: AreaRoom[];
  ali: { x: number; y: number } | null;
  /** Doors of seen rooms that lead to a room not seen yet, and those that leave this map. */
  ways: { x: number; y: number; out: boolean }[];
  /** The two ends of a door between rooms that do not touch here, under one number. */
  links: { x: number; y: number; n: number }[];
  signs: Sign[];
  /** The way to the next goal, from point to point; the first door on it has a ring. */
  path: { from: [number, number]; to: [number, number] }[];
}

/** How far one letter runs at most. */
const RUN = 60;
/** The kinds of ground on the map: nothing, floor, a thing, water, wall, a drop. */
const kindOf = (v: number) => (v >= 0x80 ? 5 : v === 0 ? 0 : v < 0x10 ? 1 : v < 0x20 ? 2 : v < 0x30 ? 3 : 4);
export function groundRows(g: Ground, [left, top, right, bottom]: Place["part"]): string[] {
  const out: string[] = [];
  for (let y = top; y < Math.min(bottom, g.height); y++) {
    let row = "";
    let kind = -1;
    let run = 0;
    const put = () => {
      if (run) row += kind + String.fromCharCode(48 + run);
      run = 0;
    };
    for (let x = left; x < Math.min(right, g.width); x++) {
      const k = kindOf(g.cells[y * g.width + x]);
      if (k !== kind || run === RUN) put();
      kind = k;
      run++;
    }
    put();
    out.push(row);
  }
  return out;
}

export interface Way {
  doors: Door[];
  /** A locked door on it for which no key is held: the key, and the room it stands in. */
  lock: { key: number; room: number } | null;
}
const nearDoor = (t: Thing, d: Door) => Math.abs(t.x / 8 - d.x) <= 5 && Math.abs(t.y / 8 - d.y) <= 8;

/** The fewest rooms from one to another; a locked door without its key counts as a detour of six. */
export function wayTo(rooms: Rooms, ram: Uint8Array, from: number, to: number): Way | null {
  if (from === to) return { doors: [], lock: null };
  const cost = new Map<number, number>([[from, 0]]);
  const came = new Map<number, Door>();
  const open = new Set([from]);
  const locked = (d: Door) => {
    const t = rooms.things(d.from).find((q) => q.type in LOCKS && !flagSet(ram, q.flag) && nearDoor(q, d));
    return t && !ram[0x0db2 + LOCKS[t.type] - 0x0d] ? LOCKS[t.type] : 0;
  };
  while (open.size) {
    const room = [...open].reduce((a, b) => (cost.get(b)! < cost.get(a)! ? b : a));
    open.delete(room);
    if (room === to) break;
    for (const d of doorsOf.get(room) ?? []) {
      const sum = cost.get(room)! + 1 + (locked(d) ? 6 : 0) + (d.fall ? 2 : 0);
      if (sum >= (cost.get(d.to) ?? Infinity)) continue;
      cost.set(d.to, sum);
      came.set(d.to, d);
      open.add(d.to);
    }
  }
  if (!came.has(to)) return null;
  const doors: Door[] = [];
  for (let room = to; room !== from; room = doors[0].from) doors.unshift(came.get(room)!);
  const shut = doors.find((d) => locked(d));
  return { doors, lock: shut ? { key: locked(shut), room: shut.from } : null };
}

/** The nearest unopened chest that holds this item, by rooms. */
export function nearestChest(rooms: Rooms, ram: Uint8Array, from: number, item: number): { room: number; thing: Thing } | null {
  const seen = new Set([from]);
  const todo = [from];
  for (let room = todo.shift(); room !== undefined; room = todo.shift()) {
    const thing = rooms.things(room).find((t) => t.type === 0x3c && t.item === item && !flagSet(ram, t.flag));
    if (thing) return { room, thing };
    for (const d of doorsOf.get(room) ?? [])
      if (!seen.has(d.to)) {
        seen.add(d.to);
        todo.push(d.to);
      }
  }
  return null;
}

/** Draws the area a room lies in; the ground of a room is unpacked the first time it is on the map. */
export function areaReader(rooms: Rooms) {
  const drawn = new Map<number, string[] | null>();
  const rowsOf = (p: Place) => {
    if (!drawn.has(p.room)) {
      const g = rooms.ground(p.room);
      drawn.set(p.room, g && groundRows(g, p.part));
    }
    return drawn.get(p.room)!;
  };
  return (
    ram: Uint8Array,
    room: number,
    ali: { x: number; y: number } | null,
    visited: ReadonlySet<number>,
    signs: boolean,
    way: Way | null,
  ): AreaView | null => {
    const here = PLACES.get(room);
    if (!here) return null;
    const all = [...PLACES.values()].filter((p) => p.area === here.area);
    const seen = all.filter((p) => p.room === room || visited.has(p.room));
    const known = new Set(seen.map((p) => p.room));
    const at = (id: number, x: number, y: number): [number, number] => {
      const p = PLACES.get(id)!;
      return [p.x + Math.max(p.part[0], Math.min(p.part[2], x)), p.y + Math.max(p.part[1], Math.min(p.part[3], y))];
    };
    const ways: AreaView["ways"] = [];
    const links: AreaView["links"] = [];
    const paired = new Set<Door>();
    for (const p of seen)
      for (const d of doorsOf.get(p.room) ?? []) {
        const [x, y] = at(p.room, d.x, d.y);
        const inside = areaOf(d.to) === here.area;
        if (!inside || !known.has(d.to)) {
          ways.push({ x, y, out: !inside });
          continue;
        }
        const [tx, ty] = at(d.to, d.tx, d.ty);
        // Rooms side by side need no number.
        if (paired.has(d) || Math.abs(tx - x) + Math.abs(ty - y) <= 36) continue;
        const back = (doorsOf.get(d.to) ?? []).find((q) => q.to === p.room && Math.abs(q.x - d.tx) + Math.abs(q.y - d.ty) < 24);
        if (back) paired.add(back);
        const n = links.length / 2 + 1;
        links.push({ x, y, n });
        const [bx, by] = back ? at(back.from, back.x, back.y) : [tx, ty];
        links.push({ x: bx, y: by, n });
      }
    const marks: Sign[] = [];
    if (signs)
      for (const p of seen)
        for (const t of rooms.things(p.room)) {
          const kind = signOf(ram, t);
          const [x, y] = at(p.room, t.x / 8, t.y / 8);
          if (kind && !marks.some((m) => m.kind === kind && m.x === x && m.y === y)) marks.push({ kind, x, y });
        }
    const path: AreaView["path"] = [];
    let from = ali ? at(room, ali.x, ali.y) : null;
    for (const d of way?.doors ?? []) {
      if (areaOf(d.from) !== here.area) break;
      const to = at(d.from, d.x, d.y);
      if (from) path.push({ from, to });
      from = areaOf(d.to) === here.area ? at(d.to, d.tx, d.ty) : null;
    }
    return {
      name: here.area,
      seen: seen.length,
      total: all.length,
      rooms: all.map((p) => ({
        room: p.room,
        x: p.x + p.part[0],
        y: p.y + p.part[1],
        w: p.part[2] - p.part[0],
        h: p.part[3] - p.part[1],
        here: p.room === room,
        rows: known.has(p.room) ? rowsOf(p) : null,
      })),
      ali: ali && { x: here.x + ali.x, y: here.y + ali.y },
      ways,
      links,
      signs: marks,
      path,
    };
  };
}
