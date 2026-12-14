import type { VaultFs } from "@study/vault";
import { type NotesStore, notesStore } from "./store";

/** Контекст команд нотаток: ФС, абсолютний корінь сховища, годинник. */
export interface NotesCtx {
  fs: VaultFs;
  root: string;
  now(): Date;
}

/** Індекс сховища для контексту (спільний між викликами з тією самою ФС і коренем). */
export const storeOf = (ctx: NotesCtx): NotesStore => notesStore(ctx.fs, ctx.root);
