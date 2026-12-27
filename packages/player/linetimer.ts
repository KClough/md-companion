/**
 * Wraps the current line hook with a timer, and returns the function that undoes it. A game's widescreen rules may
 * have set a hook for this one frame that removes itself at some line, so nothing is remembered from earlier frames,
 * and undoing leaves alone a hook that somebody else has set meanwhile.
 */
export function timeLines(vdp: { onLine: ((line: number) => void) | null }, add: (ms: number) => void): () => void {
  const inner = vdp.onLine;
  if (!inner) return () => {};
  const timed = (line: number) => {
    const from = performance.now();
    inner(line);
    add(performance.now() - from);
  };
  vdp.onLine = timed;
  return () => {
    if (vdp.onLine === timed) vdp.onLine = inner;
  };
}
