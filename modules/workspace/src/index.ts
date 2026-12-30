import type { AnyCommand } from "@study/commands";
import type { WorkspaceCtx } from "./context";
import { dayCommands } from "./day";
import { dayReport } from "./dayReportCommand";
import { taskEstimates } from "./estimate";
import { dayEvening } from "./evening";
import { financeToday } from "./financeCommand";
import { focusCommands } from "./focusCommands";
import { goalCommands } from "./goals";
import { presenceCommands } from "./presenceCommands";
import {
  projectAdd,
  projectArchive,
  projectDelete,
  projectGet,
  projectList,
  projectRestore,
  projectUpdate,
} from "./project";
import { reviewSummary } from "./review";
import { reviewApps } from "./reviewApps";
import { routine } from "./routine";
import { settingsCommands } from "./settings";
import { sportToday } from "./sportCommand";
import { studyToday } from "./studyCommand";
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
  taskReorder,
  taskUpdate,
} from "./task";
import { teamCommands } from "./team";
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
import { usageCommands } from "./usageCommands";

export * from "./context";
export * from "./dates";
export * from "./day";
export * from "./dayReport";
export * from "./dayReportCommand";
export * from "./dayTemplate";
export * from "./errors";
export * from "./estimate";
export * from "./evening";
export * from "./financeCommand";
export * from "./focus";
export * from "./focusCommands";
export * from "./goals";
export * from "./mirror";
export * from "./mirrorFormat";
export * from "./planner";
export * from "./presence";
export * from "./presenceCommands";
export * from "./project";
export * from "./quick";
export * from "./reminders";
export * from "./repeat";
export * from "./review";
export * from "./reviewApps";
export * from "./routine";
export * from "./settings";
export * from "./sortKey";
export * from "./sport";
export * from "./sportCommand";
export * from "./studyCommand";
export * from "./syncTables";
export * from "./task";
export * from "./team";
export * from "./timer";
export * from "./today";
export * from "./usage";
export * from "./usageCommands";
export * from "./uuid";

export const workspaceCommands: AnyCommand<WorkspaceCtx>[] = [
  projectAdd,
  projectList,
  projectGet,
  projectUpdate,
  projectArchive,
  projectDelete,
  projectRestore,
  taskAdd,
  taskList,
  taskGet,
  taskUpdate,
  taskComplete,
  taskReopen,
  taskDelete,
  taskMove,
  taskRelink,
  taskReorder,
  taskParse,
  taskQuick,
  taskEstimates,
  today,
  reviewSummary,
  reviewApps,
  timerStart,
  timerPause,
  timerResume,
  timerStop,
  timerCurrent,
  timerList,
  timerDelete,
  timerAdd,
  ...dayCommands,
  dayEvening,
  ...settingsCommands,
  dayReport,
  ...usageCommands,
  ...presenceCommands,
  ...focusCommands,
  sportToday,
  financeToday,
  studyToday,
  ...goalCommands,
  ...teamCommands,
  routine,
];
