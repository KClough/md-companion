// The three checked releases found on this computer, and a machine for each as the player
// starts it: on the console the release needs, with the six-button pad the game declares.

import { readFileSync } from "node:fs";
import type { ConsoleRegion } from "../../../machine/src/game.ts";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { RELEASES } from "../houserules.ts";
import { game } from "../module.ts";

export interface Copy {
  name: (typeof RELEASES)[number]["name"];
  rom: Uint8Array;
}

let found: Copy[] | null = null;

/** Every checked release that has a verified file here, in the order US, Europe, Japan. */
export function copies(): Copy[] {
  if (found) return found;
  found = [];
  const mine = findGames().find((g) => g.known.game.id === game.id);
  for (const release of RELEASES) {
    const copy = (mine?.copies ?? []).find((c) => c.identity.support === "supported" && c.identity.sha1 === release.sha1);
    // A quick run names one release (COMIX_ZONE_COPY=us); the full run takes every one found.
    if (process.env.COMIX_ZONE_COPY && process.env.COMIX_ZONE_COPY !== release.name) continue;
    if (copy) found.push({ name: release.name, rom: cartridgeImage(new Uint8Array(readFileSync(copy.path))) });
  }
  return found;
}

export interface PowerOptions {
  /** Another console than the one the release needs. */
  region?: ConsoleRegion;
  /** False for a three-button pad. */
  sixButton?: boolean;
  render?: boolean;
}

export function power(copy: Copy, options: PowerOptions = {}): Genesis {
  return new Genesis(copy.rom, {
    sound: true,
    render: options.render ?? false,
    sixButton: options.sixButton ?? game.sixButton,
    version: versionRegister(options.region ?? game.region?.(copy.rom)),
  });
}
