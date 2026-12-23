import type { AnyCommand } from "@study/commands";
import { analyticsDynamics, analyticsStructure, analyticsSummary } from "./analytics";
import { backupExport, backupImport, exportCsv } from "./backup";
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
import {
  holdingAdd,
  holdingBuy,
  holdingDelete,
  holdingList,
  holdingSell,
  holdingUpdate,
} from "./holdings";
import {
  marketCacheClear,
  marketCacheStatus,
  marketConvert,
  marketFx,
  marketHistory,
  marketQuote,
  marketRefresh,
} from "./marketCommands";
import { netWorth, savingsOverview } from "./savings";
import { financeSetup } from "./setup";
import {
  subAdd,
  subCharge,
  subDelete,
  subDue,
  subGet,
  subList,
  subMonth,
  subPause,
  subResume,
  subSettle,
  subUpdate,
} from "./subs";
import { summaryMonth } from "./summary";
import { tagList, txAdd, txDelete, txGet, txList, txUpdate } from "./tx";

export * from "./analytics";
export * from "./backup";
export * from "./budget";
export * from "./catalog";
export * from "./context";
export * from "./dates";
export * from "./decimal";
export * from "./errors";
export * from "./holdings";
export * from "./market/cached";
export * from "./market/providers";
export * from "./market/types";
export * from "./marketCommands";
export * from "./money";
export * from "./savings";
export * from "./setup";
export * from "./subs";
export * from "./summary";
export * from "./tx";
export * from "./uuid";
export * from "./valuation";

export const financeCommands: AnyCommand<FinanceCtx>[] = [
  financeSetup,
  txAdd,
  txList,
  txGet,
  txUpdate,
  txDelete,
  tagList,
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
  subAdd,
  subUpdate,
  subList,
  subGet,
  subPause,
  subResume,
  subDelete,
  subMonth,
  subDue,
  subCharge,
  subSettle,
  holdingAdd,
  holdingUpdate,
  holdingList,
  holdingDelete,
  holdingBuy,
  holdingSell,
  savingsOverview,
  netWorth,
  marketQuote,
  marketHistory,
  marketFx,
  marketConvert,
  marketRefresh,
  marketCacheStatus,
  marketCacheClear,
  exportCsv,
  backupExport,
  backupImport,
];
