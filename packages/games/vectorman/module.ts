import type { GameModule } from "../../machine/src/game.ts";
import { vectorman } from "../catalogue/games.ts";
import { watch } from "./facts.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = { ...vectorman, watch, wideView };
