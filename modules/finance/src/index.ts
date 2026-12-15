import type { AnyCommand } from "@study/commands";
import { analyticsDynamics, analyticsStructure, analyticsSummary } from "./analytics";
import { budgetDelete, budgetHistory, budgetList, budgetMonth, budgetSet } from "./budget";
import {
  accountAdd,
  accountArchive,
  accountList,
  accountUpdate,
  categoryAdd,
  categoryList,
  categoryUpdate,
  settingsGet,
  settingsSet,
} from "./catalog";
import type { FinanceCtx } from "./context";
import { financeSetup } from "./setup";
import { summaryMonth } from "./summary";
import { txAdd, txDelete, txGet, txList, txUpdate } from "./tx";

export * from "./analytics";
export * from "./budget";
export * from "./catalog";
export * from "./context";
export * from "./dates";
export * from "./errors";
export * from "./money";
export * from "./setup";
export * from "./summary";
export * from "./tx";
export * from "./uuid";

export const financeCommands: AnyCommand<FinanceCtx>[] = [
  financeSetup,
  txAdd,
  txList,
  txGet,
  txUpdate,
  txDelete,
  accountAdd,
  accountList,
  accountUpdate,
  accountArchive,
  categoryList,
  categoryAdd,
  categoryUpdate,
  settingsGet,
  settingsSet,
  summaryMonth,
  analyticsStructure,
  analyticsDynamics,
  analyticsSummary,
  budgetSet,
  budgetList,
  budgetDelete,
  budgetMonth,
  budgetHistory,
];
