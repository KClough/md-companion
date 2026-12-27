// What the player plays with now: keys, a controller or the on-screen buttons. It is kept in the page's storage, so that
// a panel, which may be in a window or on a screen of its own, names the buttons that are really in use.

export type Hands = "keys" | "pad" | "touch";
const KEY = "sfp.hands";

export function keepHands(now: Hands): void {
  try {
    localStorage.setItem(KEY, now);
  } catch {
    // No storage: panels name the controller's buttons.
  }
}

/** The controller, where nothing has been played with yet. */
export function handsNow(): Hands {
  try {
    const kept = localStorage.getItem(KEY);
    return kept === "keys" || kept === "touch" ? kept : "pad";
  } catch {
    return "pad";
  }
}
