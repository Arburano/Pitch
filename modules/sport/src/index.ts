import type { AnyCommand } from "@study/commands";
import type { SportCtx } from "./context";
import {
  exerciseAdd,
  exerciseAliasAdd,
  exerciseArchive,
  exerciseGet,
  exerciseSearch,
  exerciseUpdate,
} from "./exercises";
import {
  planActivate,
  planActive,
  planArchive,
  planDayUpdate,
  planGet,
  planItemAdd,
  planItemDelete,
  planItemMove,
  planItemUpdate,
  planList,
  planUpdate,
} from "./plans";
import { settingsGet, settingsSet, sportSetup } from "./settings";
import {
  setDelete,
  setLog,
  setSuggest,
  setUpdate,
  workoutAbandon,
  workoutFinish,
  workoutGet,
  workoutList,
  workoutReschedule,
  workoutSkip,
  workoutStart,
  workoutToday,
} from "./workouts";

export * from "./context";
export * from "./errors";
export * from "./exercises";
export * from "./history";
export * from "./logic/consistency";
export * from "./logic/dates";
export * from "./logic/e1rm";
export * from "./logic/library";
export * from "./logic/muscles";
export * from "./logic/plates";
export * from "./logic/progression";
export * from "./logic/prs";
export * from "./logic/schedule";
export * from "./logic/sets";
export * from "./logic/units";
export * from "./plans";
export * from "./schemas";
export * from "./settings";
export * from "./uuid";
export * from "./workouts";

export const sportCommands: AnyCommand<SportCtx>[] = [
  sportSetup,
  settingsGet,
  settingsSet,
  exerciseSearch,
  exerciseGet,
  exerciseAdd,
  exerciseUpdate,
  exerciseAliasAdd,
  exerciseArchive,
  planList,
  planGet,
  planActive,
  planActivate,
  planUpdate,
  planArchive,
  planDayUpdate,
  planItemAdd,
  planItemUpdate,
  planItemMove,
  planItemDelete,
  workoutToday,
  workoutStart,
  workoutGet,
  workoutList,
  workoutFinish,
  workoutAbandon,
  workoutSkip,
  workoutReschedule,
  setLog,
  setUpdate,
  setDelete,
  setSuggest,
];
