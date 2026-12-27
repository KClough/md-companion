// Spoilers for the route through the first stage of Risky Woods.
// Default buttons, 60 Hz. Each input starts after i frames from power-on.
const jumps = [
  1369, 1644, 2140, 2516, 2735, 2856, 3257, 3370, 4980, 5050, 5136, 5220, 5318, 5475, 5554, 5672, 5803, 6177, 6294, 6402, 6486, 6593, 6816,
  6917, 7016, 7652,
];

export function woodsButtons(i: number): string {
  const tap = (at: number) => i >= at && i < at + 5;
  if (tap(200) || tap(505) || tap(810) || tap(8590)) return "Start";
  if (i < 1000) return "";
  if (i >= 8350) {
    if (i < 8900 || i >= 9850) return "";
    return (i >= 9530 && i < 9575) || (i >= 9600 && i < 9645) ? "Right+A+B" : "Right+A";
  }
  if (i >= 1430 && i < 1616) return i < 1590 ? (i % 24 < 4 ? "A" : "") : i < 1606 ? "Right" : "Down";
  if ((i >= 2190 && i < 2260) || (i >= 3416 && i < 3510) || (i >= 5930 && i < 6030) || (i >= 6732 && i < 6800)) return "Down";
  if (i >= 4025 && i < 4500) {
    if (tap(4025) || tap(4135)) return "C";
    return tap(4260) ? "Left" : tap(4290) ? "Down" : tap(4320) ? "Right" : "";
  }
  if (i >= 4600 && i < 4720) return i < 4606 ? "Left+A" : i % 16 < 4 ? "A" : "";

  if ((i >= 6724 && i < 6732) || (i >= 7129 && i < 7132)) return "Right";
  if (i >= 7132 && i < 7650) {
    if (tap(7132) || tap(7242)) return "C";
    return tap(7440) ? "Right" : tap(7470) ? "Left" : tap(7500) ? "Down" : "";
  }
  const jump = jumps.some((j) => i >= j && i < j + 45);
  const fire = i % (i < 5116 ? 24 : 12) < 4;
  return "Right" + (jump ? "+B" : "") + (fire ? "+A" : "");
}
