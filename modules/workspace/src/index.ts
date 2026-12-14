import type { AnyCommand } from "@study/commands";
import type { WorkspaceCtx } from "./context";
import { projectAdd, projectArchive, projectGet, projectList, projectUpdate } from "./project";
import { reviewSummary } from "./review";
import {
  taskAdd,
  taskComplete,
  taskDelete,
  taskGet,
  taskList,
  taskMove,
  taskParse,
  taskQuick,
  taskRelink,
  taskReopen,
  taskUpdate,
} from "./task";
import {
  timerAdd,
  timerCurrent,
  timerDelete,
  timerList,
  timerPause,
  timerResume,
  timerStart,
  timerStop,
} from "./timer";
import { today } from "./today";

export * from "./context";
export * from "./dates";
export * from "./errors";
export * from "./project";
export * from "./quick";
export * from "./reminders";
export * from "./repeat";
export * from "./review";
export * from "./task";
export * from "./timer";
export * from "./today";
export * from "./uuid";

export const workspaceCommands: AnyCommand<WorkspaceCtx>[] = [
  projectAdd,
  projectList,
  projectGet,
  projectUpdate,
  projectArchive,
  taskAdd,
  taskList,
  taskGet,
  taskUpdate,
  taskComplete,
  taskReopen,
  taskDelete,
  taskMove,
  taskRelink,
  taskParse,
  taskQuick,
  today,
  reviewSummary,
  timerStart,
  timerPause,
  timerResume,
  timerStop,
  timerCurrent,
  timerList,
  timerDelete,
  timerAdd,
];
