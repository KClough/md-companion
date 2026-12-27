// Beyond Oasis's companion logic is shared by the page host and the Node host.
import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { OFF, ROOM, HP_MAX, inPlay, itemNames, nextStep, readRoom, readStatus } from "./panels.ts";
import type { OasisViews } from "./panels.ts";
import { gameStyleFromEvent } from "../shared/gamestyle.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import { u16 } from "../shared/bytes.ts";
import { buildOf } from "./builds.ts";
import { areaReader, readRooms, roomId } from "./atlas.ts";
import { QUIET, gemList, readArms, readFoes, readGems, readWay, wayWords } from "./guide.ts";
import type { Guide } from "./guide.ts";
import { inventorySupported, readInventory, type InventoryMenu } from "./inventory.ts";

export function openCompanion(setup: PanelSetup): PanelLogic<OasisViews> {
  const names = itemNames(setup.rom);
  const inventoryLayout = !!names.length && inventorySupported(setup.rom);
  const build = buildOf(setup.rom);
  const rows = (build?.lines ?? 224) / 8;
  const kept = setup.kept["visited.json"];
  const visited: number[] = Array.isArray(kept) ? kept.filter((n): n is number => typeof n === "number") : [];
  const guide: Guide = { ...QUIET, ...(setup.kept["guide.json"] as Partial<Guide> | undefined) };
  const rooms = build ? readRooms(setup.rom) : null;
  const readArea = rooms && areaReader(rooms);
  const gems = rooms ? gemList(rooms) : [];
  /** The pages read from the cartridge's rooms: the joined map, the way, foes, weapons and gems. */
  const pages = (ram: Uint8Array, ali: { x: number; y: number } | null): Partial<OasisViews> => {
    const opened = { guide: { ...guide } };
    if (!rooms || !readArea) return opened;
    const here = roomId(u16(ram, ROOM));
    const { way, to } = guide.way ? readWay(rooms, ram) : { way: null, to: null };
    return {
      ...opened,
      area: readArea(ram, here, ali, new Set(visited.map(roomId)), guide.signs, way),
      way: guide.way ? { goal: nextStep(ram).goal, way: to === null ? [] : wayWords(rooms, ram, names, here, way) } : null,
      foes: readFoes(ram, names),
      arms: readArms(ram, names),
      gems: readGems(rooms, gems, ram, names, guide.gems),
    };
  };
  // The pause menu and a room's change clear Ali's object for a moment.
  // Keep the room and status while the live inventory cursor follows the menu.
  let last: OasisViews | null = null;
  let gameStyle: GameStyleView | null = null;
  let inventoryMenu: InventoryMenu | null = null;
  const withLook = (views: OasisViews): OasisViews => (gameStyle ? { ...views, gameStyle } : views);
  /** A tap changed what the pages show: they are read again even while the pause menu hides Ali. */
  let tapped = false;
  return {
    act(action) {
      const change = (action as { guide?: Partial<Guide> } | null)?.guide;
      if (!change) return;
      for (const key of Object.keys(QUIET) as (keyof Guide)[]) if (typeof change[key] === "boolean") guide[key] = change[key];
      setup.keep("guide.json", { ...guide });
      tapped = true;
    },
    event(ev) {
      if (ev.kind === "jump") {
        last = null;
        inventoryMenu = null;
      }
      gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
      if (ev.kind === "panel_refresh" && "inventory" in ev.fields) {
        inventoryMenu = ev.fields.inventory === "items" || ev.fields.inventory === "weapons" ? ev.fields.inventory : null;
      }
    },
    observe(ram) {
      const playing = inPlay(ram);
      if (!playing && !(inventoryLayout && inventoryMenu && u16(ram, HP_MAX) > 0 && u16(ram, ROOM))) {
        if (last && last.room && u16(ram, ROOM) === last.room.room) {
          // Closing a submenu into the main pause menu clears the selected row,
          // even though Ali's object is still hidden.
          if (inventoryLayout && last.inventory?.menu) {
            last = { ...last, inventory: readInventory(ram, names, null, build?.confirm) };
          }
          if (tapped) last = { ...last, ...pages(ram, last.room?.ali ?? null) };
          tapped = false;
          return withLook(last);
        }
        last = null;
        return withLook({ ...OFF, visited: visited.slice() });
      }
      const room = readRoom(ram, rows);
      if (room && !visited.includes(room.room)) {
        visited.push(room.room);
        setup.keep("visited.json", visited);
      }
      last = {
        on: true,
        status: readStatus(ram, names),
        room,
        visited: visited.slice(),
        ...(inventoryLayout ? { inventory: readInventory(ram, names, playing ? null : inventoryMenu, build?.confirm) } : {}),
        // In the pause menu Ali's object is empty: he stays where he was.
        ...pages(ram, playing ? (room?.ali ?? null) : (last?.room?.ali ?? null)),
      };
      return withLook(last);
    },
  };
}
