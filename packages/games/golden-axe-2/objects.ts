import { GoldenAxeLines } from "../golden-axe/objects.ts";

// Unlike the first game the transparent counters are on B, behind A.
// Lift only their coloured pixels, leaving actors and ground in place.
export class AxeTwoLines extends GoldenAxeLines {
  // With `edges`, columns before `split` go to the left edge and the rest to the right. Without it all go to the
  // middle of the wide picture, which at a stage's end is not where the console's picture is.
  static counters(renderer: AxeTwoLines, row: number, backdrop: number, split: number, edges: boolean) {
    const { left, outWidth, seenWidth, planeA, planeB, sprites, pixels, rgb } = renderer;
    const middle = (outWidth - 320) >> 1;
    const inset = edges ? Math.min(middle, Math.max(0, Math.ceil((outWidth - seenWidth) / 2))) : middle;
    const last = inset < middle ? outWidth - 320 - inset : middle;
    if (inset === left && last === left) return;
    for (let x = left; x < left + 320; x++) {
      if (!(planeB[x] & 15)) continue;
      const behind = renderer.front(sprites[x], planeA[x], 0);
      pixels[row + x] = rgb[behind < 0 ? backdrop : behind];
    }
    for (let x = 0; x < 320; x++) {
      const pixel = planeB[left + x];
      if (pixel & 15) pixels[row + x + (x < split ? inset : last)] = rgb[pixel & 63];
    }
  }
}
