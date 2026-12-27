// Unpacks "Kosinski" data, the byte-run packing many Mega Drive games keep their level layouts in.
// Pure. Written from the format's public description (Sega Retro, "Kosinski compression"): a 16-bit
// little-endian word of flags, read from its lowest bit and refilled as soon as it is used up, says
// for each step whether a plain byte, a short copy or a long copy of earlier output follows.

/** The unpacked bytes at `at`, or null when the data runs off the ROM or past `most` bytes. `ended.at` is set to where the data ends. */
export function unpackKosinski(rom: Uint8Array, at: number, most = 0x10000, ended?: { at: number }): Uint8Array | null {
  const out = new Uint8Array(most);
  let size = 0;
  let flags = 0;
  let left = 0;
  const refill = () => {
    flags = rom[at]! | (rom[at + 1]! << 8);
    at += 2;
    left = 16;
  };
  const bit = (): number => {
    const b = flags & 1;
    flags >>= 1;
    if (--left === 0) refill();
    return b;
  };
  refill();
  while (at < rom.length) {
    if (bit()) {
      if (size >= most) return null;
      out[size++] = rom[at++]!;
      continue;
    }
    let count: number;
    let back: number;
    if (bit()) {
      const low = rom[at++]!;
      const high = rom[at++]!;
      back = 0x2000 - (((high & 0xf8) << 5) | low);
      count = (high & 7) + 2;
      if (count === 2) {
        const more = rom[at++]!;
        if (more === 0) {
          if (ended) ended.at = at;
          return out.slice(0, size);
        }
        if (more === 1) continue;
        count = more + 1;
      }
    } else {
      count = ((bit() << 1) | bit()) + 2;
      back = 0x100 - rom[at++]!;
    }
    if (back > size || size + count > most) return null;
    for (; count > 0; count--, size++) out[size] = out[size - back]!;
  }
  return null;
}

/**
 * Art packed in parts (Sega Retro, "Kosinski Moduled"): a word with the size unpacked, then parts of $1000 bytes, each
 * packed by itself and beginning a multiple of 16 bytes after the last. Null when a part does not unpack.
 */
export function unpackKosinskiParts(rom: Uint8Array, at: number): Uint8Array | null {
  const out = new Uint8Array((rom[at]! << 8) | rom[at + 1]!);
  const ended = { at: 0 };
  at += 2;
  for (let to = 0; to < out.length; to += 0x1000) {
    const part = unpackKosinski(rom, at, 0x1000, ended);
    if (!part || to + part.length > out.length) return null;
    out.set(part, to);
    at += (ended.at - at + 15) & ~15;
  }
  return out;
}
