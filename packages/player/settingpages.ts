import { CONSOLE_CHOICES, MESSAGES, OFF_ON, PANEL_RIGHT, PANELS, SCALING, SPRITES, UNEXPLORED, ZOOM, ZOOM_STEPS } from "./choices.ts";
import { padFor } from "./controls.ts";
import {
  effectChoices,
  effectHint,
  effectiveEffect,
  effectiveFilter,
  filterChoices,
  filterHint,
  SHAPES,
  STRENGTH_HINT,
  STRENGTHS,
} from "./filters.ts";
import { companionChoices, PANELS_PLACE, SECOND_SCREEN_KEY } from "./menu.ts";
import type { MenuChoice, MenuItem, MenuPage } from "./menu.ts";
import { REWIND_CHOICES } from "./rewind.ts";
import { CPU_SPEEDS, FAST_BUTTON, FAST_SPEEDS, GAME_SPEEDS } from "./speed.ts";
import { controllerFirst, touchOffered } from "./touch.ts";
import { tweakHint, tweakRows } from "./tweaks.ts";
import { LAYOUT_NAMES } from "./layouts.ts";
import { shownLayout } from "./layoutpage.ts";
import { isDocked } from "./layouts.ts";
import { pageHelpers } from "./pagekit.ts";
import type { PageView } from "./pagekit.ts";

/**
 * Display: everything about the screens. How much of the world is shown first (View, then Zoom: the
 * two rows changed most), then the Second screen page, Single screen for the overlay and Layout, how
 * the picture is drawn (Picture), then the game's own rows under its name.
 */
export function displayPage(id: string, v: PageView): MenuPage {
  const { settings, presentMode } = v;
  const { choice } = pageHelpers(v);
  // Filter and Screen effect: without WebGL only what CSS can do is offered, and a remembered
  // choice it cannot do is shown as what is actually drawn (the choice itself is kept).
  const mode = presentMode();
  const view = viewRows(v);
  const picture: MenuItem[] = [
    {
      id: "filter",
      label: "Filter",
      kind: "choice",
      value: effectiveFilter(settings.filter, mode),
      choices: filterChoices(mode),
      hint: filterHint(settings.filter, mode),
    },
  ];
  if (mode === "gl") {
    picture.push({
      id: "effect",
      label: "Screen effect",
      kind: "choice",
      value: effectiveEffect(settings.effect, mode),
      choices: effectChoices(mode),
      hint: effectHint(settings.effect),
    });
    // Always there, so the rows do not move under the pointer when an effect is switched on;
    // it cannot be chosen while there is no effect.
    picture.push({
      ...choice("strength", "Effect strength", STRENGTHS, STRENGTH_HINT),
      disabled: effectiveEffect(settings.effect, mode) === "none",
    });
  }
  return {
    id,
    title: "Display",
    items: [
      ...view.top,
      // Zoom belongs to the bigger picture, so a game without one has no Zoom row.
      ...(v.wideAvailable
        ? [
            choice(
              "zoom",
              "Zoom",
              ZOOM,
              settings.view === "fill"
                ? `How big each game pixel is. Lower shows more of the map. Auto is ${v.autoZoomNow()}x on this screen.`
                : "How big each game pixel is. Auto fits the screen, as Scaling says.",
            ),
          ]
        : []),
      // Only for a game whose status display and boxes the player draws itself (WideViewRules.ownSizePieces).
      ...(v.state.wideView?.ownSizePieces
        ? [
            choice(
              "hudZoom",
              "Status and speech size",
              ZOOM,
              "How big health, money and speech are in widescreen, apart from Zoom. Auto is one step above Zoom's Auto.",
            ),
          ]
        : []),
      { ...secondRow(v), group: view.top.length ? "Screens and panels" : undefined },
      ...(v.extraSettings.some((e) => e.page === "single")
        ? [
            {
              id: "single",
              label: "Single screen",
              kind: "page" as const,
              hint: "Choose panel shortcuts and whether opening panels over the game pauses play.",
            },
          ]
        : []),
      ...layoutRow(v),
      {
        id: "fullscreen",
        label: "Full screen",
        kind: "choice",
        value: document.fullscreenElement ? "on" : "off",
        choices: OFF_ON,
        hint: controllerFirst() ? "Use the whole screen." : "Use the whole screen. Also F11, Alt+Enter or a double click on the game.",
        group: "Picture",
      },
      choice(
        "scaling",
        "Scaling",
        SCALING,
        "Fit: as big as the window, keeping its shape. Whole pixels: integer scaling, the sharpest, but it can leave a border.",
      ),
      choice(
        "shape",
        "Pixel shape",
        SHAPES,
        "As on a TV: the shape a television gave it, so circles are round. Square pixels: a little sharper, but the image is slightly too narrow or too wide.",
      ),
      ...picture,
      choice(
        "sprites",
        "Sprite flicker",
        SPRITES,
        "As the console: the original sprite limit, so crowded lines flicker. Show all: removes the per-line sprite limit, which can reduce flicker.",
      ),
      choice(
        "evenScroll",
        "Even scrolling",
        OFF_ON,
        "For small regular jerks when the game scrolls on a 60 Hz screen at 100% speed. A picture may come a few thousandths of a second early. Game speed and sound stay the same.",
      ),
      choice(
        "messages",
        "On-screen messages",
        MESSAGES,
        "The short lines over the game. Only problems and answers leaves out notes such as Autosaved. Problems are always shown.",
      ),
      ...view.own,
    ],
  };
}

/** The Second screen row (Display): its page, greyed when the game has no panels to place. */
function secondRow(v: PageView): MenuItem {
  const none = !secondPage("second", v).items.length;
  return {
    id: "second",
    label: "Second screen",
    kind: "page",
    detail: none ? "No panels yet" : undefined,
    disabled: none,
    hint: "This game's panels: where they go and how they look.",
  };
}

/** The Layout row (Display): its page, on a page that docks the game's panels beside it (PlayerPlace.layout). */
function layoutRow(v: PageView): MenuItem[] {
  const layout = v.place.layout;
  if (!layout || !v.state.companion) return [];
  const { offered } = layout.screen();
  const mode = v.settings.companion;
  // A column this screen's layouts do not include (a handheld's one column of every panel) is named as it is.
  const besides = isDocked(mode) && shownLayout(mode, offered) === "alone";
  // Nothing to choose and nothing to reset: one layout, no column, no row of the game's for that page.
  if (offered.length < 2 && !besides && !v.extraSettings.some((e) => e.page === "layout")) return [];
  return [
    {
      id: "layout",
      label: "Layout",
      kind: "page",
      detail: besides ? "Beside the game" : LAYOUT_NAMES[shownLayout(mode, offered)],
      hint: "How this screen is shared: the game alone, or panels beside it.",
    },
  ];
}

/** How much of the world is shown: View (`top`), and the game's own rows under its name (`own`, the page's last). */
function viewRows(v: PageView): { top: MenuItem[]; own: MenuItem[] } {
  const { state, settings, viewChoices, wideAvailable, hasWorldMap } = v;
  const { choice, extraRows, underGame } = pageHelpers(v);
  // The page around the player's own rows for this page (a dashboard beside the picture).
  const extra = extraRows("view");
  // View and Status bars belong to the bigger picture, which needs a game module's
  // rules; without them they are left out.
  const wideRows: MenuItem[] = wideAvailable
    ? [
        choice(
          "view",
          "View",
          viewChoices,
          "Fill: as big as the window, showing more of the map; the game's boxes and menus stay in the middle. Original: the console's own image.",
        ),
        // Only where the game's rules can keep parts of a map hidden until they have been seen.
        ...(state.wideView && state.wideView.showUnexplored !== undefined
          ? [
              choice(
                "unexplored",
                "Unexplored areas",
                UNEXPLORED,
                "Shown: the whole map around you. Hidden: only the parts you have already seen; the rest stays black.",
              ),
            ]
          : []),
        // Only where the game's rules can move its status panel to the right edge.
        ...(state.wideView && state.wideView.panelAtRight !== undefined
          ? [
              choice(
                "panelright",
                "Status bars",
                PANEL_RIGHT,
                "Where the status bars sit in widescreen. At the right edge: moved aside, with the map drawn where they were.",
              ),
            ]
          : []),
        // Only for games whose wide-view rules report when the party is on the world map.
        ...(hasWorldMap(state.wideView)
          ? [
              choice("worldZoom", "Auto zoom on world map", OFF_ON, "On the world map, use World map zoom; elsewhere, your own Zoom."),
              {
                ...choice("worldZoomLevel", "World map zoom", ZOOM_STEPS, "The zoom used on the world map. Your own Zoom is kept."),
                disabled: settings.worldZoom !== "on",
              },
            ]
          : []),
      ]
    : [];
  // Moving status bars to the edges is offered only by rules that do it.
  const panelRows: MenuItem[] =
    wideAvailable && state.wideView && state.wideView.movesPanels
      ? [choice("panels", "Status bars", PANELS, "Where the game's status bars and boxes go in widescreen.")]
      : [];
  // A game with no bigger picture shows it as the console did: only its own rows, if any.
  if (!wideAvailable) return { top: [], own: underGame(extra) };
  // View first; Unexplored areas, Status bars and the world map's zoom are the game's own.
  const [view, ...rest] = wideRows;
  return { top: [{ ...view, group: "How much you see" }], own: underGame([...rest, ...panelRows, ...extra]) };
}

/** The Tweaks row (Game): its page, greyed when the game has none. */
export function tweaksRow(v: PageView): MenuItem {
  const none = !tweakRows(v.houseRules, v.state.wideView?.aid).length;
  return {
    id: "house",
    label: "Tweaks",
    kind: "page",
    detail: none ? "None yet" : undefined,
    disabled: none,
    hint: "Changes to the original game, off by default.",
  };
}

export function tweaksPage(id: string, v: PageView): MenuPage {
  const { state, settings, houseRules, houseRefused, keyMap, padMap } = v;
  const touch = touchOffered() && settings.touch !== "off" && navigator.maxTouchPoints > 0;
  const by = controllerFirst() ? "pad" : touch ? "touch" : "keys";
  // A picture aid is a row too, with no rule of its own.
  const hintOf = (row: { id: string; hint: string }) => {
    const rule = houseRules.find((r) => `house.${r.id}` === row.id);
    return rule ? tweakHint(rule, keyMap, padMap, by) : row.hint;
  };
  const { choice, underGame } = pageHelpers(v);
  const rows = tweakRows(houseRules, state.wideView?.aid);
  if (!rows.length) return { id, title: "Tweaks", why: "This game has no Tweaks yet.", items: [] };
  return {
    id,
    title: "Tweaks",
    // A Tweak that cannot be switched on is a greyed row the focus skips: the page says why here.
    body: `<p>These change the original game. They are off by default.</p>${
      rows.some((row) => houseRefused.has(row.id.slice(6)))
        ? `<p>Not available for this version of the game: ${rows
            .filter((row) => houseRefused.has(row.id.slice(6)))
            .map((row) => row.label)
            .join(", ")}.</p>`
        : ""
    }`,
    items: underGame(
      rows.map((row) => ({
        ...choice(
          row.id,
          row.label,
          row.choices,
          houseRefused.has(row.id.slice(6)) ? "Not available for this version of the game." : hintOf(row),
        ),
        disabled: houseRefused.has(row.id.slice(6)),
      })),
    ),
  };
}

/**
 * The Speed and rewind row (Game): its page, with the game speed beside it. One row, so the Game
 * page fits a handheld's short screen (packages/games/test/menu-sections.test.ts sums it).
 */
export function speedRow(v: PageView): MenuItem {
  const speed = GAME_SPEEDS.find((c) => c.value === v.settings.gameSpeed);
  return {
    id: "speed",
    label: "Speed and rewind",
    kind: "page",
    detail: speed?.label,
    hint: "Rewind, game speed, fast forward and skipping the opening.",
  };
}

/** The Speed and rewind page (one step into Game): the two hold buttons' settings, game speed, skipping the opening. */
export function speedPage(id: string, v: PageView): MenuPage {
  const { game, padMap, keyOf } = v;
  const { choice } = pageHelpers(v);
  // A handheld names its buttons only: no keys, no Shift.
  const pad = controllerFirst();
  const button = (action: string) => padFor(action, padMap);
  const rewindHow = pad
    ? button("rewind")
      ? `Hold ${button("rewind")} to rewind`
      : ""
    : `Hold ${keyOf("rewind")}${button("rewind") ? ` (on a controller, ${button("rewind")})` : ""} to rewind`;
  const fastWhat = pad
    ? button("fast") || "the Fast forward button (none set: see Controls > Shortcuts)"
    : `${keyOf("fast")}${button("fast") ? ` or ${button("fast")}` : ""}`;
  const items: MenuItem[] = [
    choice(
      "rewind",
      "Rewind",
      REWIND_CHOICES,
      `How far back you can rewind. ${rewindHow ? `${rewindHow}; let go to play on.` : "Set a Rewind button in Controls > Shortcuts to use it."}`,
    ),
    choice("gameSpeed", "Game speed", GAME_SPEEDS, "Normal play speed; 100% is the console's. Sound plays only at 100%."),
    choice(
      "fastButton",
      "Fast forward mode",
      FAST_BUTTON,
      `Hold: fast while ${fastWhat} is held. Steps: each press goes up a step (2x, 4x, 8x, 16x, then normal); a long press${pad ? "" : ` or Shift+${keyOf("fast")}`} goes back to normal.${game.speedSteps ? " Steps is this game's default." : ""}`,
    ),
    choice(
      "fastSpeed",
      "Fast forward speed",
      FAST_SPEEDS,
      `The speed in Hold mode${pad ? "" : `, held or kept on with Shift+${keyOf("fast")}`}. No sound while it runs.`,
    ),
    // Only when the game module can tell when the title screen is ready.
    ...(game.titleReady
      ? [choice("skipOpening", "Skip the opening", OFF_ON, "Fast-forward the logos and intro to the title screen.")]
      : []),
  ];
  return { id, title: "Speed and rewind", items };
}

/** The console's rows (Advanced, under Console): the console's region and the processor's speed. */
export function systemRows(v: PageView): MenuItem[] {
  const { choice } = pageHelpers(v);
  return [
    {
      ...choice(
        "console",
        "Console region",
        CONSOLE_CHOICES,
        "Auto picks from the ROM: Europe 50 Hz, others 60 Hz. 60 Hz, 50 Hz and Japan force that console. Changing it resets the game.",
      ),
      group: "Console",
    },
    choice("cpuSpeed", "Processor speed", CPU_SPEEDS, "Overclock the CPU so busy moments slow down less. 100% is the original."),
  ];
}

/**
 * Second screen: where the panels go (one row for the companion's place and the Android app's
 * second screen), their theme, then the game's own panel rows.
 */
export function secondPage(id: string, v: PageView): MenuPage {
  const { state, settings, extraSettings, canOpenWindow, offersThird, keyOf } = v;
  const { choice, extraRows, underGame } = pageHelpers(v);
  const twoScreens = extraSettings.some((e) => e.key === SECOND_SCREEN_KEY);
  const places: MenuChoice[] = [
    { value: "hidden", label: "Hidden" },
    ...(state.companion ? companionChoices(canOpenWindow(), offersThird?.() ?? false).filter((c) => c.value !== "hidden") : []),
    ...(twoScreens ? [{ value: "second", label: "On the second screen" }] : []),
  ];
  const rows = extraRows("second").filter((r) => r.id !== SECOND_SCREEN_KEY);
  const common = rows.filter((r) => r.id.endsWith(".panelStyle"));
  const own = rows.filter((r) => !common.includes(r));
  if (places.length < 2 && !rows.length) return { id, title: "Second screen", why: "This game has no panels yet.", items: [] };
  const hints = [
    "Hidden: the game only.",
    state.companion ? `Beside the game: a column of panels${controllerFirst() ? "" : ` (${keyOf("companion")} shows or hides it)`}.` : "",
    places.some((c) => c.value === "third") ? "Wide column: a third of the width, two panels stacked, the game a size smaller." : "",
    places.some((c) => c.value === "window")
      ? "In its own window: a separate window, for a second monitor; close it to bring them back."
      : "",
    twoScreens ? "On the second screen: panels, saves and Tweaks on the smaller screen; with one screen, the same as Hidden." : "",
  ];
  return {
    id,
    title: "Second screen",
    items: [
      ...(places.length > 1
        ? [choice(PANELS_PLACE, "Panels", places, hints.filter(Boolean).join(" "))].map((r) => ({
            ...r,
            value: twoScreens && settings[SECOND_SCREEN_KEY] === "auto" ? "second" : settings.companion,
          }))
        : []),
      ...common,
      ...underGame(own),
    ],
  };
}
