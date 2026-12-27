import { u16, u32 } from "../shared/bytes.ts";
import { itemName } from "./names.ts";
import { roomName } from "./rooms.ts";

/**
 * Medicine does nothing by itself: when the last heart goes the game asks for Pepelogoo, hatched and not
 * yet at its last sizes, and without it the game is over with the medicine unused.
 */
export const canNurse = (ram: Uint8Array): boolean => ram[0xde2a]! < 3;

export interface Friend {
  /** 1 to 3; 0 while he is not at Asha's side. */
  size: number;
  /** A fruit waits for him on the tree in the city, and the next gate stays shut until he has eaten it. */
  hungry: boolean;
}
/** Pepelogoo, once he is hatched. He grows after the first and the second spirit; each gate wants its own size of him. */
export function friend(ram: Uint8Array): Friend | null {
  const stage = ram[0xde2a]!;
  if (stage > 5) return null;
  const free = (id: number) => (ram[0xccaa + (id >> 3)]! >> (id & 7)) & 1;
  return { size: stage < 3 ? stage + 1 : 0, hungry: (stage === 0 && !!free(0x10b)) || (stage === 1 && !!free(0x10c)) };
}

/** What Asha can do with him now, each line with its button. */
export function friendWords(f: Friend): { keys: string; does: string }[] {
  if (!f.size) return [{ keys: "", does: "Pepelogoo is not at Asha’s side now: no second jump and no slow fall." }];
  return [
    { keys: "Hold A", does: "he comes, and Asha holds him. Then:" },
    { keys: "C, then C", does: "a second jump in the air, and a slow fall" },
    { keys: "A", does: "throws him ahead, with Up straight up" },
    { keys: "B or Down", does: "lets him go" },
  ];
}

/** What she has, named as this copy names it (names.ts). */
export function inventory(ram: Uint8Array, rom: Uint8Array | null = null) {
  const hearts = u16(ram, 0xda76),
    capacity = u16(ram, 0xda74),
    red = u16(ram, 0xda78),
    blue = u16(ram, 0xda7a);
  const [sword, shield, armor] = [ram[0xde24], ram[0xde25], ram[0xde26]];
  if (sword > 7 || shield >> 3 !== 1 || armor >> 3 !== 2 || !red || red + blue !== capacity || hearts > capacity) return null;
  const carried: string[] = [];
  for (const id of ram.subarray(0xde1a, 0xde24)) {
    if (id !== 0xff) carried.push(itemName(rom, id));
  }
  return {
    hearts,
    capacity,
    red,
    blue,
    drops: u16(ram, 0xda7c),
    gold: u32(ram, 0xda7e),
    sword: itemName(rom, sword),
    shield: itemName(rom, shield),
    armor: itemName(rom, armor),
    medicine: !!ram[0xdaa8],
    nurse: canNurse(ram),
    friend: friend(ram),
    carried,
  };
}

export function room(ram: Uint8Array) {
  const area = u16(ram, 0xcbb2),
    number = u16(ram, 0xcbb4);
  const width = (u16(ram, 0xc72e) - 0xfff) / 16,
    height = (u16(ram, 0xc730) - 0xfff) / 16;
  const stride = 8 << ram[0xc717];
  const x = u16(ram, 0xa122) - 4096,
    y = u16(ram, 0xa226) - 4096;
  const left = u16(ram, 0xc73a) - 4096,
    top = u16(ram, 0xc746) - 4096;
  // Check the foreground pointer and padded size before using the layout. During
  // door changes the script can select a new room while the old layer is still up.
  if (
    ram[0xc716] !== 0xc0 ||
    ram[0x96c1] !== 0 ||
    (ram[0x9f1a] & 0xc0) !== 0xc0 ||
    u32(ram, 0xc722) !== 0xffff0000 ||
    area !== u16(ram, 0xcbb6) ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    ram[0xc717] > 7 ||
    width > stride ||
    stride * height > 8192 ||
    x < 0 ||
    y < 0 ||
    x >= width * 16 ||
    y >= height * 16
  )
    return null;
  const name = roomName(area, number);
  return { name, key: area * 65536 + number, width, height, stride, x, y, left, top, playing: ram[0x9f1a] === 0xc0 };
}
