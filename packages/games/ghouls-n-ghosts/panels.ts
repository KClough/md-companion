// The page's own memory: what the player has asked to be told, kept from one session to the next.
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import { codeOf } from "./code.ts";
import { readGhoulsStyle } from "./gamestyle.ts";
import { readJourney, type JourneyData } from "./journey.ts";
import { status, type Status } from "./status.ts";

/** What may be told only after a tap: what chests and pots hold, and what the last fight asks for. */
export type Secret = "chests" | "last";
export const SECRETS: readonly Secret[] = ["chests", "last"];
export const keyOf = (secret: Secret): string => "tell-" + secret;

export interface Views {
  game: Omit<Status, "chest" | "pot"> | null;
  /** Null while the player has not asked. */
  chests: Pick<Status, "chest" | "pot"> | null;
  last: boolean;
  /** The panels' look, from the cartridge: there from the first views. */
  gameStyle?: GameStyleView | null;
  /** The journey map, from the cartridge. */
  map?: JourneyData | null;
}

/** What the page's switches ask for. */
export interface Tell {
  secret: Secret;
  tell: boolean;
}

export function observer(rom: Uint8Array, store: PanelStore): PageObserver<Views> {
  const code = codeOf(rom);
  let now: Status | null = null;
  const gameStyle = code && readGhoulsStyle(rom, code);
  const map = code && readJourney(rom, code);
  const tell: Record<Secret, boolean> = { chests: false, last: false };
  const asked = new Set<Secret>();
  for (const secret of SECRETS)
    void store
      .get(keyOf(secret))
      .then((bytes) => {
        if (!asked.has(secret)) tell[secret] = bytes?.[0] === 1;
      })
      .catch(() => {});
  return {
    act(action: unknown) {
      const { secret, tell: to } = (action ?? {}) as Partial<Tell>;
      if (!secret || !SECRETS.includes(secret) || typeof to !== "boolean") return;
      asked.add(secret);
      tell[secret] = to;
      void store.set(keyOf(secret), Uint8Array.of(to ? 1 : 0)).catch(() => {});
    },
    take(_frame: number, ram: Uint8Array | null, _events: HookEvent[]) {
      if (ram && code) now = status(rom, ram, code);
    },
    views() {
      if (!now) return { game: null, chests: null, last: tell.last, gameStyle, map };
      const { chest, pot, ...game } = now;
      // The page is not given the answers at all until the player asks.
      return { game, chests: tell.chests ? { chest, pot } : null, last: tell.last, gameStyle, map };
    },
  };
}
