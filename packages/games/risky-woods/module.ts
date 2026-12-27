import type { GameModule } from "../../machine/src/game.ts";
import { riskyWoods } from "../catalogue/games.ts";
import { watch } from "./panels.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = { ...riskyWoods, watch, wideView };
