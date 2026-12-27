import type { GameModule } from "../../machine/src/game.ts";
import { chakan } from "../catalogue/games.ts";
import { watch } from "./clock.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = { ...chakan, wideView, watch };
