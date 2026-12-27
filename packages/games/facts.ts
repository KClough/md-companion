// What is kept of a ROM so that a later version can say again which game and copy it is without
// opening the file: its size, its first 512 bytes (the header) and its checksums. That is all the
// recognisers read of a verified dump, and of a game nobody here has a module for. One that asks for
// anything else (the code of a translation, a hack or another release) has to have the file.

import { computeChecksum } from "../machine/src/cartridge.ts";
import { crc32, knownSums } from "../machine/src/hash.ts";
import { classify } from "./copies.ts";
import type { Copy } from "./copies.ts";

const HEAD = 0x200;

export interface CopyFacts {
  size: number;
  /** The first 512 bytes, in base64. */
  head: string;
  crc32: number;
  /** Absent in a record of an app that kept it only for the games it knew. */
  sha1?: string;
  checksum?: number;
}

/** The facts of an image that was just classified. */
export function factsOf(rom: Uint8Array, copy: Copy): CopyFacts {
  const crc = copy.identity.crc32;
  const sha1 = knownSums.get(rom)?.sha1 ?? copy.identity.sha1;
  return {
    size: rom.length,
    head: btoa(String.fromCharCode(...rom.subarray(0, HEAD))),
    crc32: crc ? Number.parseInt(crc, 16) : crc32(rom),
    ...(sha1 ? { sha1, checksum: computeChecksum(rom) } : {}),
  };
}

/** Thrown where a recogniser reads what was not kept. */
class NotKept extends Error {}

/** An image that answers for its size, its header and its checksums, and for nothing else. */
function standIn(facts: CopyFacts): Uint8Array {
  const head = Uint8Array.from(atob(facts.head), (c) => c.charCodeAt(0));
  const part = (from = 0, to = facts.size) => {
    if (from < 0 || to < 0 || to > head.length) throw new NotKept();
    return head.slice(from, to);
  };
  const rom = new Proxy(head, {
    get(_, key) {
      if (key === "length") return facts.size;
      if (key === "constructor") return Uint8Array;
      if (key === "subarray" || key === "slice") return part;
      const at = typeof key === "string" && /^\d+$/.test(key) ? Number(key) : -1;
      if (at >= facts.size) return undefined;
      if (at < 0 || at >= head.length) throw new NotKept();
      return head[at];
    },
  });
  knownSums.set(rom, facts);
  return rom;
}

/** What classify says of the image these facts are of; null when it needs the image itself. */
export function classifyFacts(facts: CopyFacts): ReturnType<typeof classify> | null {
  try {
    return classify(standIn(facts));
  } catch {
    return null;
  }
}
